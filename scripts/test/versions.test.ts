import { expect, it } from "vitest";
import { portFor } from "../lib/versions.ts";

it("gives every version its own port, away from the ones the game normally uses", () => {
  expect(["v0.1", "v0.5", "v0.12", "v1.0", "v1.2"].map(portFor)).toEqual([3301, 3305, 3312, 3400, 3402]);
  expect(() => portFor("main")).toThrow("not a version");
});
