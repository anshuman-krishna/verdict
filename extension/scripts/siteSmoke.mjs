import { inflateSync } from "node:zlib";

// netlify and cloudflare pages both read this format, a path then indented headers
export function headersFor(text, path) {
  const headers = [];
  let applies = false;
  for (const line of text.split("\n")) {
    if (line.trim() === "" || line.trim().startsWith("#")) {
      continue;
    }
    if (!/^\s/.test(line)) {
      const rule = line.trim();
      applies = rule.endsWith("*") ? path.startsWith(rule.slice(0, -1)) : path === rule;
    } else if (applies) {
      const colon = line.indexOf(":");
      headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
    }
  }
  return headers;
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const [da, db, dc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return da <= db && da <= dc ? a : db <= dc ? b : c;
};

// the kind of png a browser takes a screenshot in: eight bits, no palette, not interlaced
export function decodePng(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = png[25] === 6 ? 4 : 3;
  const parts = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") {
      parts.push(png.subarray(at + 8, at + 8 + length));
    }
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? data[y * stride + x - channels] : 0;
      const up = y > 0 ? data[(y - 1) * stride + x] : 0;
      const corner = x >= channels && y > 0 ? data[(y - 1) * stride + x - channels] : 0;
      const guess = [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter];
      data[y * stride + x] = raw[y * (stride + 1) + 1 + x] + guess;
    }
  }
  return { width, height, channels, data };
}

const channel = (value) => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};
const LIGHT = Float64Array.from({ length: 256 }, (_, value) => channel(value));
const luminance = (r, g, b) => 0.2126 * LIGHT[r] + 0.7152 * LIGHT[g] + 0.0722 * LIGHT[b];

export function contrast(a, b) {
  const [high, low] = a > b ? [a, b] : [b, a];
  return (high + 0.05) / (low + 0.05);
}

export function readColour(css) {
  const parts = css.match(/[\d.]+/g)?.map(Number) ?? [];
  return luminance(...parts.slice(0, 3).map(Math.round));
}

// of a colour against what is behind some boxes. one pixel in a hundred may be worse, since the
// scene has a little noise in it
export function worstContrast(picture, boxes, css) {
  const ink = readColour(css);
  const ratios = [];
  for (const { left, top, right, bottom } of boxes) {
    for (let y = Math.max(0, Math.floor(top)); y < Math.min(picture.height, bottom); y += 2) {
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(picture.width, right); x += 3) {
        const at = (y * picture.width + x) * picture.channels;
        ratios.push(contrast(ink, luminance(picture.data[at], picture.data[at + 1], picture.data[at + 2])));
      }
    }
  }
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 100)] ?? 21;
}

// how far the picture is from being one flat colour, 0 to 765
export function spread({ data, channels }) {
  let low = 765;
  let high = 0;
  for (let at = 0; at < data.length; at += channels * 31) {
    const sum = data[at] + data[at + 1] + data[at + 2];
    low = Math.min(low, sum);
    high = Math.max(high, sum);
  }
  return high - low;
}
