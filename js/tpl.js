// Wii textures (.tpl): decode every format, encode the useful ones.
(() => {
const { view } = WC;
const FORMATS = { 0: 'I4', 1: 'I8', 2: 'IA4', 3: 'IA8', 4: 'RGB565', 5: 'RGB5A3', 6: 'RGBA8', 8: 'CI4', 9: 'CI8', 10: 'CI14', 14: 'CMPR' };
const BLOCK = { 0: [8, 8, 32], 1: [8, 4, 32], 2: [8, 4, 32], 3: [4, 4, 32], 4: [4, 4, 32], 5: [4, 4, 32], 6: [4, 4, 64], 8: [8, 8, 32], 9: [8, 4, 32], 10: [4, 4, 32], 14: [8, 8, 32] };
const c565 = v => { const r = v >> 11 & 31, g = v >> 5 & 63, b = v & 31; return [r << 3 | r >> 2, g << 2 | g >> 4, b << 3 | b >> 2, 255]; };
const c5a3 = v => v & 0x8000 ? [10, 5, 0].map(s => { const x = v >> s & 31; return x << 3 | x >> 2; }).concat(255) : [(v >> 8 & 15) * 17, (v >> 4 & 15) * 17, (v & 15) * 17, Math.round((v >> 12 & 7) * 255 / 7)];
const cia8 = v => [v & 255, v & 255, v & 255, v >> 8];

function info(d) {
  const v = view(d); if (v.getUint32(0) !== 0x0020af30) throw new Error('Not a TPL texture');
  const t = v.getUint32(8), ih = v.getUint32(t), ph = v.getUint32(t + 4);
  return { w: v.getUint16(ih + 2), h: v.getUint16(ih), f: v.getUint32(ih + 4), off: v.getUint32(ih + 8), ih, pal: ph && { n: v.getUint16(ph), f: v.getUint32(ph + 4), off: v.getUint32(ph + 8) } };
}
function decode(d) {
  const { w, h, f, off, pal } = info(d); let P; if (pal) { const v = view(d); P = Array.from({ length: pal.n }, (_, i) => [cia8, c565, c5a3][pal.f](v.getUint16(pal.off + 2 * i))); } return pixels(d.subarray(off), w, h, f, P);
}
// Just the picture's own bytes, without anything around them. P: its palette
function pixels(d, w, h, f, P) {
  const B = BLOCK[f]; if (!B) throw new Error('Unknown texture format ' + f); const [bw, bh] = B, o = new Uint8ClampedArray(w * h * 4); let p = 0;
  const put = (x, y, c) => { if (x < w && y < h) { const q = 4 * (y * w + x); o[q] = c[0]; o[q + 1] = c[1]; o[q + 2] = c[2]; o[q + 3] = c[3]; } };
  for (let y = 0; y < h; y += bh) for (let x = 0; x < w; x += bw, p += B[2]) {
    if (f === 14) for (let s = 0; s < 4; s++) {
      const q = p + 8 * s, c0 = d[q] << 8 | d[q + 1], c1 = d[q + 2] << 8 | d[q + 3], a = c565(c0), b = c565(c1), mix = (m, n, k) => [0, 1, 2].map(i => (a[i] * m + b[i] * n) / k | 0); // (the Wii's own fractions: eighths, where other DXT1 decoders use thirds)
      const C = c0 > c1 ? [a, b, mix(5, 3, 8).concat(255), mix(3, 5, 8).concat(255)] : [a, b, mix(1, 1, 2).concat(255), mix(1, 1, 2).concat(0)];
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) put(x + (s & 1) * 4 + i, y + (s >> 1) * 4 + j, C[d[q + 4 + j] >> 6 - 2 * i & 3]);
    } else for (let j = 0, k = 0; j < bh; j++) for (let i = 0; i < bw; i++, k++) {
      let c, v;
      if (f === 6) c = [d[p + 2 * k + 1], d[p + 32 + 2 * k], d[p + 33 + 2 * k], d[p + 2 * k]];
      else {
        v = f === 0 || f === 8 ? d[p + (k >> 1)] >> (k & 1 ? 0 : 4) & 15 : f === 1 || f === 2 || f === 9 ? d[p + k] : d[p + 2 * k] << 8 | d[p + 2 * k + 1];
        c = f === 0 ? [v * 17, v * 17, v * 17, v * 17] : f === 1 ? [v, v, v, v] : f === 2 ? [(v & 15) * 17, (v & 15) * 17, (v & 15) * 17, (v >> 4) * 17] : f === 3 ? cia8(v) : f === 4 ? c565(v) : f === 5 ? c5a3(v) : P[f === 10 ? v & 0x3fff : v] || [0, 0, 0, 0];
      }
      put(x + i, y + j, c);
    }
  }
  return { w, h, f, data: o };
}
function cmprBlock(px, out, q) { // 16 RGBA pixels: ends of the longest colour axis, then nearest of the palette
  const solid = px.filter(c => c[3] >= 128), clear = solid.length < 16; let a = [0, 0, 0], b = a;
  if (solid.length) {
    const m = [0, 1, 2].map(i => solid.reduce((s, c) => s + c[i], 0) / solid.length); let ax = [1, 1, 1];
    const cov = [0, 1, 2].map(i => [0, 1, 2].map(j => solid.reduce((s, c) => s + (c[i] - m[i]) * (c[j] - m[j]), 0)));
    for (let k = 0; k < 6; k++) { const n = cov.map(r => r[0] * ax[0] + r[1] * ax[1] + r[2] * ax[2]), l = Math.hypot(...n); if (l < 1e-6) break; ax = n.map(x => x / l); }
    let lo = Infinity, hi = -Infinity; for (const c of solid) { const t = c[0] * ax[0] + c[1] * ax[1] + c[2] * ax[2]; if (t < lo) { lo = t; a = c; } if (t > hi) { hi = t; b = c; } }
  }
  const to = c => Math.round(c[0] * 31 / 255) << 11 | Math.round(c[1] * 63 / 255) << 5 | Math.round(c[2] * 31 / 255); let c0 = to(a), c1 = to(b);
  if (clear ? c0 > c1 : c0 < c1) [c0, c1] = [c1, c0];
  const A = c565(c0), B = c565(c1), mix = (m, n) => [0, 1, 2].map(i => (A[i] * m + B[i] * n) / (m + n)), C = c0 > c1 ? [A, B, mix(5, 3), mix(3, 5)] : [A, B, mix(1, 1)];
  out[q] = c0 >> 8; out[q + 1] = c0; out[q + 2] = c1 >> 8; out[q + 3] = c1;
  px.forEach((c, i) => { let k = 3; if (c[3] >= 128 || c0 > c1) { let e = Infinity; C.forEach((z, n) => { const s = (z[0] - c[0]) ** 2 + (z[1] - c[1]) ** 2 + (z[2] - c[2]) ** 2; if (s < e) { e = s; k = n; } }); } out[q + 4 + (i >> 2)] |= k << 6 - 2 * (i & 3); });
}
// Make a new one-image TPL. img = {w, h, data: RGBA}; wrap/filter settings are carried over from `like`.
function encode(img, f, like) {
  const { w, h, data } = img, B = BLOCK[f], [bw, bh] = B, bx = Math.ceil(w / bw), by = Math.ceil(h / bh), out = new Uint8Array(64 + bx * by * B[2]), v = view(out); let p = 64;
  v.setUint32(0, 0x0020af30); v.setUint32(4, 1); v.setUint32(8, 12); v.setUint32(12, 20);
  if (like) { const i = info(like); out.set(like.subarray(i.ih + 12, i.ih + 36), 32); } else { v.setUint32(40, 1); v.setUint32(44, 1); }
  v.setUint16(20, h); v.setUint16(22, w); v.setUint32(24, f); v.setUint32(28, 64);
  const get = (x, y) => { const q = 4 * (Math.min(y, h - 1) * w + Math.min(x, w - 1)); return [data[q], data[q + 1], data[q + 2], data[q + 3]]; };
  const lum = c => Math.round(.299 * c[0] + .587 * c[1] + .114 * c[2]);
  for (let y = 0; y < h; y += bh) for (let x = 0; x < w; x += bw, p += B[2]) {
    if (f === 14) for (let s = 0; s < 4; s++) { const px = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) px.push(get(x + (s & 1) * 4 + i, y + (s >> 1) * 4 + j)); cmprBlock(px, out, p + 8 * s); }
    else for (let j = 0, k = 0; j < bh; j++) for (let i = 0; i < bw; i++, k++) {
      const c = get(x + i, y + j);
      if (f === 6) { out[p + 2 * k] = c[3]; out[p + 2 * k + 1] = c[0]; out[p + 32 + 2 * k] = c[1]; out[p + 33 + 2 * k] = c[2]; }
      else if (f === 0) out[p + (k >> 1)] |= Math.round(lum(c) * c[3] / 255 / 17) << (k & 1 ? 0 : 4); // one number is both brightness and opacity
      else if (f === 1) out[p + k] = Math.round(lum(c) * c[3] / 255);
      else if (f === 2) out[p + k] = Math.round(c[3] / 17) << 4 | Math.round(lum(c) / 17);
      else {
        let n; if (f === 3) n = c[3] << 8 | lum(c); else if (f === 4) n = Math.round(c[0] * 31 / 255) << 11 | Math.round(c[1] * 63 / 255) << 5 | Math.round(c[2] * 31 / 255);
        else { const a = Math.round(c[3] * 7 / 255); n = a === 7 ? 0x8000 | Math.round(c[0] * 31 / 255) << 10 | Math.round(c[1] * 31 / 255) << 5 | Math.round(c[2] * 31 / 255) : a << 12 | Math.round(c[0] / 17) << 8 | Math.round(c[1] / 17) << 4 | Math.round(c[2] / 17); }
        out[p + 2 * k] = n >> 8; out[p + 2 * k + 1] = n;
      }
    }
  }
  return out;
}
WC.tpl = { info, decode, pixels, encode, FORMATS, writable: [6, 5, 4, 14, 3, 2, 1, 0] };
})();
