// Opens TVPilot on the Raspberry Pi. The address stays in this browser; the access token is
// asked for by the Pi itself and never passes through this page.
const PORT = 8000;
const address = document.getElementById("address");
const note = document.getElementById("note");

/** The Pi's address as a URL, or null when it is not one on a home network. */
function piUrl(text) {
  const match = text.trim().match(/^(?:http:\/\/)?([a-z0-9.-]+)(?::(\d{1,5}))?(?:\/.*)?$/i);
  if (!match) return null;
  const host = match[1].toLowerCase();
  const parts = host.split(".").map(Number);
  const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && parts.every((part) => part <= 255);
  const [a, b] = parts;
  const home = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  const local = /^[a-z0-9][a-z0-9-]*\.local$/.test(host);
  const port = Number(match[2] ?? PORT);
  return ((ipv4 && home) || local) && port > 0 && port < 65536 ? `http://${host}:${port}/` : null;
}

try { address.value = localStorage.getItem("pi-address") ?? ""; } catch { /* storage is off */ }

document.getElementById("open").addEventListener("submit", (event) => {
  event.preventDefault();
  const url = piUrl(address.value);
  if (!url) {
    note.textContent = "請輸入家裡網路的 IP，例如 192.168.1.20，或 tvpilot.local。";
    note.className = "bad";
    address.focus();
    return;
  }
  const { hostname, port } = new URL(url);
  try { localStorage.setItem("pi-address", port === String(PORT) ? hostname : `${hostname}:${port}`); } catch { /* storage is off */ }
  note.textContent = "正在開啟樹莓派上的 TVPilot…";
  note.className = "";
  location.assign(url);
});
