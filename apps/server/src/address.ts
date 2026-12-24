import type { IncomingHttpHeaders } from "node:http";
import { BlockList, isIP, isIPv4 } from "node:net";

/** Where Fly's proxy connects from. */
const FLY_PROXY = new BlockList();
FLY_PROXY.addSubnet("172.16.0.0", 12, "ipv4");

/**
 * Who is really asking. Only Fly's own proxy is believed about somebody else's address, and only on Fly: anyone can send the header.
 * X-Forwarded-For is no use here, because visitors can write into it and its last entry is the app's own address.
 */
export function clientAddress(peer: string | undefined, headers: IncomingHttpHeaders, behindFly: boolean): string {
  const direct = (peer ?? "").replace(/^::ffff:/i, "");
  if (!behindFly || !isIPv4(direct) || !FLY_PROXY.check(direct, "ipv4")) return direct;
  const told = headers["fly-client-ip"];
  return typeof told === "string" && isIP(told) ? told : direct;
}

/** One home gets a whole IPv6 /64, so counting single addresses would limit nobody. */
export function limitKey(address: string): string {
  if (isIP(address) !== 6) return address;
  const [head = "", tail = ""] = address.toLowerCase().split("%")[0]!.split("::");
  const front = head.split(":").filter(Boolean);
  const back = tail.split(":").filter(Boolean);
  const full = address.includes("::") ? [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back] : front;
  return full.slice(0, 4).map((part) => parseInt(part, 16).toString(16)).join(":");
}
