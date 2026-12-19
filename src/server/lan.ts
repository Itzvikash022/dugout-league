import os from "os";
import QRCode from "qrcode";

const VIRTUAL_ADAPTER_RE =
  /vethernet|docker|vmnet|vbox|virtual|hyper-v|wsl|tailscale|zerotier|tun|tap|br-|bridge|loopback/i;

export function isLanMode(): boolean {
  return process.env.LAN_MODE === "1" || process.env.LAN_MODE === "true";
}

export function detectLanIpv4(): string {
  const override = process.env.LAN_HOST?.trim();
  if (override) return override;

  const ifaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> = [];

  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs || VIRTUAL_ADAPTER_RE.test(name)) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      // Prefer RFC1918 private LAN addresses (192.168.x.x > 10.x.x.x > 172.16-31.x.x)
      let priority = 3;
      if (addr.address.startsWith("192.168.")) priority = 1;
      else if (addr.address.startsWith("10.")) priority = 2;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address)) priority = 2;
      else if (addr.address.startsWith("169.254.")) continue; // skip link-local
      candidates.push({ name, address: addr.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? "127.0.0.1";
}

export interface LanJoinInfo {
  enabled: boolean;
  host: string;
  port: number;
  protocol: "http" | "https";
  url: string;
  httpsConfigured: boolean;
}

export function getLanJoinInfo(port = Number(process.env.PORT ?? 3000)): LanJoinInfo {
  const enabled = isLanMode();
  const host = enabled ? detectLanIpv4() : "localhost";
  const httpsConfigured = Boolean(process.env.LAN_HTTPS_CERT && process.env.LAN_HTTPS_KEY);
  const protocol: "http" | "https" = httpsConfigured ? "https" : "http";
  const url = `${protocol}://${host}:${port}`;
  return { enabled, host, port, protocol, url, httpsConfigured };
}

export async function getLanQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, { width: 220, margin: 1 });
}

export async function printLanBanner(info: LanJoinInfo): Promise<void> {
  if (!info.enabled) return;
  try {
    const qr = await QRCode.toString(info.url, { type: "terminal", small: true });
    console.log("\n========================================");
    console.log("  LOCAL NETWORK MODE (LAN_MODE=1)");
    console.log(`  Join URL: ${info.url}`);
    console.log(`  LAN Check: ${info.url}/lan-check`);
    if (!info.httpsConfigured) {
      console.log("  Note: Plain HTTP disables SW/PWA/Push on phones.");
    }
    console.log("========================================\n");
    console.log(qr);
  } catch {
    console.log(`LAN Mode active — Join URL: ${info.url}`);
  }
}
