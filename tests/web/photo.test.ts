import { describe, expect, it } from "vitest";
import { photoSize, rgb24, targetSize } from "../../apps/web/app/body/pixels";

function png(w: number, h: number) {
  const buffer = new DataView(new ArrayBuffer(24));
  [0x89504e47, 0x0d0a1a0a, 13, 0x49484452, w, h].forEach((value, i) =>
    buffer.setUint32(i * 4, value),
  );
  return buffer;
}
function jpeg(code: number, length = 10) {
  return new DataView(
    Uint8Array.from([
      255,
      216,
      255,
      255,
      225,
      0,
      length,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      255,
      code,
      0,
      8,
      8,
      1,
      128,
      2,
      16,
      3,
    ]).buffer,
  );
}
describe("photo boundaries", () => {
  it("checks MIME against signature and reads both PNG edges", () => {
    expect(photoSize(png(6000, 4000), "image/png")).toEqual({
      width: 6000,
      height: 4000,
    });
    expect(() => photoSize(png(100, 8), "image/jpeg")).toThrow();
    expect(() => photoSize(jpeg(192), "image/png")).toThrow();
    expect(() => photoSize(png(1, 1), "image/svg+xml")).toThrow();
  });
  it.each([192, 193, 194])("reads JPEG SOF %s after APP1", (code) => {
    expect(photoSize(jpeg(code), "image/jpeg")).toEqual({
      width: 528,
      height: 384,
    });
  });
  it("refuses corrupt headers and oversized images", () => {
    for (const [w, h] of [
      [0, 1],
      [9, 0],
      [1, 8193],
      [6001, 4000],
      [0xffffffff, 0xffffffff],
    ] as const)
      expect(() => photoSize(png(w, h), "image/png")).toThrow(RangeError);
    for (const view of [
      jpeg(192, 0),
      jpeg(192, 30),
      jpeg(218),
      jpeg(217),
      new DataView(new ArrayBuffer(0)),
    ])
      expect(() => photoSize(view, "image/jpeg")).toThrow();
  });
  it("uses the oriented aspect ratio without upscaling", () => {
    expect(targetSize(4, 3)).toEqual({ width: 4, height: 3 });
    expect(targetSize(3000, 4000)).toEqual({ width: 960, height: 1280 });
    expect(targetSize(8192, 1)).toEqual({ width: 1280, height: 1 });
  });
  it("packs exactly three bytes per pixel across chunk boundaries", () => {
    const data = Uint8ClampedArray.from(
      { length: 4099 * 4 },
      (_, i) => i % 256,
    );
    expect(Buffer.from(rgb24(data), "base64")).toEqual(
      Buffer.from(data.filter((_, i) => i % 4 !== 3)),
    );
  });
});
