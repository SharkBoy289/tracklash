import { expect, it } from "vitest";
import { portFor } from "../lib/versions.ts";

it("gives every version its own port, away from the ones the game normally uses", () => {
  expect(["v0.1", "v0.5", "v0.12", "v1.0", "v1.2", "v1.2.1", "v1.3.0"].map(portFor)).toEqual([3301, 3305, 3312, 3400, 3402, 4402, 3403]);
  expect(() => portFor("main")).toThrow("not a version");
});
