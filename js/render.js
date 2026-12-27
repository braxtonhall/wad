// Draw a scene with WebGL2, turning each material's TEV setup (the Wii's colour-mixing stages) into a small shader.
(() => {
// n: how many sets of picture coordinates. at: the spot in the layer, downwards, for coordinates made from that
const VS = n => `#version 300 es
layout(location=0) in vec2 pos; layout(location=1) in vec4 col; ${Array.from({ length: n }, (_, i) => `layout(location=${i + 2}) in vec2 uv${i};`).join(' ')}
uniform vec4 m0,m1; uniform vec2 screen; out vec4 vcol; out vec2 vuv[${n}]; out vec2 vpos;
void main(){ vec2 p=vec2(dot(m0,vec4(pos,0.,1.)),dot(m1,vec4(pos,0.,1.))); gl_Position=vec4(p/screen*2.,0.,1.); vcol=col; vpos=vec2(pos.x,-pos.y); ${Array.from({ length: n }, (_, i) => `vuv[${i}]=uv${i};`).join(' ')} }`;
const { sourceOf } = WC;
// Four of everything is enough for all known files. More is only made room for when a material has it.
const roomy = m => m.maps.length > 4 || m.srts.length > 4 || m.gens.some(g => g.src > 7 && g.src < 12), SETS = 8, STRIDE = 24 + 8 * SETS;
const byte = v => Math.max(0, Math.min(255, v)); // the library does this to all colours but the dark end, the light end and the third one
const CMP = ['false', 'A<R', 'A==R', 'A<=R', 'A>R', 'A!=R', 'A>=R', 'true'];
function fragment(m) {
  const swap = i => m.swap ? [0, 2, 4, 6].map(b => 'rgba'[m.swap[i] >> b & 3]).join('') : ['rgba', 'rrra', 'ggga', 'bbba'][i], N = m.maps.length, tev = WC.mixSteps(m), many = roomy(m), P = many ? 8 : 4, Q = many ? 10 : 4; // (P: room for pictures. Q: for placements)
  let s = `#version 300 es
precision highp float; in vec4 vcol; in vec2 vuv[${P}]; in vec2 vpos; out vec4 o; uniform sampler2D tex[${P}]; uniform vec4 reg[4]; uniform vec4 K[4]; uniform vec3 tm[${2 * Q}]; uniform vec3 im[6]; uniform vec2 ts[${P}]; uniform float ie[3]; uniform vec4 matCol; uniform float ga;
// The chip keeps the low 8 bits of what goes into a step, so 300 counts as 44
vec4 low(vec4 v){ return mix(v,mod(floor(v*255.+.5),256.)/255.,vec4(greaterThan(abs(v-.5),vec4(.502)))); } vec3 low(vec3 v){ return low(vec4(v,0.)).rgb; } float low(float v){ return low(vec4(v)).a; }
// ras is held to 0 to 1 first: smoothing the edges guesses corner colours just outside the layer, and one below 0 would wrap round to full
void main(){ vec4 r0=reg[0],r1=reg[1],r2=reg[2],prev=vec4(0.),T=vec4(1.),R,ras=clamp(vec4(${m.matSrc[0] ? 'vcol.rgb' : 'matCol.rgb'},${m.matSrc[1] ? 'vcol.a' : 'matCol.a'}*ga),0.,1.); vec3 a,b,c,d,k; float aa,ab,ac,ad,ka;\n`;
  const coord = gen => { const g = m.gens[gen], id = g ? sourceOf(g) ?? 0 : gen, srt = g ? (g.mtx - 30) / 3 : gen, from = id === 'spot' ? 'vpos' : id === 'colour' ? m.matSrc[0] ? 'vcol.rg' : 'matCol.rg' : `vuv[${id}]`, at = Math.min(srt, Q - 1); return id === 'colour' || !(srt >= 0 && srt < m.srts.length) ? from : `vec2(dot(tm[${2 * at}],vec3(${from},1.)),dot(tm[${2 * at + 1}],vec3(${from},1.)))`; }, tex = (map, gen) => `texture(tex[${Math.min(map, P - 1)}],${coord(gen)})`;
  {
    const CA = ['prev.rgb', 'prev.aaa', 'r0.rgb', 'r0.aaa', 'r1.rgb', 'r1.aaa', 'r2.rgb', 'r2.aaa', 'T.rgb', 'T.aaa', 'R.rgb', 'R.aaa', 'vec3(1.)', 'vec3(.5)', 'k', 'vec3(0.)'], AA = ['prev.a', 'r0.a', 'r1.a', 'r2.a', 'T.a', 'R.a', 'ka', '0.'], REG = ['prev', 'r0', 'r1', 'r2'];
    const konst = (x, alpha) => x < 8 ? (alpha ? `${(8 - x) / 8}` : `vec3(${((8 - x) / 8).toFixed(3)})`).replace(/^1$/, '1.') : x >= 16 ? `K[${x & 3}].${alpha ? 'rgba'[x - 16 >> 2] : 'rgba'[x - 16 >> 2].repeat(3)}` : x >= 12 && !alpha ? `K[${x & 3}].rgb` : alpha ? '0.' : 'vec3(0.)';
    // Distortion: a picture read as offsets (opacity sideways, blue downwards, green for the matrix's last column), counted in pixels of the picture it bends.
    const warp = m.inds.length && tev.some(t => t[13] || t[14] || t[15] & 52), mapOf = t => t[2] | (t[3] & 1) << 8, genOf = g => g < m.gens.length ? g : 0, slot = i => Math.min(i, P - 1);
    const sizeOf = g => { let k = -1; for (const i of m.inds) if (genOf(i.gen) === g) k = i.map; for (const t of tev) if (genOf(t[0]) === g && mapOf(t) < N) k = mapOf(t); return `ts[${slot(Math.max(k, 0))}]`; }, pixels = g => `${coord(g)}*${sizeOf(g)}`;
    if (warp) { s += 'vec2 at=vec2(0.);vec3 ind;float bump=0.;\n'; m.inds.forEach((i, k) => { s += `vec3 I${k}=${i.map < N ? `floor(texture(tex[${slot(i.map)}],${pixels(genOf(i.gen))}/ts[${slot(i.map)}]/vec2(${2 ** i.s}.,${2 ** i.t}.)).abg*255.+.5)` : 'vec3(255.)'};\n`; }); }
    const bend = t => {
      const mtx = t[13] >> 3 & 15, bias = t[13] & 7, f = t[15] & 3, by = [1, 8, 16, 32][f], from = pixels(genOf(t[0])), wrap = (w, c) => w === 0 ? `p.${c}` : w < 6 ? `mod(p.${c},${256 >> w - 1}.)` : '0.', on = t[12] < m.inds.length && (mtx & 3) > 0 && mtx < 12, row = 2 * (mtx & 3) - 2, from8 = t[15] >> 4 & 3;
      return `{vec2 p=${from};ind=${t[12] < m.inds.length ? `floor(I${t[12]}/${by}.)` : 'vec3(0.)'}+vec3(${[0, 1, 2].map(i => bias >> i & 1 ? (f ? '1.' : '-128.') : '0.')});at${t[15] & 4 ? '+' : ''}=vec2(${wrap(t[14] & 7, 'x')},${wrap(t[14] >> 3 & 7, 'y')})${on ? `+${mtx < 4 ? `vec2(dot(im[${row}],ind),dot(im[${row + 1}],ind))` : `p*ind.${mtx < 8 ? 'x' : 'y'}/256.*ie[${(mtx & 3) - 1}]`}` : ''};bump=${from8 && t[12] < m.inds.length ? `float((int(I${t[12]}.${'xyz'[from8 - 1]})<<${[0, 5, 4, 3][f]})&248)` : '0.'};}\n`; // (offsets by matrix, or by the picture's own position times the sideways or downwards offset)
    };
    for (const t of tev) {
      const map = mapOf(t), ras = t[1]; if (warp) s += bend(t);
      s += `T=${map < N ? `(${warp ? `texture(tex[${slot(map)}],at/ts[${slot(map)}])` : tex(map, t[0] === 255 ? 0 : t[0])}).${swap(t[3] >> 3 & 3)}` : 'vec4(1.)'};R=${ras <= 4 && !(ras & 1) ? `ras.${swap(t[3] >> 1 & 3)}` : warp && ras === 7 ? 'vec4(bump/255.)' : warp && ras === 8 ? 'vec4((bump+floor(bump/32.))/255.)' : 'vec4(0.)'};k=${konst(t[7] >> 3, false)};ka=${konst(t[11] >> 3, true)};\n`;
      const [ca, cb, cc, cd] = [t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4].map(i => CA[i]), [xa, xb, xc, xd] = [t[8] & 15, t[8] >> 4, t[9] & 15, t[9] >> 4].map(i => AA[i & 7]);
      s += `a=low(${ca});b=low(${cb});c=low(${cc});d=${cd};aa=low(${xa});ab=low(${xb});ac=low(${xc});ad=${xd};\n`;
      const mix = (op, a, b, c, d, one) => {
        const f = op & 15, bias = op >> 4 & 3, sc = [1, 2, 4, .5][op >> 6 & 3];
        if (f < 2) return `(${d}${f ? '-' : '+'}mix(${a},${b},${c})${['', '+.5', '-.5', ''][bias]})*${sc.toFixed(1)}`;
        const eq = f & 1, q = '1./255.', z = one ? '0.' : 'vec3(0.)', w = { 8: 1, 10: 2, 12: 3 }[f & 14]; if (w) { const val = v => `dot(floor(${v}.rgb*255.+.5),vec3(1.,${w > 1 ? '256.' : '0.'},${w > 2 ? '65536.' : '0.'}))`; return `${d}+((${val('a')}${eq ? '==' : '>'}${val('b')})?${c}:${z})`; }
        return one ? `${d}+((${eq ? `abs(${a}-${b})<${q}` : `${a}>${b}`})?${c}:0.)` : `${d}+${c}*${eq ? 'vec3(lessThan(abs(a-b),vec3(1./255.)))' : 'vec3(greaterThan(a,b))'}`;
      };
      const rc = REG[t[7] >> 1 & 3], ra = REG[t[11] >> 1 & 3]; s += `{vec3 nc=${mix(t[6], 'a', 'b', 'c', 'd', false)};float na=${mix(t[10], 'aa', 'ab', 'ac', 'ad', true)};${rc}.rgb=${t[7] & 1 ? 'clamp(nc,0.,1.)' : 'clamp(nc,-4.,4.)'};${ra}.a=${t[11] & 1 ? 'clamp(na,0.,1.)' : 'clamp(na,-4.,4.)'};}\n`;
    }
  }
  s += 'prev=low(prev);\n';
  if (m.alphaTest) { const [c0, c1, op, r0, r1] = m.alphaTest, e = (c, r) => `(${CMP[c].replace('A', 'q').replace('R', r.toFixed(1))})`; s += `float q=floor(prev.a*255.+.5);if(!(${[`${e(c0, r0)}&&${e(c1, r1)}`, `${e(c0, r0)}||${e(c1, r1)}`, `${e(c0, r0)}!=${e(c1, r1)}`, `${e(c0, r0)}==${e(c1, r1)}`][op & 3]}))discard;`; }
  return s + `o=${['prev', 'r0', 'r1', 'r2'][m.show || 0]};}`; // (show: another store than the one that counts in the end, for the list of steps)
}

// The two ways the library mixes text: letters in one colour, or from the dark end to the light end
const UNITS = [0, 1, 2, 3, 4, 5, 6, 7], MAPPED = { maps: [{}], srts: [], gens: [], inds: [], tev: [], matSrc: [1, 1] }, SOLID = { ...MAPPED, tev: [[0, 4, 0, 0, 255, 175, 0, 1, 71, 117, 0, 1, 0, 0, 0, 0]] };
class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true }); this.canvas = canvas; if (!gl) throw new Error('This browser can’t show the preview (it needs WebGL 2).');
    this.programs = new Map(); this.textures = new Map(); this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); [[0, 2, 0], [1, 4, 8], ...Array.from({ length: SETS }, (_, i) => [2 + i, 2, 24 + 8 * i])].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE, o); });
    this.white = this.upload({ w: 1, h: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) }); gl.enable(gl.BLEND);
  }
  upload(img) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.w, img.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return { t, w: img.w, h: img.h }; }
  setScene(S, images) { const gl = this.gl; for (const x of this.textures.values()) gl.deleteTexture(x.t); this.textures.clear(); this.S = S; this.scales = [2 ** -17, 2 ** -17, 2 ** -17]; for (const t of S.textures) if (images[t.path]) this.textures.set(t.name.toLowerCase(), this.upload(images[t.path])); }
  setTexture(name, img) { const k = name.toLowerCase(), old = this.textures.get(k); if (old) this.gl.deleteTexture(old.t); this.textures.set(k, this.upload(img)); }
  // The chip keeps each matrix's scale until another layer sets it, and offsets by position use whatever was left there.
  bends(m, all, p) {
    const gl = this.gl; all.forEach((M, i) => { if (m.isrts[i] && m.tev.some(t => (t[13] >> 3 & 15) === i + 1)) { const top = Math.max(...M.map(Math.abs)); this.scales[i] = 2 ** (top ? Math.max(-17, Math.floor(Math.log2(top)) + 1) : -17); } });
    if (p.im) gl.uniform3fv(p.im, all.flat()); if (p.ie) gl.uniform1fv(p.ie, this.scales);
  }
  // What happens past the edges belongs to each use of a picture, not to the picture: one layer can use the same one twice.
  sampler(s, t) {
    const all = this.samplers = this.samplers || {}, k = s * 4 + t, gl = this.gl; if (all[k]) return all[k]; const x = all[k] = gl.createSampler(), W = [gl.CLAMP_TO_EDGE, gl.REPEAT, gl.MIRRORED_REPEAT, gl.CLAMP_TO_EDGE];
    for (const [n, v] of [[gl.TEXTURE_WRAP_S, W[s]], [gl.TEXTURE_WRAP_T, W[t]], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.samplerParameteri(x, n, v); return x;
  }
  program(m) {
    const src = fragment(m); let p = this.programs.get(src); if (p) return p; const gl = this.gl, pr = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS(roomy(m) ? 8 : 4)], [gl.FRAGMENT_SHADER, src]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) console.error(m.name, gl.getShaderInfoLog(h), s); gl.attachShader(pr, h); }
    gl.linkProgram(pr); p = { pr }; for (const u of ['m0', 'm1', 'screen', 'tex', 'reg', 'K', 'tm', 'im', 'ts', 'ie', 'matCol', 'ga']) p[u] = gl.getUniformLocation(pr, u); this.programs.set(src, p); return p;
  }
  /* Text is drawn letter by letter, each with the top and bottom colour of its own, and always the same way: the library asks the layer's material only for its dark and light end (TextBox::DrawSelf, CharWriter). While those are see-through black and solid white a letter is all one colour. */
  text(n, M, ga, x, y, w, h, vtx) {
    const S = this.S, F = WC.font?.fontFor(S, S.layout.fonts[n.fontIdx]).font, m = S.layout.mats[n.mat]; if (!F || !m || !n.font[0] || !n.font[1]) return; const all = this.set = this.set || new WeakMap(), had = all.get(n), t = had && had.F === F && had.w === w && had.h === h && had.text === n.text ? had : { F, w, h, text: n.text, ...WC.font.setText(F, n, w, h) }; all.set(n, t);
    const by = new Map(); for (const l of t.letters) if (l.w > 0 && l.c !== 32) { if (!by.has(l.g.sheet)) by.set(l.g.sheet, []); by.get(l.g.sheet).push(l); } if (!by.size) return;
    const gl = this.gl, A = this.moves(m), regs = m.regs.slice(0, 8).map((v, i) => byte(A['RLMC0.' + (4 + i)] ?? v)), plain = F.tone && regs.every((v, i) => v === (i < 4 ? 0 : 255)), p = this.program(plain ? SOLID : MAPPED); gl.useProgram(p.pr);
    gl.uniform4f(p.m0, M[0], M[1], M[2], M[3]); gl.uniform4f(p.m1, M[4], M[5], M[6], M[7]); gl.uniform2f(p.screen, this.view.w, this.view.h); gl.uniform1f(p.ga, byte(ga * 255) / 255); gl.uniform4fv(p.reg, [...regs.map(v => v / 255), ...new Array(8).fill(0)]); gl.uniform1iv(p.tex, UNITS.slice(0, 4)); this.blend(null);
    for (const [i, L] of by) {
      const s = this.sheet(F, i), V = []; for (const l of L) { const u0 = l.g.x / s.w, v0 = l.g.y / s.h, u1 = u0 + l.g.width / s.w, v1 = v0 + F.ch / s.h, P = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => { const q = [a ? u1 : u0, b ? v1 : v0]; return [x + l.x + a * l.w, y - l.y - b * l.h, ...vtx.slice(8 * b, 8 * b + 4), ...Array.from({ length: SETS }, () => q).flat()]; }); for (const k of [0, 1, 2, 2, 1, 3]) V.push(...P[k]); }
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STREAM_DRAW); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.t); gl.bindSampler(0, this.sampler(0, 0)); gl.drawArrays(gl.TRIANGLES, 0, 4 * V.length / STRIDE);
    }
  }
  sheet(F, i) { const all = this.sheets = this.sheets || new Map(), L = all.get(F) || []; all.set(F, L); if (!L[i] || L[i].version !== F.version) { if (L[i]) this.gl.deleteTexture(L[i].t); L[i] = { ...this.upload(F.sheet(i)), version: F.version }; } return L[i]; }
  // The part of the picture that the canvas shows: view.part is [x, y, W, H], where its lower left corner is in a whole picture of W by H pixels. Without it, all of it.
  whole() { return this.view?.part || [0, 0, this.canvas.width, this.canvas.height]; }
  port() { const [x, y, W, H] = this.whole(); this.gl.viewport(-x, -y, W, H); }
  // view = {w, h: layout units across the picture, wide, lang, part}
  draw(frame, view) {
    const gl = this.gl, S = this.S, V = WC.layoutValues(S, frame, view.exact); this.placed = new Map(); this.view = view; this.port(); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.V = V;
    this.hidden = WC.foreign(S, view.lang);
    for (const n of view.hide || []) this.hidden.add(n);
    this.walk(); // (placed: where things ended up, for the editor)
  }
  // only: draw just this layer, and what's in it
  walk(only) { const within = n => { for (let p = n; p; p = p.parent) if (p === only) return true; return false; }; WC.placePanes(this.S.layout, this.V, this.view.wide, this.hidden, b => { if (!only) this.placed.set(b.n.sec, b); if (b.a > 0 && (!only || within(b.n))) this.paint(b); }); this.who = null; }
  paint({ n, m, a, x, y, w, h }) {
    const A = this.V.get('p:' + n.name) || {}, vtx = n.vtx && n.vtx.map((v, i) => byte(A['RLVC0.' + i] ?? v) / 255), one = [0, 0, 1, 0, 0, 1, 1, 1]; this.who = n;
    if (n.type === 'pic1') this.quad(n.mat, m, a, x, y, w, h, vtx, n.uv.length ? n.uv : [one]);
    if (n.type === 'txt1' && n.text) this.text(n, m, a, x, y, w, h, vtx);
    if (n.type === 'wnd1') this.window(n, m, a, x, y, w, h, vtx);
  }
  // Draw away from the picture, w by h, and look at what came out. x, y: which part of the picture, in pixels of W by H.
  aside(w, h, x, y, W, H, bg, fn) {
    const gl = this.gl, k = w + 'x' + h, all = this.asides = this.asides || {}, scales = [...this.scales]; let f = all[k]; if (!f) { f = all[k] = gl.createFramebuffer(); const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(-x, -y, W, H); gl.clearColor(bg, bg, bg, 1); gl.clear(gl.COLOR_BUFFER_BIT); fn(); const o = new Uint8Array(4 * w * h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.port(); this.scales = scales; return o;
  }
  // Does a layer leave a mark on one spot? Tried on black and on white, so that its colour doesn't matter.
  marks(b, x, y) { const [, , W, H] = this.whole(), X = Math.floor((x / this.view.w + .5) * W), Y = Math.floor((y / this.view.h + .5) * H); return [0, 1].some(bg => this.aside(1, 1, X, Y, W, H, bg, () => { this.paint(b); this.who = null; }).subarray(0, 3).some(v => Math.abs(v - 255 * bg) > 8)); }
  // How a layer comes out in the whole picture: 'seen', 'covered' by what's in front of it, or 'clear' when it's see-through
  look(n) {
    const w = 608, h = 456, shot = (bg, fn) => this.aside(w, h, 0, 0, w, h, bg, fn), was = this.hidden, all = shot(0, () => this.walk()); this.hidden = new Set([...was, n.name]); const less = shot(0, () => this.walk()); this.hidden = was;
    return all.some((v, i) => Math.abs(v - less[i]) > 2) ? 'seen' : [0, 1].some(bg => shot(bg, () => this.walk(n)).some((v, i) => i % 4 < 3 && Math.abs(v - 255 * bg) > 2)) ? 'covered' : 'clear';
  }
  /* What one of a layer's materials gives after some of its steps, w by h pixels, see-through where it is. m: the material with only those steps. W, H: the layer's size now. */
  sample(n, m, slot, w, h, W, H) {
    const gl = this.gl, S = this.S, was = this.view, mats = S.layout.mats, at = slot ? n.frames[slot - 1].mat : n.mat, old = mats[at], x = -W * (n.origin % 3) / 2, y = H * (n.origin / 3 | 0) / 2, white = new Array(16).fill(1), A = this.V?.get('p:' + n.name) || {}, size = i => { const mt = mats[n.frames[i].mat], t = mt?.maps[0] && this.texOf(mt, 0, i + 1); return t ? [t.w, t.h] : [0, 0]; };
    let X = 0, Y = 0, w_ = W, h_ = H, uv = n.uv?.length ? n.uv : [[0, 0, 1, 0, 0, 1, 1, 1]], vtx = n.vtx ? n.vtx.map((v, i) => byte(A['RLVC0.' + i] ?? v) / 255) : white; if (n.type === 'wnd1') { const q = WC.windowParts(n, size, W, H); if (slot) { const p = q.parts.find(p => p.i === slot - 1); vtx = white; if (p) { [X, Y, w_, h_] = p.at; uv = [p.uv]; } } else [X, Y, w_, h_] = q.middle; }
    this.view = { ...was, w: w_, h: h_ }; mats[at] = m; this.who = n; gl.disable(gl.BLEND); try { return this.aside(w, h, 0, 0, w, h, 0, () => this.quad(at, [1, 0, 0, -(x + X + w_ / 2), 0, 1, 0, -(y - Y - h_ / 2), 0, 0, 1, 0, 0, 0, 0, 1], 1, x + X, y - Y, w_, h_, vtx, uv, slot)); } finally { mats[at] = old; this.who = null; this.view = was; gl.enable(gl.BLEND); this.port(); }
  }
  window(n, m, a, x, y, w, h, vtx) {
    const white = new Array(16).fill(1), size = i => { const mt = this.S.layout.mats[n.frames[i].mat], t = mt?.maps[0] && this.texOf(mt, 0, i + 1); return t ? [t.w, t.h] : [0, 0]; }, { middle: [X, Y, W, H], parts } = WC.windowParts(n, size, w, h);
    this.quad(n.mat, m, a, x + X, y - Y, W, H, vtx, n.uv.length ? n.uv : [[0, 0, 1, 0, 0, 1, 1, 1]]); for (const { i, at: [X, Y, W, H], uv } of parts) this.quad(n.frames[i].mat, m, a, x + X, y - Y, W, H, white, [uv], i + 1);
  }
  // A material's movement goes to the first layer that uses it. The others keep it as the layout has it.
  moves(m, slot = 0) { const o = this.S.owner?.get(m.name); return (!o || !this.who || (o.n === this.who && o.slot === slot)) && this.V.get('m:' + m.name) || {}; }
  texOf(m, i, slot) { const A = this.moves(m, slot), mp = m.maps[i], name = A[`RLTP${i}.0`] ?? this.S.layout.tex[mp.tex]; return name && this.textures.get(name.toLowerCase()); }
  quad(mi, M, ga, x, y, w, h, vtx, uv, slot) {
    const m = this.S.layout.mats[mi]; if (!m) return; const gl = this.gl, A = this.moves(m, slot);
    const p = this.program(m), c = (k, base) => A['RLMC0.' + k] ?? base; gl.useProgram(p.pr);
    const V = []; for (const i of [1, 0, 3, 2]) { const X = x + (i & 1) * w, Y = y - (i >> 1) * h; // (this order cuts it from top left to bottom right, as the Wii does: it shows when the corners differ)
      V.push(X, Y, ...vtx.slice(4 * i, 4 * i + 4)); for (let k = 0; k < SETS; k++) { const u = uv[k] || uv[0]; V.push(u[2 * i], u[2 * i + 1]); } } gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STREAM_DRAW);
    gl.uniform4f(p.m0, M[0], M[1], M[2], M[3]); gl.uniform4f(p.m1, M[4], M[5], M[6], M[7]); gl.uniform2f(p.screen, this.view.w, this.view.h); gl.uniform1f(p.ga, byte(ga * 255) / 255);
    gl.uniform4fv(p.reg, [...m.regs.map((v, i) => c(4 + i, v) / 255), 0, 0, 0, 0]); gl.uniform4fv(p.K, m.k.map((v, i) => byte(c(16 + i, v)) / 255)); gl.uniform4fv(p.matCol, m.matCol.map((v, i) => byte(c(i, v)) / 255));
    const many = roomy(m), P = many ? 8 : 4, tm = []; for (let i = 0; i < (many ? 10 : 4); i++) { const b = m.srts[i]; if (!b) { tm.push(1, 0, 0, 0, 1, 0); continue; } const [tx, ty, r, sx, sy] = b.map((v, k) => A[`RLTS${i}.${k}`] ?? v), R = r * Math.PI / 180, a = Math.cos(R) * sx, bb = -Math.sin(R) * sy, cc = Math.sin(R) * sx, d = Math.cos(R) * sy; tm.push(a, bb, tx + .5 - .5 * (a + bb), cc, d, ty + .5 - .5 * (cc + d)); }
    const turn = i => { const b = m.isrts[i]; if (!b) return [1, 0, 0, 0, 1, 0]; const [tx, ty, r, sx, sy] = b.map((v, k) => A[`RLIM${i}.${k}`] ?? v), R = r * Math.PI / 180; return [Math.cos(R) * sx, -Math.sin(R) * sy, tx, Math.sin(R) * sx, Math.cos(R) * sy, ty]; }, sizes = [];
    gl.uniform3fv(p.tm, tm); if (m.inds.length) this.bends(m, [0, 1, 2].map(turn), p); gl.uniform1iv(p.tex, UNITS.slice(0, P));
    for (let i = 0; i < P; i++) { const mp = m.maps[i], t = mp && this.texOf(m, i, slot) || this.white; gl.activeTexture(gl.TEXTURE0 + i); sizes.push(t.w, t.h); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.bindSampler(i, this.sampler(mp ? mp.s : 0, mp ? mp.t : 0)); }
    if (p.ts) gl.uniform2fv(p.ts, sizes);
    this.blend(m.blend); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  blend(how) {
    const gl = this.gl, b = how || [1, 4, 5, 0], SF = [gl.ZERO, gl.ONE, gl.DST_COLOR, gl.ONE_MINUS_DST_COLOR, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA], DF = [gl.ZERO, gl.ONE, gl.SRC_COLOR, gl.ONE_MINUS_SRC_COLOR, ...SF.slice(4)];
    if (b[0] === 1) { gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(SF[b[1] & 7], DF[b[2] & 7], gl.ZERO, gl.ONE); } else if (b[0] === 3) { gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); } else { const op = b[0] === 2 ? b[3] & 15 : 3; gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(op ? op === 5 ? gl.ZERO : gl.ONE : gl.ZERO, op === 5 ? gl.ONE : gl.ZERO, gl.ZERO, gl.ONE); } // (of the bitwise sums only these can be drawn: all off, this layer's own bits, and what's behind)
  }
}
WC.Renderer = Renderer;
})();
