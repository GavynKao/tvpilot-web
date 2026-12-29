import { Roku, privateAddress } from "./roku.js";

const $ = (id) => document.getElementById(id);
const say = (id, text, kind = "") => { $(id).textContent = text; $(id).className = `note ${kind}`; };

// --- Roku ---------------------------------------------------------------------------------------

let tv = null;
const tvControls = [$("remote"), ...document.querySelectorAll("#type *")];

async function connect(address) {
  tv = null;
  tvControls.forEach((control) => (control.disabled = true));
  $("tv-help").hidden = true;
  say("tv-note", "連線中…如果瀏覽器詢問，請允許連到區域網路。");
  try {
    const next = new Roku(address);
    await next.open();
    useRemote(next);
    say("tv-note", "電視有回應。請按方向鍵，看電視有沒有動。瀏覽器不會告訴網頁電視是否接受按鍵；如果沒有動，請把電視的「設定 > 系統 > 進階系統設定 > 行動應用程式控制」改成啟用。", "good");
    try { localStorage.setItem("address", address); } catch { /* not kept */ }
  } catch (e) {
    say("tv-note", e.message, "bad");
    $("tv-direct").href = `http://${address}:8060/query/device-info`;
    $("tv-details").textContent = `${e.details}\n${navigator.userAgent}`;
    $("tv-anyway").onclick = () => {
      useRemote(new Roku(address));
      say("tv-note", "遙控器已啟用。請按方向鍵，看電視有沒有動。");
    };
    $("tv-help").hidden = false;
  }
}

function useRemote(roku) {
  tv = roku;
  tvControls.forEach((control) => (control.disabled = false));
}

const act = (what) => tv && what(tv).catch((e) => say("tv-note", e.message, "bad"));

$("connect").onsubmit = (event) => {
  event.preventDefault();
  const address = privateAddress($("address").value);
  if (!address) return say("tv-note", "請輸入區網 IP，例如 192.168.1.20。", "bad");
  $("address").value = address;
  connect(address);
};
$("remote").onclick = (event) => {
  const key = event.target.closest("[data-key]")?.dataset.key;
  if (key) act((t) => t.press(key));
};
$("type").onsubmit = (event) => {
  event.preventDefault();
  const text = $("text").value;
  $("text").value = "";
  act((t) => t.type(text));
};
const KEYS = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Enter: "Select", Backspace: "Back", h: "Home", H: "Home", " ": "Play" };
addEventListener("keydown", (event) => {
  const key = KEYS[event.key];
  if (!key || !tv || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.target.closest("input, select, pre")) return;
  // Enter and Space on a focused button press that button, as usual.
  if (event.target.closest("button") && (event.key === "Enter" || event.key === " ")) return;
  event.preventDefault();
  act((t) => t.press(key));
});
try { $("address").value = localStorage.getItem("address") ?? ""; } catch { /* no storage */ }

// --- capture card -------------------------------------------------------------------------------

const video = $("video");
function stopVideo() {
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  $("video-empty").hidden = false;
  $("video-stop").hidden = true;
}
async function startVideo(deviceId) {
  stopVideo();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { ...(deviceId && { deviceId: { exact: deviceId } }), width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    video.srcObject = stream;
    await video.play();
    $("video-empty").hidden = true;
    $("video-stop").hidden = false;
    const [track] = stream.getVideoTracks();
    track.onended = () => { stopVideo(); say("video-note", "視訊來源已中斷。", "bad"); };
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    $("video-select").replaceChildren(...devices.map((d, i) => new Option(d.label || `視訊來源 ${i + 1}`, d.deviceId)));
    $("video-select").value = track.getSettings().deviceId;
    $("video-select").hidden = false;
    say("video-note", `${track.label}，${video.videoWidth}×${video.videoHeight}。畫面全黑時，請確認 HDMI 來源已開啟且沒有 HDCP 保護。`, "good");
  } catch (e) {
    const reasons = {
      NotAllowedError: "沒有攝影機權限。請允許這個網頁，並確認 Windows 的攝影機隱私設定已開啟。",
      NotFoundError: "找不到擷取卡或攝影機。",
      NotReadableError: "擷取卡正被其他程式使用，請先關閉那個程式。",
    };
    say("video-note", reasons[e.name] ?? e.message, "bad");
  }
}
$("video-start").onclick = () => startVideo($("video-select").value);
$("video-select").onchange = () => startVideo($("video-select").value);
$("video-stop").onclick = stopVideo;

// --- UART ---------------------------------------------------------------------------------------

const LIMIT = 500_000; // characters shown and kept
let port = null;
let reader = null;
let log = "";
let drawing = false;

function addLog(text) {
  log = (log + text).slice(-LIMIT);
  if (drawing) return;
  drawing = true;
  setTimeout(() => {
    drawing = false;
    const box = $("log");
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    // Terminal colour codes and carriage returns would only show as noise.
    box.textContent = log.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");
    if (atEnd) box.scrollTop = box.scrollHeight;
  }, 100);
}
function uartOpen(open) {
  $("uart-open").hidden = $("baud").disabled = open;
  $("uart-close").hidden = !open;
  for (const control of $("uart-send").elements) control.disabled = !open;
}

$("uart-open").onclick = async () => {
  if (!navigator.serial) return say("uart-note", "這個瀏覽器不支援 UART，請用電腦版的 Chrome 或 Edge。", "bad");
  let chosen;
  try {
    chosen = await navigator.serial.requestPort();
  } catch (e) {
    return say("uart-note", e.name === "NotFoundError" ? "沒有選擇連接埠。" : e.message, "bad");
  }
  const baudRate = Number($("baud").value);
  try {
    await chosen.open({ baudRate, bufferSize: 65536 });
  } catch {
    return say("uart-note", "無法開啟連接埠。請先關閉 PuTTY、Tera Term 等正在使用它的程式。", "bad");
  }
  port = chosen;
  uartOpen(true);
  say("uart-note", `已連線，${baudRate} baud。`, "good");
  const decoder = new TextDecoder();
  let problem = "";
  while (port === chosen && chosen.readable) { // a bad byte ends one reader; the port goes on
    reader = chosen.readable.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        addLog(decoder.decode(value, { stream: true }));
      }
    } catch (e) {
      problem = e.name === "NetworkError" ? "UART 已中斷，請檢查 USB 線。" : "";
    } finally {
      reader.releaseLock();
    }
  }
  await chosen.close().catch(() => {});
  port = null;
  uartOpen(false);
  say("uart-note", problem || "已中斷。", problem && "bad");
};
$("uart-close").onclick = () => { port = null; reader?.cancel().catch(() => {}); };
$("uart-clear").onclick = () => { log = ""; $("log").textContent = ""; };
$("uart-save").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([log], { type: "text/plain" }));
  link.download = `uart-${new Date().toISOString().slice(0, 19).replace(/:/g, "")}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$("uart-send").onsubmit = async (event) => {
  event.preventDefault();
  const writer = port?.writable?.getWriter();
  if (!writer) return;
  try {
    await writer.write(new TextEncoder().encode(`${$("command").value}\r`));
    $("command").value = "";
  } catch (e) {
    say("uart-note", `無法送出：${e.message}`, "bad");
  } finally {
    writer.releaseLock();
  }
};
