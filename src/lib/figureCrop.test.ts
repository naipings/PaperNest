import { describe, expect, it } from "vitest";
import { figureCropPixels } from "./figureCrop";

describe("figureCropPixels", () => {
  it("uses one scale for the crop so a wide screen stays sharp", () => {
    const crop = figureCropPixels({ x1: 100, y1: 40, x2: 300, y2: 140 }, 1600, 2);
    expect(crop.scale).toBe(12);
    expect(crop.width).toBe(Math.ceil(200 * 12));
    expect(crop.height).toBe(Math.ceil(100 * 12));
    expect(crop.offsetX).toBeCloseTo(-100 * 12);
    expect(crop.offsetY).toBeCloseTo(-40 * 12);
  });
});
