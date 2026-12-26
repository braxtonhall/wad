// Makes a blank channel WAD: a white banner and icon with an empty logo picture each, half a second of silence, and no program.
// The file structures are ones known to run on a real Wii.
(() => {
const { view, concat, padTo, ascii, u8Build, imd5, lz77, md5, LANGS } = WC;
// Nintendo's public signing certificates, the same in every WAD. The Wii needs them to install one.
const CERT = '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';
const bytes = (n, fn) => { const b = new Uint8Array(n); fn(view(b), b); return b; }, floats = (...x) => bytes(4 * x.length, v => x.forEach((f, i) => v.setFloat32(4 * i, f)));
const text = (s, n) => bytes(n, (_, b) => b.set(ascii(s))), u16 = (...x) => bytes(2 * x.length, v => x.forEach((n, i) => v.setUint16(2 * i, n))), u32 = (...x) => bytes(4 * x.length, v => x.forEach((n, i) => v.setUint32(4 * i, n)));
const section = (tag, ...body) => { const b = padTo(concat(body), 4); return concat([ascii(tag), u32(b.length + 8), b]); };
const file = (tag, list) => { const b = concat(list); return concat([ascii(tag), u16(0xfeff, 8), u32(b.length + 16), u16(16, list.length), b]); };

// pics: [{name, w, h, y}], drawn in order, centred and moved up by y, each with a picture and material of its own name
const material = p => concat([text(p.name, 20), u16(0, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255), u32(~0, ~0, ~0, ~0), u32(0x111), u32(p.i << 16), floats(0, 0, 0, 1, 1), u32(0x01041e00)]);
const pane = (flags, name, w, h, y = 0) => concat([u32(flags), text(name, 24), floats(0, y, 0, 0, 0, 0, 1, 1, w, h)]);
const picture = (p, i) => section('pic1', pane(0x0104ff00, p.name, p.w, p.h, p.y), u32(~0, ~0, ~0, ~0), u16(i, 0x100), floats(0, 0, 1, 0, 0, 1, 1, 1));
function layout(pics) {
  const names = pics.map(p => ascii(p.name + '.tpl\0')), n = pics.length; let at = 8 * n; const where = names.flatMap(s => { const o = at; at += s.length; return [o, 0]; });
  const mats = pics.map((p, i) => material({ ...p, i }));
  return file('RLYT', [section('lyt1', u32(0x01000000), floats(608, 456)), section('txl1', u16(n, 0), u32(...where), ...names), section('mat1', u16(n, 0), u32(...mats.map((m, i) => 12 + 4 * n + i * m.length)), ...mats),
    section('pan1', pane(0x0504ff00, 'RootPane', 608, 456)), section('pas1'), ...pics.map(picture), section('pae1'), section('grp1', text('RootGroup', 16), u16(0, 0))]);
}
// An animation that holds one pane at its normal size
function still(name, frames) {
  const curve = target => concat([Uint8Array.of(0, target, 2, 0), u16(2, 0), u32(12), floats(0, 1, 0, frames, 1, 0)]), x = curve(6), y = curve(7);
  return file('RLAN', [section('pai1', u16(frames, 0x100, 0, 1), u32(20, 24), text(name, 20), u32(0x01000000, 28), ascii('RLPA'), u32(0x02000000, 16, 16 + x.length), x, y)]);
}
const plain = (w, h, format, level) => WC.tpl.encode({ w, h, data: new Uint8ClampedArray(w * h * 4).fill(level) }, format);
const part = (k, bg, logo) => u8Build([{ path: `/arc/anim/${k}.brlan`, data: still('logo', 240) }, { path: `/arc/blyt/${k}.brlyt`, data: layout([{ name: 'background', w: bg[0], h: bg[1] }, { name: 'logo', w: logo[0], h: logo[1], y: logo[5] }]) }, { path: '/arc/timg/background.tpl', data: plain(bg[2], bg[3], 4, 255) }, { path: '/arc/timg/logo.tpl', data: plain(logo[2], logo[3], logo[4], 0) }]);

function blankApp(name) { // each size: width and height on screen, then of the picture; the banner's logo sits above the middle, clear of the Wii Menu's buttons
  const icon = imd5(lz77(part('icon', [170, 96, 172, 96], [96, 48, 144, 72, 5]))), banner = imd5(lz77(part('banner', [832, 456, 624, 344], [400, 200, 400, 200, 6, 50]))), sound = imd5(WC.sound.encodeBns([new Float32Array(16000)], 32000, null));
  const head = bytes(0x600, (v, b) => { b.set(ascii('IMET'), 64); [0x600, 3, icon.length - 32, banner.length - 32, sound.length - 32].forEach((n, i) => v.setUint32(68 + 4 * i, n)); LANGS.forEach((l, k) => { if (l) for (let i = 0; i < name.length; i++) v.setUint16(64 + 0x1c + 84 * k + 2 * i, name.charCodeAt(i)); }); });
  head.set(md5(head), 0x5f0); return concat([head, u8Build([{ path: '/meta/banner.bin', data: banner }, { path: '/meta/icon.bin', data: icon }, { path: '/meta/sound.bin', data: sound }])]);
}
// Official channels and games don't start with these letters
const randomId = () => { const r = crypto.getRandomValues(new Uint8Array(4)), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; return 'VYZ'[r[0] % 3] + [1, 2, 3].map(i => A[r[i] % 36]).join(''); };
function blankWad(id = randomId(), name = 'New Channel') {
  const cert = Uint8Array.from(atob(CERT), c => c.charCodeAt(0)), tid = Uint8Array.of(0, 1, 0, 1, 0, 0, 0, 0);
  const tik = bytes(0x2a4, (v, b) => { v.setUint32(0, 0x10001); b.set(ascii('Root-CA00000001-XS00000003'), 0x140); v.setUint16(0x1e4, 0xffff); b.fill(255, 0x222, 0x262); });
  const tmd = bytes(0x1e4, (v, b) => { v.setUint32(0, 0x10001); b.set(ascii('Root-CA00000001-CP00000004'), 0x140); v.setUint32(0x184, 1); v.setUint32(0x188, 58); v.setUint32(0x194, 1); v.setUint16(0x19c, 3); v.setUint32(0x1d8, 1); }); // same settings as build() gives a new program
  const hdr = concat([u32(32, 0x49730000, cert.length, 0, tik.length, 0, 0, 0)]);
  return WC.writeWad({ hdr, cert, tik, tmd, tid, id, key: ascii('blank wii title!'), boot: 1, footer: new Uint8Array(0), contents: [{ cid: 0, index: 0, type: 1, data: blankApp(name) }] });
}
Object.assign(WC, { blankWad, layoutParts: { material, picture, section, pane }, stillAnim: still });
})();
