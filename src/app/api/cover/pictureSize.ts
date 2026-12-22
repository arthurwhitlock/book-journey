export type PictureSize = { width: number; height: number };

const text = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

function jpegSize(bytes: Uint8Array): PictureSize | null {
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Start-of-frame markers hold the size; C4, C8 and CC are other tables.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[at + 5]! << 8) | bytes[at + 6]!, width: (bytes[at + 7]! << 8) | bytes[at + 8]! };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) at += 2;
    else at += 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
  }
  return null;
}

function webpSize(bytes: Uint8Array): PictureSize | null {
  if (bytes.length < 30) return null;
  const kind = text(bytes, 12, 16);
  if (kind === "VP8X") {
    return {
      width: 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16)),
      height: 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16)),
    };
  }
  if (kind === "VP8 ") {
    return { width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff, height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff };
  }
  if (kind === "VP8L") {
    const [a, b, c, d] = [bytes[21]!, bytes[22]!, bytes[23]!, bytes[24]!];
    return { width: 1 + (((b & 0x3f) << 8) | a), height: 1 + (((d & 0x0f) << 10) | (c << 2) | (b >> 6)) };
  }
  return null;
}

/** AVIF keeps the size in "ispe" boxes; the largest is the picture, smaller ones are its tiles. */
function avifSize(bytes: Uint8Array): PictureSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let best: PictureSize | null = null;
  const end = Math.min(bytes.length - 16, 8192);
  for (let i = 4; i < end; i += 1) {
    if (bytes[i] !== 0x69 || text(bytes, i, i + 4) !== "ispe") continue;
    const size = { width: view.getUint32(i + 8), height: view.getUint32(i + 12) };
    if (!best || size.width * size.height > best.width * best.height) best = size;
  }
  return best;
}

/** A picture's width and height, read from its first bytes without decoding it. */
export function pictureSize(bytes: Uint8Array, type: string): PictureSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size: PictureSize | null = null;
  if (type === "image/jpeg") size = jpegSize(bytes);
  else if (type === "image/png" && bytes.length >= 24) size = { width: view.getUint32(16), height: view.getUint32(20) };
  else if (type === "image/gif" && bytes.length >= 10) size = { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  else if (type === "image/webp") size = webpSize(bytes);
  else if (type === "image/avif") size = avifSize(bytes);
  return size && size.width > 0 && size.height > 0 ? size : null;
}
