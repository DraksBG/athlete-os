import { describe, it, expect } from "vitest";

import { placeholder } from "./index.js";

describe("@athleteos/schemas — Phase 0 smoke", () => {
  it("exports the placeholder constant", () => {
    expect(placeholder).toBe("athleteos");
  });
});
