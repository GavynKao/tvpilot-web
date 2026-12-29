// Roku's External Control Protocol from a web page: plain HTTP to port 8060 of the TV.
// Chrome and Edge allow this from an https page for a private IP address, after asking the person
// ("Local Network Access"). Roku sends no CORS headers, so requests go out as "no-cors": the page
// learns whether the TV answered, but never what it answered.
const PORT = 8060;

/** The address in normal form, or null unless it is an IPv4 address on a private network. */
export function privateAddress(text) {
  const parts = text.trim().split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) < 256)) return null;
  const [a, b, c, d] = parts.map(Number);
  const local = a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
  return local ? [a, b, c, d].join(".") : null;
}

/** "granted", "denied", "prompt", or null where the browser has no such permission. */
export async function localNetworkPermission() {
  for (const name of ["local-network", "local-network-access"]) { // newer name first
    try {
      return (await navigator.permissions.query({ name })).state;
    } catch { /* not known to this browser */ }
  }
  return null;
}

export class Roku {
  constructor(address) {
    this.base = `http://${address}:${PORT}`;
    this.queue = Promise.resolve();
  }

  /** Resolves when the TV answers at all; the answer itself is hidden from the page. */
  open() {
    // The first request waits while the person answers the browser's question.
    return this.request("GET", "/query/device-info", 60000);
  }

  async request(method, path, timeout = 10000) {
    const started = performance.now();
    try {
      await fetch(this.base + path, {
        method, mode: "no-cors", cache: "no-store", credentials: "omit",
        referrerPolicy: "no-referrer", // the TV need not know which page this is
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      const permission = await localNetworkPermission();
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      let text = "連不到電視，瀏覽器沒有收到這個位址的回應";
      if (permission === "denied") text = "瀏覽器不允許這個網頁連到區網。請按網址列左邊的圖示，允許「區域網路」，再重新整理";
      else if (permission === null) text = "這個瀏覽器不支援從網頁連到區網。請改用新版的 Chrome 或 Edge";
      else if (e.name === "TimeoutError") text = "電視沒有在時間內回應";
      // A TV that answers anything, "403 Forbidden" included, does not end up here.
      throw Object.assign(new Error(text), { details: `${e.name}: ${e.message} | ${seconds} s | permission: ${permission}` });
    }
  }

  /** Sends one key after the other, in the order pressed. */
  press(key) {
    const sent = this.queue.then(() => this.request("POST", `/keypress/${key}`));
    this.queue = sent.catch(() => {});
    return sent;
  }

  async type(text) {
    for (const character of text) await this.press(`Lit_${encodeURIComponent(character)}`);
  }
}
