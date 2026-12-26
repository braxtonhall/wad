// Channel sounds: decode BNS (Nintendo ADPCM) and WAV, make looping BNS files, and add silence in front without re-encoding.
(() => {
const { view, cstr, concat, ascii, align } = WC;
/* A channel's sound and animation are separate files, and whatever shows the channel starts each one when it is ready.
   Measured on 2026-12-25: Dolphin starts the sound 0.24 s after the animation; a real Wii, filmed, starts it 0.172 s sooner than that. */
const TIMING = { wii: 0.07, dolphin: 0.242 }, HARDWARE_DELAY = 0.172;
const clamp16 = v => v < -32768 ? -32768 : v > 32767 ? 32767 : v;

function bnsInfo(d) {
  const v = view(d), io = v.getUint32(16), dof = v.getUint32(24), i = io + 8, ch = d[i + 2], list = i + v.getUint32(i + 16);
  if (d[i] !== 0) throw new Error('This sound uses an encoding that can’t be read');
  return { io, dof, i, loop: !!d[i + 1], ch, rate: v.getUint16(i + 4), loopStart: v.getUint32(i + 8), n: v.getUint32(i + 12), chans: Array.from({ length: ch }, (_, c) => { const p = i + v.getUint32(list + 4 * c); return { p, data: dof + 8 + v.getUint32(p), dsp: i + v.getUint32(p + 4) }; }) };
}
function decodeBns(d) {
  const b = bnsInfo(d), v = view(d);
  const pcm = b.chans.map(({ data, dsp }) => {
    const o = new Float32Array(b.n); let h1 = 0, h2 = 0, q = data;
    for (let n = 0; n < b.n; q += 8) {
      const s = 1 << (d[q] & 15), k = d[q] >> 4 & 7, c1 = v.getInt16(dsp + 4 * k), c2 = v.getInt16(dsp + 4 * k + 2);
      for (let j = 2; j < 16 && n < b.n; j++) { let x = d[q + (j >> 1)] >> (j & 1 ? 0 : 4) & 15; if (x > 7) x -= 16; const r = clamp16((x * s << 11) + 1024 + c1 * h1 + c2 * h2 >> 11); h2 = h1; h1 = r; o[n++] = r / 32768; }
    }
    return o;
  });
  return { kind: 'BNS', rate: b.rate, pcm, n: b.n, loop: b.loop, loopStart: b.loopStart };
}
function decodeWav(d) {
  const v = view(d); let p = 12, fmt, data;
  while (p + 8 <= d.length) { const id = cstr(d, p, 4), z = Math.min(v.getUint32(p + 4, true), d.length - p - 8); if (id === 'fmt ') fmt = { tag: v.getUint16(p + 8, true), ch: v.getUint16(p + 10, true), rate: v.getUint32(p + 12, true), bits: v.getUint16(p + 22, true) }; if (id === 'data') data = [p + 8, z, p + 4]; p += 8 + align(z, 2); }
  if (!fmt || !data || fmt.tag !== 1 || (fmt.bits !== 16 && fmt.bits !== 8)) throw new Error('This WAV’s encoding can’t be read');
  const s = fmt.bits / 8 * fmt.ch, n = Math.floor(data[1] / s), pcm = Array.from({ length: fmt.ch }, (_, c) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = fmt.bits === 16 ? v.getInt16(data[0] + i * s + 2 * c, true) / 32768 : (d[data[0] + i * s + c] - 128) / 128; return o; });
  return { kind: 'WAV', rate: fmt.rate, pcm, n, loop: false, loopStart: 0, fmt, at: data };
}
function decode(d) { const t = cstr(d, 0, 4); if (t === 'BNS ') return decodeBns(d); if (t === 'RIFF') return decodeWav(d); throw new Error('This channel’s sound is in a format that can’t be played here'); }

// Add silence in front. The music itself is copied as is; silence is whole ADPCM frames (14 samples), so nothing is re-encoded.
function delay(d, seconds) {
  if (seconds <= 0) return d;
  if (cstr(d, 0, 4) === 'RIFF') {
    const w = decodeWav(d), add = Math.round(seconds * w.rate) * w.fmt.ch * w.fmt.bits / 8, o = concat([d.subarray(0, w.at[0]), new Uint8Array(add).fill(w.fmt.bits === 8 ? 128 : 0), d.subarray(w.at[0])]), v = view(o);
    v.setUint32(4, v.getUint32(4, true) + add, true); v.setUint32(w.at[2], w.at[1] + add, true); return o;
  }
  const b = bnsInfo(d), frames = Math.round(seconds * b.rate / 14), bytes = align((Math.ceil(b.n / 14) + frames) * 8, 32), head = d.slice(0, b.dof + 8), v = view(head), body = [];
  b.chans.forEach((c, k) => { const x = new Uint8Array(bytes); x.set(d.subarray(c.data, c.data + Math.ceil(b.n / 14) * 8), frames * 8); body.push(x); v.setUint32(c.p, k * bytes); if (frames) v.setUint16(c.dsp + 34, 0); });
  if (b.loop) v.setUint32(b.i + 8, b.loopStart + frames * 14); v.setUint32(b.i + 12, b.n + frames * 14);
  const o = concat([head, ...body]), ov = view(o); ov.setUint32(8, o.length); ov.setUint32(28, o.length - b.dof); ov.setUint32(b.dof + 4, o.length - b.dof); return o;
}

// Eight predictors for a channel: group the frames by which predictor suits them, refit each group, split, repeat.
function predictors(x) {
  const F = [];
  for (let p = 0; p + 14 <= x.length; p += 14) {
    let a = 0, b = 0, c = 0, d = 0, e = 0, s = 0;
    for (let i = p; i < p + 14; i++) { const y = x[i], u = x[i - 1] || 0, w = x[i - 2] || 0; s += y * y; a += u * u; b += u * w; c += w * w; d += y * u; e += y * w; }
    if (s > 14 * 100) F.push([a / s, b / s, c / s, d / s, e / s]);
  }
  const err = (f, k) => 1 + k[0] * k[0] * f[0] + 2 * k[0] * k[1] * f[1] + k[1] * k[1] * f[2] - 2 * k[0] * f[3] - 2 * k[1] * f[4];
  const fit = g => { const t = [0, 0, 0, 0, 0]; for (const f of g) for (let i = 0; i < 5; i++) t[i] += f[i]; const a = t[0] * 1.0001 + 1e-9, c = t[2] * 1.0001 + 1e-9, D = a * c - t[1] * t[1]; return [(t[3] * c - t[4] * t[1]) / D, (t[4] * a - t[3] * t[1]) / D]; };
  let K = [F.length ? fit(F) : [0, 0]];
  while (K.length < 8) {
    K = K.flatMap(([a, b]) => [[a * 1.02 + .01, b * .98 - .01], [a * .98 - .01, b * 1.02 + .01]]);
    for (let r = 0; r < 6; r++) { const G = K.map(() => []); for (const f of F) { let m = 0, e = Infinity; K.forEach((k, i) => { const z = err(f, k); if (z < e) { e = z; m = i; } }); G[m].push(f); } K = K.map((k, i) => G[i].length ? fit(G[i]) : k); }
  }
  return K.map(k => k.map(v => clamp16(Math.round(v * 2048))));
}
function encodeChannel(x) {
  const K = predictors(x), frames = Math.ceil(x.length / 14), out = new Uint8Array(frames * 8), dec = new Int16Array(frames * 14); let h1 = 0, h2 = 0;
  const nib = new Int8Array(14), bn = new Int8Array(14), rec = new Int16Array(14), br = new Int16Array(14);
  for (let f = 0; f < frames; f++) {
    let best = Infinity, bh = 0;
    for (let k = 0; k < 8; k++) {
      const [c1, c2] = K[k]; let m = 0, a = h1, b = h2;
      for (let i = 0; i < 14; i++) { const y = x[f * 14 + i] || 0; m = Math.max(m, Math.abs(y - (c1 * a + c2 * b >> 11))); b = a; a = y; }
      let s = 0; while (s < 12 && m > 7.5 * (1 << s)) s++;
      for (let q = Math.max(0, s - 1); q <= Math.min(12, s + 1); q++) {
        let e = 0; a = h1; b = h2; const st = 1 << q;
        for (let i = 0; i < 14; i++) { const y = x[f * 14 + i] || 0, pr = c1 * a + c2 * b; let n = Math.round((y - pr / 2048) / st); n = n < -8 ? -8 : n > 7 ? 7 : n; const r = clamp16((n * st << 11) + 1024 + pr >> 11); e += (r - y) * (r - y); if (e >= best) break; nib[i] = n; rec[i] = r; b = a; a = r; }
        if (e < best) { best = e; bh = k << 4 | q; bn.set(nib); br.set(rec); }
      }
    }
    out[f * 8] = bh; for (let i = 0; i < 14; i += 2) out[f * 8 + 1 + i / 2] = (bn[i] & 15) << 4 | bn[i + 1] & 15;
    dec.set(br, f * 14); h1 = br[13]; h2 = br[12];
  }
  return { K, out, dec };
}
/* pcm: Float32Array per channel. loopStart in samples, or null for no loop.
   A loop has to begin on a 14-sample frame: move it up to 13 samples later and carry the same few samples past the end, which sounds identical. */
function encodeBns(pcm, rate, loopStart = null) {
  let x = pcm.slice(0, 2).map(c => Int16Array.from(c, v => clamp16(Math.round(v * 32767)))), ls = 0;
  if (loopStart !== null) { const add = align(loopStart, 14) - loopStart; ls = loopStart + add; x = x.map(c => { const o = new Int16Array(c.length + add), len = c.length - loopStart; o.set(c); for (let i = 0; i < add; i++) o[c.length + i] = c[loopStart + i % len]; return o; }); }
  const n = x[0].length, ch = x.length, E = x.map(encodeChannel), size = align(Math.ceil(n / 14) * 8, 32), infoSize = align(8 + 24 + ch * 4 + ch * 12 + ch * 48, 32), dof = 32 + infoSize, o = new Uint8Array(dof + align(8 + size * ch, 32)), v = view(o), i = 40;
  o.set(ascii('BNS ')); v.setUint32(4, 0xfeff0100); v.setUint32(8, o.length); v.setUint16(12, 32); v.setUint16(14, 2); v.setUint32(16, 32); v.setUint32(20, infoSize); v.setUint32(24, dof); v.setUint32(28, o.length - dof);
  o.set(ascii('INFO'), 32); v.setUint32(36, infoSize); o[i + 1] = loopStart === null ? 0 : 1; o[i + 2] = ch; v.setUint16(i + 4, rate); v.setUint32(i + 8, ls); v.setUint32(i + 12, n); v.setUint32(i + 16, 24);
  E.forEach((e, c) => {
    const p = 24 + 4 * ch + 12 * c, dsp = 24 + 16 * ch + 48 * c; v.setUint32(i + 24 + 4 * c, p); v.setUint32(i + p, c * size); v.setUint32(i + p + 4, dsp);
    e.K.flat().forEach((k, j) => v.setInt16(i + dsp + 2 * j, k)); v.setUint16(i + dsp + 34, e.out[0]);
    if (loopStart !== null) { v.setUint16(i + dsp + 40, e.out[ls / 14 * 8]); v.setInt16(i + dsp + 42, ls ? e.dec[ls - 1] : 0); v.setInt16(i + dsp + 44, ls ? e.dec[ls - 2] : 0); }
    o.set(e.out, dof + 8 + c * size);
  });
  o.set(ascii('DATA'), dof); v.setUint32(dof + 4, o.length - dof); return o;
}
// Loop points saved in a WAV by an audio editor ("smpl" chunk), in the file's own samples: [start, end, rate] or null
function wavLoop(d) {
  if (cstr(d, 0, 4) !== 'RIFF') return null; const v = view(d); let p = 12, rate = 0, loop = null;
  while (p + 8 <= d.length) { const id = cstr(d, p, 4), z = v.getUint32(p + 4, true); if (id === 'fmt ' && z >= 16) rate = v.getUint32(p + 12, true); if (id === 'smpl' && z >= 60 && p + 68 <= d.length && v.getUint32(p + 36, true)) loop = [v.getUint32(p + 52, true), v.getUint32(p + 56, true) + 1]; p += 8 + align(z, 2); }
  return loop && rate && loop[1] > loop[0] ? [...loop, rate] : null;
}
WC.sound = { TIMING, HARDWARE_DELAY, decode, delay, encodeBns, wavLoop };
})();
