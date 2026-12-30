import { describe, expect, it } from "vitest";
import { clientAddress, limitKey } from "../src/address.ts";

const fly = "172.16.3.4";
describe("who is asking", () => {
  it.each([
    ["Fly's proxy names the visitor", fly, { "fly-client-ip": "203.0.113.9" }, true, "203.0.113.9"],
    ["also when Node writes the proxy as IPv6", `::ffff:${fly}`, { "fly-client-ip": "2001:db8::1" }, true, "2001:db8::1"],
    ["at home the header is a lie", "192.168.1.20", { "fly-client-ip": "203.0.113.9" }, false, "192.168.1.20"],
    ["at home even from a private range like Fly's", fly, { "fly-client-ip": "203.0.113.9" }, false, fly],
    ["on Fly, only the proxy is believed", "198.51.100.7", { "fly-client-ip": "203.0.113.9" }, true, "198.51.100.7"],
    ["X-Forwarded-For never counts", fly, { "x-forwarded-for": "1.2.3.4" }, true, fly],
    ["two answers are no answer", fly, { "fly-client-ip": "1.2.3.4, 203.0.113.9" }, true, fly],
  ])("%s", (_name, peer, headers, behindFly, expected) => expect(clientAddress(peer, headers, behindFly)).toBe(expected));

  it("counts one IPv6 home as one visitor", () => {
    expect(limitKey("2001:db8:1:2::1")).toBe(limitKey("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd"));
    expect(limitKey("2001:db8:1:2::1")).not.toBe(limitKey("2001:db8:1:3::1"));
    expect(limitKey("::1")).toBe("0:0:0:0");
    expect(limitKey("203.0.113.9")).toBe("203.0.113.9");
  });
});
