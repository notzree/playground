// Deterministic Image Geometry & Integrity Inspector (Zero-Dependency Node 22)
// Parses PNG, JPEG, and WebP headers directly from base64 data URLs or Buffers.

import { parseDataUrl } from '../providers/liveProviders.mjs';

export function inspectImageBuffer(buf, mimeHint = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 24) {
    return { ok: false, error: 'Image buffer too small or missing', byteSize: buf?.length || 0 };
  }

  let dims = null;
  let format = 'unknown';

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offsets 16..23
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    format = 'png';
    dims = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // JPEG: FF D8
  else if (buf[0] === 0xff && buf[1] === 0xd8) {
    format = 'jpeg';
    dims = parseJpegDimensions(buf);
  }
  // WebP: RIFF....WEBP
  else if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    format = 'webp';
    dims = parseWebpDimensions(buf);
  }
  // SVG fallback check
  else if (mimeHint.includes('svg') || buf.subarray(0, 64).toString('utf8').includes('<svg')) {
    format = 'svg';
    const head = buf.subarray(0, 512).toString('utf8');
    const wMatch = head.match(/width=["']?(\d+)/);
    const hMatch = head.match(/height=["']?(\d+)/);
    if (wMatch && hMatch) {
      dims = { width: Number(wMatch[1]), height: Number(hMatch[1]) };
    }
  }

  if (!dims || !dims.width || !dims.height) {
    return { ok: false, format, error: 'Unable to parse image dimensions', byteSize: buf.length };
  }

  const aspectRatio = round4(dims.width / dims.height);
  const targetRatio = 2 / 3;
  const aspectErrorFrom2x3 = round4(Math.abs(aspectRatio - targetRatio));
  const minDim = Math.min(dims.width, dims.height);
  const isPortrait = dims.height > dims.width;
  const isRaster = format === 'png' || format === 'jpeg' || format === 'webp';
  const meetsMinRes = minDim >= 640;

  // Deterministic 0..10 image spec score:
  // 4 pts raster integrity + 3 pts resolution >= 640px + 3 pts portrait 2:3 aspect closeness
  let specScore10 = 0;
  if (isRaster) specScore10 += 4;
  if (meetsMinRes) specScore10 += 3;
  else if (minDim >= 384) specScore10 += 1.5;

  if (isPortrait) {
    if (aspectErrorFrom2x3 <= 0.04) specScore10 += 3;
    else if (aspectErrorFrom2x3 <= 0.11) specScore10 += 2;
    else specScore10 += 1;
  }

  return {
    ok: true,
    format,
    isRaster,
    width: dims.width,
    height: dims.height,
    aspectRatio,
    aspectErrorFrom2x3,
    isPortrait,
    meetsMinRes,
    byteSize: buf.length,
    specScore10: round2(specScore10)
  };
}

export function inspectImageDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { ok: false, error: 'Missing data URL', specScore10: 0 };
  }
  if (dataUrl.startsWith('data:image/svg+xml')) {
    const raw = dataUrl.includes(';base64,')
      ? Buffer.from(dataUrl.split(';base64,')[1], 'base64')
      : Buffer.from(decodeURIComponent(dataUrl.split(',')[1] || ''), 'utf8');
    return inspectImageBuffer(raw, 'image/svg+xml');
  }
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    return { ok: false, error: 'Invalid raster data URL', specScore10: 0 };
  }
  const buf = Buffer.from(parsed.base64, 'base64');
  return inspectImageBuffer(buf, parsed.mimeType);
}

function parseJpegDimensions(buf) {
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;

    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 < buf.length) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { width, height };
    }
    if (segLen < 2) break;
    offset += segLen;
  }
  return null;
}

function parseWebpDimensions(buf) {
  if (buf.length < 30) return null;
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width: w, height: h };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const w = buf.readUInt16LE(26) & 0x3fff;
    const h = buf.readUInt16LE(28) & 0x3fff;
    return { width: w, height: h };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const b0 = buf[21];
    const b1 = buf[22];
    const b2 = buf[23];
    const b3 = buf[24];
    const w = 1 + (b0 | ((b1 & 0x3f) << 8));
    const h = 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
    return { width: w, height: h };
  }
  return null;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}
