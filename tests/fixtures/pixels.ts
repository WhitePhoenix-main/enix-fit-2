import sharp from "sharp";

// Deterministic RGB test pattern. No uploaded or personal image data.
export function testPattern(width: number, height: number) {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const band =
        (Math.floor((x * 6) / width) + Math.floor((y * 4) / height)) % 3;
      data[i] = band === 1 ? 138 : 27;
      data[i + 1] = band === 0 ? 44 : band === 1 ? 201 : 115;
      data[i + 2] = band === 2 ? 125 : 65;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } });
}
