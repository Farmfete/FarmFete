import { describe, expect, it } from "vitest";
import { imageSize } from "@/lib/format/image-size";

describe("imageSize", () => {
  it("reads PNG dimensions", () => {
    const png = new Uint8Array(33);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x05, 0xa0, 0, 0, 0x03, 0x84]);
    expect(imageSize(png)).toEqual({ width: 1440, height: 900 });
  });
  it("reads JPEG SOF dimensions past an APP0 segment", () => {
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x02, 0x58, 0x03, 0x20, 3, 0, 0, 0, 0, 0, 0]);
    expect(imageSize(jpg)).toEqual({ width: 800, height: 600 });
  });
  it("returns null for anything else", () => {
    expect(imageSize(new TextEncoder().encode("not an image at all, just text"))).toBeNull();
  });
});
