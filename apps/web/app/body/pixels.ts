// The original file stays in this tab. The API accepts only bounded RGB pixels.
const maxSource = 12 * 1024 * 1024;
const maxPixels = 24_000_000;
const maxEdge = 8192;
const maxOutput = 1280;

export function photoSize(view: DataView, mime: string) {
  function dimensions(width: number, height: number) {
    if (
      !width ||
      !height ||
      width * height > maxPixels ||
      Math.max(width, height) > maxEdge
    )
      throw new RangeError();
    return { width, height };
  }
  if (view.byteLength > maxSource) throw new RangeError();
  if (view.byteLength < 24) throw new Error();
  if (
    mime === "image/png" &&
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(8) === 13 &&
    view.getUint32(12) === 0x49484452
  ) {
    return dimensions(view.getUint32(16), view.getUint32(20));
  }
  if (mime !== "image/jpeg" || view.getUint16(0) !== 0xffd8) throw new Error();
  // Read segment lengths before decoding baseline, extended and progressive JPEG.
  let offset = 2;
  while (offset + 4 <= view.byteLength && view.getUint8(offset++) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset + 3 > view.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) break;
    const size = view.getUint16(offset);
    if (size < 2 || offset + size > view.byteLength) break;
    if (marker >= 0xc0 && marker <= 0xc2 && size >= 8)
      return dimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
    offset += size;
  }
  throw new Error();
}

export function targetSize(width: number, height: number) {
  const scale = Math.min(1, maxOutput / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function rgb24(data: Uint8ClampedArray) {
  // 3 bytes per pixel, so each chunk ends on a base64 group boundary.
  const part = new Uint8Array(3 * 4096);
  const output: string[] = [];
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    part[n++] = data[i]!;
    part[n++] = data[i + 1]!;
    part[n++] = data[i + 2]!;
    if (n === part.length) {
      output.push(btoa(String.fromCharCode(...part)));
      n = 0;
    }
  }
  if (n) output.push(btoa(String.fromCharCode(...part.subarray(0, n))));
  return output.join("");
}
export async function preparePhoto(file: File) {
  if (file.size > maxSource) throw new RangeError();
  const expected = photoSize(new DataView(await file.arrayBuffer()), file.type);
  const image = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    if (!(
      (image.width === expected.width && image.height === expected.height) ||
      (image.width === expected.height && image.height === expected.width)
    ))
      throw new Error();
    const { width, height } = targetSize(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error();
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    const rgb = rgb24(context.getImageData(0, 0, width, height).data);
    const preview = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error())),
        "image/png",
      ),
    );
    return { width, height, rgb, preview };
  } finally {
    image.close();
  }
}
