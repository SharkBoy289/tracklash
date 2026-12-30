import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { complain, note } from "../src/log.ts";

let lines: string[];
beforeEach(() => {
  lines = [];
  vi.stubEnv("NODE_ENV", "production");
  vi.spyOn(process.stdout, "write").mockImplementation((text) => (lines.push(String(text)), true));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("writes one JSON line without the message, which can quote anything", () => {
  const e = Object.assign(new Error("no answer for q=dancing queen\nfrom Ana", { cause: new Error("Bearer secret-access") }), { status: 502, reason: "dancing queen" });
  complain("search failed", e);
  note("started", { port: 8080 });
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0]!)).toMatchObject({ level: "error", event: "search failed", error: "Error", status: 502, at: expect.stringContaining("log.test.ts") });
  expect(JSON.parse(lines[1]!)).toMatchObject({ level: "info", event: "started", port: 8080 });
  expect(lines.join("")).not.toMatch(/dancing|Ana|secret/);
});
