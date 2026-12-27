// The page: keeps what you've changed, plays the preview, and exports.
(() => {
const $ = id => document.getElementById(id), { sound: SND, tpl: TPL } = WC, FPS = 60 / 1.001;
let doc = null, ctx = null, gain = null, node = null, aspect = '4:3', wave = null, sizeTimer = 0;
const views = {}; // renderers
const fmt = s => { s = Math.max(0, s); return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; }, kb = n => n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const fail = e => { console.error(e); $('alert').title = $('alert').textContent = e.message || String(e); $('alert').hidden = false; }, clear = () => { $('alert').hidden = true; };
const save = (data, name, type) => { const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); };

// ---------- open ----------
const PARTS = ['banner', 'icon'], label = { banner: 'Banner', icon: 'Icon' };
async function open(file) {
  if (!mayLeave()) return; clear();
  try { const d = new Uint8Array(await file.arrayBuffer()); if (WC.isZip(d)) await openProject(d, file.name); else enter(read(isBnr(d) ? aroundBnr(d) : d, file.name)); } catch (e) { fail(e); }
}
// Told from the contents, not the name: not a WAD (those start with their header's length, 32), but with a banner's header near the start
const isBnr = d => !(d.length >= 64 && WC.view(d).getUint32(0) === 32) && WC.indexOf(d.subarray(0, 0x1000), 'IMET') >= 0;
// A .bnr becomes a real WAD, a blank one with this banner, so that a saved project holds it and Undo goes back to it.
function aroundBnr(d) { WC.parseApp(d, '.bnr'); const w = WC.parseWad(WC.blankWad()); w.contents[0].data = d; return WC.writeWad(w); }
const isBlank = d => !d.w.contents.some(c => c.index); // made here (blank, or around a .bnr), with no program yet
// patch: changes the WAD's files before anything looks at them
function read(d, name, patch) {
  const w = WC.parseWad(d), zero = w.contents.find(c => c.index === 0); if (!zero) throw new Error('This WAD has no channel banner.'); patch?.(w);
  const app = WC.parseApp(zero.data), fwd = WC.findForwarder(w), next = { file: name, bytes: d, w, app, fwd, names: [...app.names], id: w.id, mode: fwd?.own || isBlank({ w }) ? 'forwarder' : 'program', steps: (fwd?.own ? fwd.steps : [fwd?.path || '']).map(toStep), quiet: !!fwd?.quiet, end: fwd?.own ? fwd.end : 'menu', ios: null, own: null, scenes: {}, files: {}, base: {}, checks: {}, known: {} };
  for (const k of PARTS) { loadPart(next, k, app.parts[k].inner); next.known[k] = next.checks[k].errors; }
  let soundError = ''; if (app.parts.sound) try { next.sound = fromBytes(app.parts.sound.inner); } catch (e) { soundError = e.message; } next.soundError = soundError; next.origSound = next.sound; return next;
}
function enter(next) {
  WC.studio?.close();
  for (const k of PARTS) views[k] = views[k] || new WC.Renderer($(k));
  banner.pause(); icon.pause(); banner.at = icon.at = 0; doc = next; for (const k of PARTS) show(k);
  $('landing').hidden = true; $('editor').hidden = false; for (const b of ['open', 'export', 'saveproject', 'used', 'tabs', 'file']) $(b).hidden = false; document.body.classList.add('editing'); $('file').textContent = $('file').title = doc.file; closeSheet();
  fill(); program(); PARTS.forEach(partUi); soundUi(); sizes(); banner.build(); icon.build(); banner.draw(); icon.draw(); playIcon(); saved = stamp();
}
/* Unsaved changes: everything a project or a WAD would hold, compared with how it was when it was opened, saved or exported.
   Two groups: the look (names, music, banner and icon), which is all a .bnr holds, and the channel (ID and program).
   The browser words its own warning when the page is closed. */
let saved = null;
const stamp = () => { const s = doc.sound; return {
  look: [JSON.stringify(doc.names), ...(s ? [s.original ? s.bytes : s.pcm, s.end, s.loop, s.loopStart, s.delay] : []), ...PARTS.flatMap(k => [...doc.files[k]].sort((a, b) => a.path < b.path ? -1 : 1).flatMap(f => [f.path, f.data]))],
  channel: [doc.id, doc.mode, JSON.stringify(stepList()), doc.quiet, doc.end, doc.ios, doc.own?.dol || doc.own?.from] }; };
const differs = (now, was) => now.length !== was.length || now.some((x, i) => x !== was[i] && !(x instanceof Uint8Array && was[i] instanceof Uint8Array && WC.same(x, was[i])));
const unsaved = () => { if (!doc || !saved) return false; const now = stamp(); return differs(now.look, saved.look) || differs(now.channel, saved.channel); };
const mayLeave = () => !unsaved() || confirm('You have unsaved changes. Open another channel anyway?');
addEventListener('beforeunload', e => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
$('blank').onclick = () => { clear(); try { const d = read(WC.blankWad(), 'New channel'); d.sound.name = 'Silence'; enter(d); } catch (e) { fail(e); } };
// Everything inside the banner or icon is a list of files; pictures also remember how they were changed.
function loadPart(d, k, inner) { const list = WC.u8(inner).map(f => entry(f.path, f.data)), S = WC.makeScene(list, k); d.files[k] = list; d.base[k] = inner; d.scenes[k] = S; d.checks[k] = WC.checkScene(S); }
function entry(path, data) {
  const f = { path, name: path.replace(/^.*\//, ''), data, orig: data }; f.kind = /\.tpl$/i.test(path) ? 'picture' : /\.brlan$/i.test(path) ? 'animation' : /\.brlyt$/i.test(path) ? 'layout' : 'other';
  if (f.kind === 'picture') try { f.was = f.shown = TPL.decode(data); } catch (e) { f.error = e.message; } return f;
}
function show(k) { views[k].setScene(doc.scenes[k], Object.fromEntries(doc.files[k].filter(f => f.shown).map(f => [f.path, f.shown]))); }
// Try a changed file list; keep the old one if the new one can't be read.
function restructure(k, list) {
  try { const S = WC.makeScene(list, k); doc.files[k] = list; doc.scenes[k] = S; doc.checks[k] = WC.checkScene(S); clear(); } catch (e) { fail(new Error(`That file can’t be used: ${e.message}`)); return false; }
  show(k); fillLangs(); partUi(k); sizes(); const t = k === 'banner' ? banner : icon; t.build(); t.draw(); return true;
}
const partBytes = k => WC.u8Update(doc.base[k], doc.files[k]) || (doc.base[k] !== doc.app.parts[k].inner ? doc.base[k] : null);
const newProblems = () => PARTS.flatMap(k => doc.checks[k].errors.filter(e => !doc.known[k].includes(e)));

// ---------- name and ID ----------
function fill() {
  $('name').value = doc.names[1] || doc.names.find(Boolean) || ''; $('id').value = doc.id;
  $('names').replaceChildren(...WC.LANGS.flatMap((l, i) => l ? [el('label', { className: 'field' }, l, el('input', { value: doc.names[i], maxLength: 41, oninput: e => { doc.names[i] = e.target.value; if (i === 1) $('name').value = e.target.value; } }))] : [])); idNote();
  fillLangs();
}
// The languages of one part, or of both. The one that's chosen stays.
function fillLangs(part) {
  const was = $('lang').value, langs = [...new Set((part ? [part] : ['banner', 'icon']).map(k => doc.scenes[k].langs).filter(l => l.length > 1).flat())], now = langs.includes(+was) && was !== '' ? +was : langs.includes(1) ? 1 : langs[0]; $('langbox').hidden = !langs.length; $('lang').replaceChildren(...langs.map(i => el('option', { value: i, textContent: WC.LANGS[i] || 'Chinese', selected: i === now })));
}
$('name').oninput = e => { WC.LANGS.forEach((l, i) => { if (l || doc.names[i]) doc.names[i] = e.target.value; }); [...$('names').querySelectorAll('input')].forEach(x => { x.value = e.target.value; }); };
$('id').oninput = e => { doc.id = e.target.value = e.target.value.toUpperCase(); idNote(); };
function idNote() {
  const n = $('idnote'), id = doc.id, ok = /^[A-Z0-9]{4}$/.test(id) || id === doc.w.id; n.classList.toggle('bad', !ok || (/^HA/.test(id) && id !== doc.w.id));
  n.textContent = !ok ? 'Use exactly 4 letters or numbers.' : /^HA/.test(id) ? 'Nintendo’s built-in channels use IDs that start with HA. Installing over one of those could break it.' : isBlank(doc) && id === doc.w.id ? 'Picked at random. Keep it, or choose your own. If the Wii already has a channel with this ID, installing replaces it.' : id === doc.w.id ? `Same ID as the WAD you opened: installing replaces any ${id} channel already on the Wii.` : 'If the Wii already has a channel with this ID, installing replaces it.';
}

// ---------- program ----------
// 'keep' leaves the channel's own program exactly as it was, with any loader, extra files and IOS it has; a chosen .dol or WAD replaces all of that.
const source = () => doc.mode === 'forwarder' ? 'forwarder' : !doc.own ? 'keep' : doc.own.dol ? 'custom' : 'channel';
const progFiles = () => source() === 'forwarder' ? [] : doc.own?.dol ? [{ index: 1, data: doc.own.dol }] : (doc.own?.from || doc.w).contents.filter(c => c.index);
function program() {
  const { fwd, mode, own } = doc, size = kb(progFiles().reduce((n, c) => n + c.data.length, 0)); document.querySelector(`#mode [value=${mode}]`).checked = true;
  const none = isBlank(doc) && !own; $('programhint').textContent = isBlank(doc) ? 'A .dol, or another channel’s' : 'The one already inside, or another one'; $('doltext').textContent = none ? 'Choose program' : 'Replace program';
  $('dolinfo').textContent = none ? 'No program yet' : `${own?.name || 'Current program'} (${size})`; $('dolundo').hidden = !own; $('dolnote').classList.remove('bad');
  $('dolnote').textContent = none ? 'Choose a .dol, or a channel WAD to take the whole program from.' : own ? own.note : (fwd ? `A forwarder to ${fwd.path}.` : 'Not a forwarder: the app itself is inside.') + ' It stays exactly as it is.';
  $('pathbox').hidden = mode !== 'forwarder'; $('dolbox').hidden = mode !== 'program'; document.querySelector(`#end [value=${doc.end}]`).checked = true; $('loud').checked = !doc.quiet; ending(); steps(); $('ios').value = doc.ios || { keep: doc.w.ios, channel: doc.own?.from?.ios }[source()] || 58; note(); sizes();
}
function pathProblem() {
  if (doc.ios && !(doc.ios >= 3 && doc.ios <= 255)) return 'The IOS must be a number from 3 to 255.';
  if (doc.mode === 'program') return isBlank(doc) && !doc.own ? 'Choose a program for this channel to start.' : '';
  return WC.checkSteps(stepList());
}
function note() {
  const p = pathProblem(), n = $('pathnote'); n.classList.toggle('bad', !!p && doc.steps.some(x => x.path)); n.textContent = p || 'Tried from top to bottom. The first one that’s there starts.';
}
$('mode').onchange = e => { doc.mode = e.target.value; program(); };
// The forwarder's list: files to try in order. The ending is separate, so there always is one.
function toStep(x) { const m = /^(?:(sd|usb):)?(.*)$/i.exec(x); return { device: m[1]?.toLowerCase() || 'any', path: m[2] }; }
const stepList = () => doc.steps.map(x => (x.device === 'any' ? '' : x.device + ':') + x.path);
function steps() {
  const move = (i, d) => { const [x] = doc.steps.splice(i, 1); doc.steps.splice(i + d, 0, x); steps(); note(); };
  $('steps').replaceChildren(...doc.steps.map((x, i) => {
    const n = i + 1, tools = el('span', { className: 'tools' }, el('button', { textContent: '↑', disabled: !i, title: 'Try sooner', ariaLabel: `Move ${n} up`, onclick: () => move(i, -1) }), el('button', { textContent: '↓', disabled: i === doc.steps.length - 1, title: 'Try later', ariaLabel: `Move ${n} down`, onclick: () => move(i, 1) }), el('button', { textContent: '✕', disabled: doc.steps.length < 2, title: 'Remove', ariaLabel: `Remove ${n}`, onclick: () => { doc.steps.splice(i, 1); steps(); note(); } }));
    const dev = el('select', { ariaLabel: `Where to look for ${n}`, onchange: e => { x.device = e.target.value; note(); } }, ...[['any', 'SD, then USB'], ['sd', 'SD card'], ['usb', 'USB drive']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === x.device })));
    const path = el('input', { value: x.path, placeholder: '/apps/myapp/boot.dol', spellcheck: false, autocomplete: 'off', ariaLabel: `Path ${n}`, oninput: e => { const y = toStep(e.target.value.trim()); x.path = y.path; if (y.device && y.device !== 'any') dev.value = x.device = y.device; note(); }, onchange: e => { e.target.value = x.path; } });
    return el('li', {}, el('div', { className: 'steptop' }, dev, tools), path);
  }));
}
$('addstep').onclick = () => { const last = doc.steps[doc.steps.length - 1]; doc.steps.push({ device: 'any', path: last ? last.path.replace(/\.(dol|elf)$/i, m => m.toLowerCase() === '.dol' ? '.elf' : '.dol') : '' }); steps(); note(); $('steps').lastChild.querySelector('input').focus(); };
function ending() { $('endnote').textContent = { menu: '', hbc: 'Goes to the Wii Menu instead on a Wii that doesn’t have it.', back: 'Such as a USB loader. From the Wii Menu, that means back to the Wii Menu.', off: '' }[doc.end]; }
$('end').onchange = e => { doc.end = e.target.value; ending(); };
$('loud').onchange = e => { doc.quiet = !e.target.checked; };
$('ios').onchange = e => { doc.ios = parseInt(e.target.value, 10) || null; program(); };
function wholeProgram(from, name) { const fwd = WC.findForwarder(from), n = from.contents.length; return { name, from, note: (fwd ? `A forwarder to ${fwd.path}.` : 'Not a forwarder: the app itself is inside.') + ` Everything it needs comes along${n > 1 ? ` (${n} files)` : ''}.` }; }
function oneDol(d, name) {
  const c = WC.channelDol(d), inner = WC.findForwarder({ contents: [{ index: 1, data: d }] });
  return { name, dol: d, note: (c.hooked ? 'The small start hook a channel needs will be added when you export.' : 'Already set up to start as a channel.') + (inner ? ` It looks like a forwarder to ${inner.path}.` : ' It runs from inside the channel, so it isn’t told a folder on your SD card.') };
}
async function setDol(f) { // a file that can't be used changes nothing
  try {
    const d = await bytesOf(f); doc.own = /\.wad$/i.test(f.name) ? wholeProgram(WC.programFrom(WC.parseWad(d)), f.name) : oneDol(d, f.name); doc.ios = null; program();
  } catch (e) { program(); $('dolnote').classList.add('bad'); $('dolnote').textContent = `${f.name}: ${e.message}`; }
}
$('dolundo').onclick = () => { doc.own = doc.ios = null; program(); };

// ---------- what's inside the banner and icon ----------
const pickFile = (text, fn, o = {}) => { const i = el('input', { type: 'file', multiple: !!o.multiple, accept: o.accept || '', onchange: e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) fn(o.multiple ? f : f[0]); } }); i.setAttribute('aria-label', o.label || text); return el(o.tag || 'label', { className: `button ${o.cls || 'small'}`, title: o.title || '' }, i, o.face || text); };
const bare = n => n.replace(/\.[^.]*$/, ''), bytesOf = async f => new Uint8Array(await f.arrayBuffer());
const GLYPH = { picture: '<path d="M22 10v24M10 22h24"/>', other: '', animation: '<path d="M4 34C12 34 14 10 22 10s10 24 18 24M4 40h36"/>', layout: '<path d="M5 6h34v32H5zM5 16h34M18 16v22"/>' };
const glyph = k => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 44 44'); s.setAttribute('class', 'glyph'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = GLYPH[k]; return s; };
// What stands beside text that's shown in a stand-in font, with the way to add the real one
const fontNote = kinds => el('div', { className: 'fontnote' }, el('p', { className: 'note', textContent: `This text is drawn with ${kinds.length > 1 ? 'the Wii’s own two fonts' : `the Wii’s own ${WC.settings?.NAMES[kinds[0]] || 'font'}`}. Here you see a stand-in with letters about as wide. It’s right on the Wii.` }), el('button', { className: 'small', textContent: 'Add the Wii’s fonts', onclick: () => WC.settings.open() }));
function partUi(k) {
  const box = $('p-' + k), files = doc.files[k], c = doc.checks[k], moved = doc.base[k] !== doc.app.parts[k].inner || files.some(f => f.data !== f.orig) || files.length !== WC.u8(doc.base[k]).length, bad = c.errors.filter(e => !doc.known[k].includes(e)), lost = WC.font.missing(doc.scenes[k]);
  const shown = files.filter(f => f.kind === 'picture');
  const adder = (text, fn, accept, title) => el('li', { className: 'card' }, pickFile(text, fn, { accept, title, cls: 'card-b', face: glyph('picture') }), el('small', { textContent: text }));
  box.replaceChildren(
    el('div', { className: 'partinfo' }, el('h2', { textContent: `${label[k]} pictures` }), el('span', { id: k + 'size' })),
    el('div', { className: 'links' },
      pickFile('Replace several', fs => several(k, fs), { multiple: true, accept: 'image/*', title: 'Pictures are matched by file name' }),
      pickFile(`Use another channel’s ${k}`, async f => { try { const inner = WC.partFrom(await bytesOf(f), k), t = { files: {}, base: {}, scenes: {}, checks: {} }; loadPart(t, k, inner); for (const x of ['files', 'base', 'scenes', 'checks']) doc[x][k] = t[x][k]; restructure(k, doc.files[k]); } catch (e) { fail(e); } }, { title: `Take the whole ${k} from a WAD, .app, .bnr or ${k}.bin` }),
      ...(moved ? [el('button', { className: 'small', textContent: `Undo all ${k} changes`, onclick: () => { loadPart(doc, k, doc.app.parts[k].inner); restructure(k, doc.files[k]); } })] : [])),
    el('div', { className: 'checks stack' }, ...bad.map(e => el('p', { className: 'note bad', textContent: e })), ...(bad.length ? [el('div', {}, el('button', { className: 'small', textContent: 'Open the editor', onclick: () => WC.studio.open(k, 'animation') }))] : []), ...(lost.length ? [fontNote(lost)] : []), ...c.notes.map(e => el('p', { className: 'note', textContent: e }))),
    el('ul', { className: 'blocks' }, ...shown.map(f => card(k, f)),
      adder('Add picture', f => addPicture(k, f), 'image/*', 'For layouts that need one more picture')),
    motionCards(k));
  if (!bad.length && !c.notes.length && !lost.length) box.querySelector('.checks').remove();
  pad(k); if (sheet?.motion && sheet.part === k) return openMotion(k, sheet.motion, sheet.what); const again = sheet && sheet.part === k && files.find(f => f.path === sheet.path); if (again) openSheet(again); else if (sheet?.part === k) closeSheet();
}
/* The layout and the animation: what they are, a way into the editor, and their files.
   The Wii Menu wants banner_Start.brlan with banner_Loop.brlan, or one banner.brlan, so files always get those names here. */
const animDir = k => (doc.files[k].find(f => f.kind === 'animation')?.path || '/arc/anim/x').replace(/[^/]*$/, ''), named = (path, data) => ({ ...entry(path, data), orig: null });
function withIntro(k, intro, loop) { const S = doc.scenes[k], dir = animDir(k), rest = doc.files[k].filter(f => f !== S.startFile && f !== S.loopFile); return [...rest, ...(intro ? [named(dir + 'banner_Loop.brlan', loop), named(dir + 'banner_Start.brlan', intro)] : [named(dir + 'banner.brlan', loop)])]; }
async function wiiFile(file, kind) { const d = await bytesOf(file); if (WC.cstr(d, 0, 4) !== (kind === 'layout' ? 'RLYT' : 'RLAN')) { fail(new Error(`${file.name} isn’t a ${kind === 'layout' ? 'layout (.brlyt)' : 'animation (.brlan)'} file.`)); return null; } return d; }
const secs = f => `${+sec(f).toFixed(1)} s`, fileRole = (S, f) => f === S.startFile ? 'intro' : f === S.loopFile ? S.startFile ? 'loop' : 'animation' : f.name;
// Everything about one of the two: its files, whether it changed, and how to undo that
function motionOf(k, name) {
  const S = doc.scenes[k], files = doc.files[k], lay = S.layoutFile; if (name === 'Layout') return { S, files: [lay], note: `${S.layout.panes.length} layers`, moved: lay.data !== lay.orig, undo: () => restructure(k, files.map(f => f === lay ? { ...f, data: f.orig } : f)) };
  const anims = files.filter(f => f.kind === 'animation').sort((a, b) => (b === S.startFile) - (a === S.startFile)), was = WC.u8(doc.base[k]).filter(f => /\.brlan$/i.test(f.path));
  return { S, files: anims, note: !S.moves ? 'Doesn’t move' : S.startLen ? `${secs(S.startLen)} intro, then ${secs(S.loopLen)} loop` : S.loops ? `${secs(S.loopLen)} loop` : `Plays once, ${secs(S.loopLen)}`, moved: anims.length !== was.length || anims.some(f => { const o = was.find(x => x.path === f.path); return !o || !WC.same(o.data, f.data); }), undo: () => restructure(k, [...files.filter(f => f.kind !== 'animation'), ...was.map(f => entry(f.path, f.data))]) };
}
const KINDS = { Layout: 'layout', Animation: 'animation' };
const swapFile = (k, name, f) => async n => { const d = await wiiFile(n, KINDS[name]); if (d) restructure(k, doc.files[k].map(x => x === f ? { ...x, data: d } : x)); }, fileEnd = name => name === 'Layout' ? '.brlyt' : '.brlan';
function motionCards(k) {
  return el('div', { className: 'motions' }, ...Object.keys(KINDS).map(name => {
    const m = motionOf(k, name), low = name.toLowerCase(), one = m.files.length === 1, alone = one && !(name === 'Animation' && k === 'banner'), b = (text, onclick) => { const x = el('button', { className: 'small', textContent: text, onclick }); x.setAttribute('aria-label', `${text} ${low}`); return x; };
    // a panel only when there's a choice to make
    const box = el('div', { className: 'motion' + (m.moved ? ' changed' : '') }, glyph(low), el('div', {}, el('h3', { textContent: name }), el('p', { className: 'note', textContent: m.note })), ...(m.moved ? [el('button', { className: 'undo', textContent: 'Undo', title: `Undo all ${low} changes`, onclick: m.undo })] : []),
      el('div', { className: 'three' }, b('Download', () => one ? save(m.files[0].data, m.files[0].name) : openMotion(k, name, 'Download')), alone ? pickFile('Replace', swapFile(k, name, m.files[0]), { accept: fileEnd(name), label: `Replace ${low}` }) : b('Replace', () => openMotion(k, name, 'Replace')), b('Edit', () => WC.studio.open(k, low)))); box.dataset.name = name; return box;
  }));
}
// The same panel as a picture's, for choosing which file to download or replace
function openMotion(k, name, what) {
  const card = $('p-' + k).querySelector(`.motion[data-name=${name}]`), { S, files, note } = motionOf(k, name), was = sheet; if (sheet?.card) sheet.card.classList.remove('open'); sheet = { part: k, motion: name, what, card }; card.classList.add('open');
  const face = (text, f) => { const s = el('span', {}, text); if (f) s.append(el('small', { textContent: f.name })); return s; }, act = (text, onclick, f) => el('button', { className: 'act', onclick }, face(text, f)), acts = [];
  if (what === 'Download') acts.push(...files.map(f => act(`Download ${fileRole(S, f)}`, () => save(f.data, f.name), f)));
  else {
    acts.push(...files.map(f => pickFile('', swapFile(k, name, f), { cls: 'act', accept: fileEnd(name), label: `Replace ${f.name}`, face: face(`Replace ${fileRole(S, f)}`) })));
    if (k === 'banner' && !S.startFile && S.loopFile && !S.others.length) acts.push(pickFile('', async n => { const d = await wiiFile(n, 'animation'); if (d) restructure(k, withIntro(k, d, S.loopFile.data)); }, { cls: 'act', accept: '.brlan', label: 'Add intro', title: 'A .brlan file that plays once, before the loop', face: face('Add intro') }));
    if (S.startFile && !S.others.length) acts.push(act('Remove intro', () => restructure(k, withIntro(k, null, WC.edit.withoutIntro(S))))); for (const f of files) if (f !== S.startFile && f !== S.loopFile && !WC.isNumbered(f.path)) acts.push(act('Delete', () => restructure(k, doc.files[k].filter(x => x !== f)), f));
  }
  fillSheet(el('div', { className: 'thumb' }, glyph(KINDS[name])), [note, kb(files.reduce((n, f) => n + f.data.length, 0))], `${what} ${name.toLowerCase()}`, [], acts, was?.motion !== name || was.part !== k); $('sheet').querySelector('.acts').classList.add('wide');
}
// Finish the last row with empty blocks, three rows at least, like the Wii's save list.
function pad(k) {
  const g = $('p-' + k).querySelector('.blocks'); if (!g || !g.offsetWidth) return; g.querySelectorAll('.empty').forEach(x => x.remove());
  const cols = getComputedStyle(g).gridTemplateColumns.split(' ').length, n = g.children.length; for (let i = Math.max(3 * cols, Math.ceil(n / cols) * cols) - n; i > 0; i--) { const li = el('li', { className: 'empty' }); li.setAttribute('aria-hidden', 'true'); g.append(li); }
}
function card(k, f) { const c = el('li', { className: 'card' }); f.card = c; f.part = k; if (f.kind === 'picture') accept(c, 'image/', x => replace(f, x)); refresh(f); return c; }
function thumb(f) { if (!f.shown) return el('div', { className: 'thumb' }, glyph(f.kind)); const cv = el('canvas', { width: f.shown.w, height: f.shown.h }); cv.getContext('2d').putImageData(new ImageData(f.shown.data, f.shown.w, f.shown.h), 0, 0); return el('div', { className: 'thumb' }, cv); }
const title = f => f.kind === 'picture' ? bare(f.name) : f.name;
function refresh(f) {
  const c = f.card, b = el('button', { className: 'card-b', onclick: () => openSheet(f) }, f.shown ? thumb(f) : glyph(f.kind)); b.setAttribute('aria-label', `${title(f)}: details`);
  c.classList.toggle('changed', f.data !== f.orig); c.replaceChildren(b, el('small', { textContent: title(f) + (f.hidden ? ', hidden' : '') })); if (sheet === f) openSheet(f);
}
// A block's panel: what it is on top, what you can do with it below.
let sheet = null;
function closeSheet() { const f = sheet; sheet = null; $('sheet').hidden = true; if (f?.card) { f.card.classList.remove('open'); (f.what ? f.card.querySelector(`[aria-label^=${f.what}]`) : f.card.querySelector('button'))?.focus({ preventScroll: true }); } }
function openSheet(f) {
  const k = f.part, base = title(f), fresh = sheet !== f, act = (text, onclick, title = '') => el('button', { className: 'act', textContent: text, onclick, title }); if (sheet?.card) sheet.card.classList.remove('open'); sheet = f; f.card.classList.add('open');
  const drop = act('Delete', () => restructure(k, doc.files[k].filter(x => x !== f))), opts = [], acts = [], box = [];
  if (f.kind === 'picture' && f.shown) {
    const cv = () => $('sheet').querySelector('canvas'); box.push(`${f.shown.w} × ${f.shown.h}`, f.hidden ? 'Hidden' : TPL.FORMATS[f.shown.f]);
    if (f.img && !f.hidden) {
      const s = el('select', { onchange: e => { f.format = +e.target.value; apply(f); } }, ...TPL.writable.map(x => el('option', { value: x, textContent: { 6: 'Best quality (RGBA8)', 5: 'Half size, few see-through levels (RGB5A3)', 4: 'Half size, solid (RGB565)', 14: 'Smallest, blocky (CMPR)', 3: 'Grey, see-through (IA8)', 2: 'Grey, small (IA4)', 1: 'Brightness is opacity (I8)', 0: 'Brightness is opacity, small (I4)' }[x], selected: x === f.format }))); opts.push(el('label', { className: 'field' }, 'Format', s));
      if (f.was && (f.img.width !== f.was.w || f.img.height !== f.was.h)) opts.push(el('label', { className: 'field' }, 'Size', el('select', { onchange: e => { f.fit = e.target.value; apply(f); } }, ...[['contain', 'Fit inside the original size'], ['cover', 'Fill the original size'], ['stretch', 'Stretch to the original size'], ...(f.img.width <= 1024 && f.img.height <= 1024 ? [['own', `Keep mine, ${f.img.width} × ${f.img.height}`]] : [])].map(([v, x]) => el('option', { value: v, textContent: x, selected: v === f.fit })))));
    }
    acts.push(pickFile('Replace', x => replace(f, x), { accept: 'image/*', label: `Replace ${f.name}`, cls: 'act' }), act('Save PNG', () => cv().toBlob(b => save(b, base + '.png', 'image/png'))));
    if (!f.hidden) acts.push(act('Hide', () => { f.hidden = true; f.data = TPL.encode({ w: f.shown.w, h: f.shown.h, data: new Uint8ClampedArray(f.shown.w * f.shown.h * 4) }, 5, f.data); f.shown = TPL.decode(f.data); push(f); }, 'Make this picture fully see-through'));
    if (doc.scenes[k].spare?.has(f.path)) acts.unshift(act('Add to layout', () => { closeSheet(); WC.studio.open(k, 'layout', f); }, 'Put this picture on the screen'));
    if (doc.scenes[k].spare?.has(f.path) || !f.orig) acts.push(drop); if (f.orig && f.data !== f.orig) acts.push(act('Undo', () => { f.img = null; f.hidden = false; f.data = f.orig; f.shown = f.was; push(f); }));
  } else if (f.kind === 'picture') opts.push(el('p', { className: 'note', textContent: f.error }));
  box.push(kb(f.data.length)); fillSheet(thumb(f), box, base, opts, acts, fresh);
}
function fillSheet(top, facts, name, opts, acts, fresh) {
  const back = el('button', { className: 'pill', textContent: 'Back', onclick: closeSheet });
  $('sheet').replaceChildren(el('div', { className: 'sheetbox' }, el('div', { className: 'sheettop' }, top, el('div', { className: 'boxes' }, ...facts.map(t => el('span', { textContent: t }))), el('h3', { id: 'sheetname', textContent: name })), el('div', { className: 'sheetmid' }, ...opts, el('div', { className: 'acts' }, ...acts)), el('div', { className: 'sheetfoot' }, back))); $('sheet').hidden = false; if (fresh) back.focus({ preventScroll: true });
}
$('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); }; addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) closeSheet(); });
async function replace(f, file) { if (f.error) return; try { f.img = await createImageBitmap(file); f.hidden = false; f.fit = f.was ? 'contain' : 'own'; f.format = f.format ?? (f.was && TPL.writable.includes(f.was.f) ? f.was.f : f.was ? 5 : 6); clear(); apply(f); } catch (e) { fail(new Error(`${file.name} isn’t a picture this browser can read.`)); } }
function draw2(img, w, h, fit) {
  const g = el('canvas', { width: w, height: h }).getContext('2d', { willReadFrequently: true }), k = fit === 'cover' ? Math.max(w / img.width, h / img.height) : Math.min(w / img.width, h / img.height), whole = fit === 'stretch' || fit === 'own', W = whole ? w : img.width * k, H = whole ? h : img.height * k;
  g.imageSmoothingQuality = 'high'; g.drawImage(img, (w - W) / 2, (h - H) / 2, W, H); return { w, h, data: g.getImageData(0, 0, w, h).data };
}
function apply(f) { const own = f.fit === 'own' || !f.was, k = own ? Math.min(1, 1024 / Math.max(f.img.width, f.img.height)) : 1, w = own ? Math.max(1, Math.round(f.img.width * k)) : f.was.w, h = own ? Math.max(1, Math.round(f.img.height * k)) : f.was.h; f.data = TPL.encode(draw2(f.img, w, h, own ? 'own' : f.fit), f.format, f.orig || undefined); f.shown = TPL.decode(f.data); push(f); }
function push(f) { views[f.part].setTexture(f.name, f.shown); WC.studio?.picture(f); refresh(f); sizes(); (f.part === 'banner' ? banner : icon).draw(); }
async function several(k, list) {
  const lost = []; for (const x of list) { const f = doc.files[k].find(f => f.kind === 'picture' && bare(f.name).toLowerCase() === bare(x.name).toLowerCase()); if (f) await replace(f, x); else lost.push(x.name); }
  if (lost.length) fail(new Error(`No ${k} picture has the same name as ${lost.join(', ')}. The rest were replaced.`));
}
async function addPicture(k, file) { const f = await newPicture(k, file); if (f) restructure(k, [...doc.files[k], f]); }
async function newPicture(k, file) {
  const list = doc.files[k], dir = (list.find(f => f.kind === 'picture')?.path || '/arc/timg/x').replace(/[^/]*$/, ''), path = `${dir}${bare(file.name)}.tpl`; if (list.some(f => f.path.toLowerCase() === path.toLowerCase())) { fail(new Error(`There’s already a picture called ${bare(file.name)}. Use its Replace button.`)); return null; }
  try { const img = await createImageBitmap(file), z = Math.min(1, 1024 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * z)), h = Math.max(1, Math.round(img.height * z)), f = { ...entry(path, TPL.encode(draw2(img, w, h, 'own'), 6)), orig: null, was: null, img, format: 6, fit: 'own' }; clear(); return f; } catch (e) { fail(new Error(`${file.name} isn’t a picture this browser can read.`)); return null; }
}
function sizes() {
  clearTimeout(sizeTimer); sizeTimer = setTimeout(() => { for (const k of PARTS) { const b = partBytes(k), n = b ? WC.lz77(b).length + 32 : doc.app.parts[k].raw.length, over = k === 'icon' && n > WC.ICON_LIMIT, e = $(k + 'size'); e.className = over ? 'bad' : ''; e.textContent = k === 'icon' ? `${kb(n)} of ${kb(WC.ICON_LIMIT)}${over ? '. Too big: it can hang the Wii Menu, so pick a smaller format' : ''}` : kb(n); } used(); }, 60);
}
// The Wii counts in blocks of 128 KB, with every file rounded up to 16 KB. (The Wii itself says 17 for the Project M channel, and so does this.)
function used() {
  const raw = k => doc.app.parts[k]?.raw.length || 0, now = { banner: partBytes('banner'), icon: partBytes('icon') }, zero = doc.w.contents.find(c => c.index === 0).data.length, snd = doc.sound, est = snd && (snd.original && !edited() ? snd.bytes.length : Math.ceil((snd.end + snd.delay * snd.rate) / 14) * 8 * Math.min(2, snd.pcm.length));
  let n = zero; for (const k of PARTS) if (now[k]) n += WC.lz77(now[k]).length + 32 - raw(k); if (snd) n += est + 32 - raw('sound');
  const rest = source() === 'forwarder' ? [atob(WC.FORWARDER_DOL).length] : progFiles().map(c => c.data.length), blocks = Math.ceil([n, ...rest].reduce((t, x) => t + Math.ceil(x / 16384), 0) / 8); $('used').textContent = `Blocks: ${blocks}`;
}

// ---------- music ----------
function fromBytes(d) { const o = SND.decode(d); return { original: true, bytes: d, first: o, name: 'Original', pcm: o.pcm, rate: o.rate, total: o.n, end: o.n, loop: o.loop, loopStart: o.loopStart, delay: 0 }; }
function soundUi() {
  const s = doc.sound; $('soundopts').hidden = !s; $('soundsave').hidden = !s; $('soundundo').hidden = !s || s.bytes === doc.app.parts.sound.inner; $('soundmute').hidden = !doc.app.parts.sound; $('sounddrop').hidden = !doc.app.parts.sound; peaks();
  if (!s) { $('soundinfo').textContent = doc.soundError || 'This channel has no music.'; return; }
  $('loop').checked = s.loop; $('loopstart').value = (s.loopStart / s.rate).toFixed(3); $('soundend').value = (s.end / s.rate).toFixed(3); $('loopstart').disabled = !s.loop; $('delay').value = Math.round(s.delay * 1000); info();
}
function info() {
  const s = doc.sound, len = s.end / s.rate, bytes = s.original && !edited() ? s.bytes.length : Math.ceil(s.end / 14) * 8 * Math.min(2, s.pcm.length); $('soundinfo').textContent = `${s.name}: ${len.toFixed(1)} s, ${s.pcm.length > 1 ? 'stereo' : 'mono'}, about ${kb(bytes)}${bytes > 1e6 ? '. That’s larger than anything tested here; consider ending it sooner' : len > 45 ? '. CustomizeMii advises keeping music under 45 seconds' : ''}`;
  $('delaynote').textContent = s.original ? `The original music is usually already timed for a real Wii, so nothing is added. If this one was timed in Dolphin, add ${SND.HARDWARE_DELAY * 1000} ms.` : `A real Wii starts the music ${SND.HARDWARE_DELAY * 1000} ms sooner than Dolphin does, so that much silence goes first. It was measured on one Wii’s own menu.`;
}
const edited = () => { const s = doc.sound, o = s.first; return s.end !== o.n || s.loop !== o.loop || (s.loop && s.loopStart !== o.loopStart); };
function changeSound() { sizes(); const s = doc.sound; s.end = Math.max(Math.round(s.rate * .1), Math.min(s.total, s.end)); s.loopStart = Math.max(0, Math.min(s.end - Math.round(s.rate * .05), s.loopStart)); info(); wave = null; banner.build(); banner.seek(banner.now()); }
const num = (id, fn) => { $(id).onchange = e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) fn(v); changeSound(); soundUi(); }; };
$('loop').onchange = e => { doc.sound.loop = e.target.checked; changeSound(); soundUi(); }; num('loopstart', v => { doc.sound.loopStart = Math.round(v * doc.sound.rate); }); num('soundend', v => { doc.sound.end = Math.round(v * doc.sound.rate); }); num('delay', v => { doc.sound.delay = Math.max(0, Math.min(10, v / 1000)); });
async function setSound(f) {
  const raw = new Uint8Array(await f.arrayBuffer()), tag = WC.cstr(raw, 0, 4); // music from another channel stays exactly as it is
  if (/\.(wad|app|bnr|bin|bns)$/i.test(f.name) || ['IMD5', 'BNS '].includes(tag)) { try { const s = fromBytes(WC.partFrom(raw, 'sound')); s.name = f.name; clear(); doc.sound = s; changeSound(); soundUi(); } catch (e) { fail(e); } return; }
  try { const marks = SND.wavLoop(raw); const b = await new OfflineAudioContext(2, 1, 32000).decodeAudioData(raw.buffer), pcm = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i)); clear(); doc.sound = { original: false, name: f.name, pcm, rate: b.sampleRate, total: b.length, end: b.length, loop: false, loopStart: 0, delay: SND.HARDWARE_DELAY }; if (marks) { const q = 32000 / marks[2]; Object.assign(doc.sound, { loop: true, loopStart: Math.round(marks[0] * q), end: Math.round(marks[1] * q) }); } changeSound(); soundUi(); }
  catch (e) { fail(new Error(`${f.name} isn’t audio this browser can read.`)); }
}
$('soundmute').onclick = () => { doc.sound = { original: false, name: 'Silence', pcm: [new Float32Array(16000)], rate: 32000, total: 16000, end: 16000, loop: false, loopStart: 0, delay: 0 }; changeSound(); soundUi(); };
$('soundundo').onclick = () => { doc.sound = doc.origSound && fromBytes(doc.app.parts.sound.inner); changeSound(); soundUi(); };
function wavBytes(n = doc.sound.end) { const s = doc.sound, c = s.pcm.length, b = new Uint8Array(44 + n * c * 2), v = WC.view(b); b.set(WC.ascii('RIFF')); v.setUint32(4, b.length - 8, true); b.set(WC.ascii('WAVEfmt '), 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, s.rate, true); v.setUint32(28, s.rate * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); b.set(WC.ascii('data'), 36); v.setUint32(40, n * c * 2, true); for (let i = 0, p = 44; i < n; i++) for (let k = 0; k < c; k++, p += 2) v.setInt16(p, Math.max(-32768, Math.min(32767, Math.round(s.pcm[k][i] * 32768))), true); return b; }
$('soundsave').onclick = () => save(wavBytes(), `${doc.id} music.wav`, 'audio/wav');
function soundBytes() { const s = doc.sound; if (!s) return null; if (s.original && !edited()) return s.delay ? SND.delay(s.bytes, s.delay) : s.bytes === doc.app.parts.sound.inner ? null : s.bytes; return SND.delay(SND.encodeBns(s.pcm.map(c => c.subarray(0, s.end)), s.rate, s.loop ? s.loopStart : null), s.delay); }

// ---------- playing ----------
const C = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), sec = f => f / FPS;
const lead = () => SND.TIMING[$('timing').value] + (doc.sound ? doc.sound.delay : 0); // seconds from the animation's first frame to the music's first note
const say = (loops, intro, body) => loops ? intro > .001 ? `Plays ${intro.toFixed(2)} s, then repeats the next ${body.toFixed(2)} s` : `Repeats every ${body.toFixed(2)} s` : `Plays once, ${(intro + body).toFixed(2)} s`;
const animLane = (S, name, color) => ({ name, color, from: 0, loop: S.loops ? sec(S.startLen) : null, end: sec(S.startLen + S.loopLen), note: S.moves ? say(S.loops, sec(S.startLen), sec(S.loopLen)) : 'Doesn’t move' });

// One thing that plays: its own clock, buttons and scrubber. The banner's also carries the music; the icon has nothing to do with either.
class Player {
  constructor(id, name, lanes, render) { Object.assign(this, { id, name, lanes, render, at: 0, playing: false, win: 0, L: [], range: [0, 1] }); $(id + 'play').onclick = () => { if (this.playing) { this.pause(); this.draw(); } else this.play(); }; $(id + 'restart').onclick = () => this.seek(0); this.icons(); }
  clock() { return performance.now() / 1000; }
  start() { return this.clock(); } stop() {}
  now() { return this.playing ? Math.max(0, this.clock() - this.t0) : this.at; }
  play() { this.t0 = this.start() - this.at; this.playing = true; this.icons(); const tick = () => { if (this.playing) { this.draw(); requestAnimationFrame(tick); } }; requestAnimationFrame(tick); }
  pause() { if (this.playing) this.at = this.now(); this.playing = false; this.stop(); this.icons(); }
  seek(t) { const p = this.playing; if (p) this.pause(); this.at = Math.max(0, t); if (p) this.play(); else this.draw(); }
  icons() { const b = $(this.id + 'play'); b.setAttribute('aria-label', `${this.playing ? 'Pause' : 'Play'} ${this.name}`); b.innerHTML = this.playing ? '<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z"/></svg>' : '<svg viewBox="0 0 16 16"><path d="M4 2l10 6-10 6z"/></svg>'; }
  length() { return Math.max(1, ...this.L.map(l => l.end)); }
  build() {
    this.L = this.lanes(); const D = this.length();
    $(this.id + 'lanes').replaceChildren(...this.L.map(l => {
      const c = l.canvas = el('canvas', { tabIndex: 0 }); c.setAttribute('role', 'slider'); c.setAttribute('aria-label', `${l.name} position`); c.setAttribute('aria-valuemin', 0); c.setAttribute('aria-valuemax', l.end.toFixed(2));
      const go = e => { const r = c.getBoundingClientRect(); return this.range[0] + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (this.range[1] - this.range[0]); }; let was = false;
      c.onpointerdown = e => { c.setPointerCapture(e.pointerId); was = this.playing; this.pause(); this.held = l; this.seek(go(e)); }; c.onpointermove = e => { if (this.held === l) this.seek(go(e)); }; c.onpointerup = c.onpointercancel = () => { if (this.held === l) { this.held = null; if (was) this.play(); } };
      c.onkeydown = e => { const d = { ArrowLeft: -1 / FPS, ArrowRight: 1 / FPS, PageDown: 1, PageUp: -1 }[e.key]; if (d) { e.preventDefault(); this.seek(this.now() + d * (e.shiftKey ? 10 : 1)); } else if (e.key === 'Home') this.seek(0); };
      return el('div', { className: 'lane', title: l.note }, el('div', { className: 'lanehead' }, el('b', { textContent: l.name }), el('span', { textContent: l.note }), ...(l.loop !== null ? [el('button', { textContent: l.wave ? 'Hear the loop' : 'See the loop', title: 'Jump to 2 seconds before it repeats', onclick: () => { this.seek(Math.max(0, l.end - 2)); if (!this.playing) this.play(); } })] : [])), c);
    }));
    const opts = [5, 15, 60].filter(z => z < D * .8); if (!opts.includes(this.win)) this.win = 0;
    $(this.id + 'zoom').replaceChildren(...(opts.length ? [...opts, 0] : []).map(z => { const x = el('button', { textContent: z ? `${z} s` : 'All', onclick: () => { this.win = z; this.build(); this.draw(); } }); x.setAttribute('aria-pressed', z === this.win); return x; }));
  }
  draw() { if (!doc) return; const t = Math.max(0, this.now() - (this.playing ? this.latency || 0 : 0)); if (this.takeover) return this.takeover(t); this.render(t); // (the editor shows it instead while it's open)
    $(this.id + 'time').textContent = fmt(t); this.drawLanes(t); }
  drawLanes(t) {
    const D = this.length(), win = this.win, head = l => l.loop !== null && t >= l.end ? l.loop + (t - l.loop) % (l.end - l.loop) : t; // each lane jumps back at its own loop
    if (!this.held) this.range = win ? [Math.floor(Math.min(head(this.L[0]), D - .001) / win) * win, 0] : [0, D]; if (win) this.range[1] = this.range[0] + win; const [r0, r1] = this.range;
    for (const l of this.L) {
      const c = l.canvas, dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      const g = c.getContext('2d'), X = s => (s - r0) / (r1 - r0) * w, col = C(l.color), bar = (a, b, al) => { g.globalAlpha = al; g.fillRect(X(a), 0, X(b) - X(a), h); g.globalAlpha = 1; }; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = col;
      bar(l.from, l.loop ?? l.end, .16); if (l.loop !== null) bar(l.loop, l.end, .34);
      if (l.silent) { const a = X(l.from - l.silent), b = X(l.from); g.save(); g.beginPath(); g.rect(a, 0, b - a, h); g.clip(); g.strokeStyle = col; g.globalAlpha = .6; g.beginPath(); for (let x = a - h; x < b; x += 6) { g.moveTo(x, h); g.lineTo(x + h, 0); } g.stroke(); g.restore(); }
      if (l.wave) { const W = getWave(), a = X(l.from), b = X(l.end); for (let x = Math.max(0, a); x < Math.min(w, b); x++) { const v = W[Math.min(W.length - 1, (x - a) / (b - a) * W.length | 0)] * h * .9; g.fillRect(x, h / 2 - v / 2, 1, Math.max(1, v)); } }
      g.font = '11px "M PLUS 1p",system-ui'; g.fillStyle = C('--muted'); const step = [.5, 1, 2, 5, 10, 20, 30, 60, 120].find(s => s / (r1 - r0) * w > 60) || 300; if (!l.wave) for (let s = Math.ceil(r0 / step) * step; s < r1; s += step) { g.fillRect(X(s), h - 5, 1, 5); g.fillText(s < 60 ? `${+s.toFixed(1)} s` : fmt(s).slice(0, -3), X(s) + 3, h - 4); }
      if (l.loop !== null) { g.fillStyle = col; for (const [s, d] of [[l.loop, 1], [l.end, -1]]) { const x = X(s) + d; if (x < -2 || x > w + 2) continue; g.fillRect(x - 1, 0, 2, h); g.beginPath(); g.moveTo(x, 2); g.lineTo(x + 8 * d, 8); g.lineTo(x, 14); g.fill(); } const x = X(l.loop); if (x >= -1 && x < w) { const s = l.loop - l.from < .01 ? 'loops back to the start' : `loops back here, ${fmt(l.loop)}`; g.font = '500 11px "M PLUS 1p",system-ui'; const m = g.measureText(s).width, q = x + m + 16 > w ? x - m - 6 : x + 13; if (l.wave) { g.fillStyle = C('--panel'); g.globalAlpha = .85; g.fillRect(q - 3, 1, m + 6, 14); g.globalAlpha = 1; g.fillStyle = col; } g.fillText(s, q, 12); } }
      const p = head(l); if (l.loop !== null || p <= D) { g.fillStyle = C('--ink'); g.fillRect(X(p) - 1, 0, 2, h); g.beginPath(); g.arc(X(p), h - 4, 4, 0, 7); g.fill(); } c.setAttribute('aria-valuenow', p.toFixed(2)); c.setAttribute('aria-valuetext', `${p.toFixed(2)} seconds`);
    }
  }
}
let waveTop = 1;
function getWave() { if (wave) return wave; const s = doc.sound, N = 4000, o = new Float32Array(N); let top = .05; for (let i = 0; i < s.end; i++) { const k = i * N / s.end | 0, v = Math.abs(s.pcm[0][i]); if (v > o[k]) o[k] = v; if (v > top) top = v; } waveTop = top; return wave = o.map(v => v / top); }
/* The banner's music for the editor's timeline, or null. from: when it starts, counted from the animation's first frame. loopAt: where in the music it goes back to, or null. len: how much of it there is.
   loud(a, b): the loudest it gets between two moments of the music, 0 to 1. Close up that comes from the samples themselves. */
function music() {
  const s = doc?.sound; if (!s || !s.end) return null; const W = getWave(), len = s.end / s.rate, N = W.length;
  return { from: lead(), loopAt: s.loop ? s.loopStart / s.rate : null, len, silent: !s.pcm.some(c => c.some(v => v)), loud: (a, b) => { let i = Math.max(0, Math.floor(a * s.rate)), v = 0; const j = Math.min(s.end, Math.max(i + 1, Math.ceil(b * s.rate))); if (j - i > s.end / N) { for (let q = Math.floor(i / s.end * N), z = Math.min(N, Math.ceil(j / s.end * N)); q < z; q++) v = Math.max(v, W[q]); return v; } for (const p = s.pcm[0]; i < j; i++) v = Math.max(v, Math.abs(p[i])); return v / waveTop; } };
}
const view = (w, h) => ({ w, h, wide: aspect === '16:9', lang: $('lang').value === '' ? 1 : +$('lang').value });
const banner = new Player('b', 'banner and music', () => {
  const s = doc.sound, L = [animLane(doc.scenes.banner, 'Animation', '--anim')];
  if (s) { const o = lead(), a = s.loopStart / s.rate, e = s.end / s.rate; L.push({ name: 'Music', color: '--music', from: o, loop: s.loop ? o + a : null, end: o + e, wave: true, silent: s.delay, note: say(s.loop, s.loop ? a : 0, s.loop ? e - a : e) }); } return L;
}, t => views.banner.draw(t * FPS, view(608, 456)));
banner.clock = () => ctx.currentTime;
banner.start = function () {
  if (!ctx) { ctx = new AudioContext(); gain = ctx.createGain(); gain.connect(ctx.destination); } ctx.resume(); gain.gain.value = $('volume').value; this.latency = ctx.outputLatency || 0; const s = doc.sound, begin = ctx.currentTime + .03;
  if (s) {
    const b = ctx.createBuffer(s.pcm.length, s.end, s.rate); s.pcm.forEach((c, i) => b.copyToChannel(c.subarray(0, s.end), i)); let x = this.at - lead(); const ls = s.loopStart / s.rate, le = s.end / s.rate; if (s.loop && x >= le) x = ls + (x - ls) % (le - ls);
    if (x < le) { node = ctx.createBufferSource(); node.buffer = b; node.loop = s.loop; node.loopStart = ls; node.loopEnd = le; node.connect(gain); node.start(begin + Math.max(0, -x), Math.max(0, x)); }
  } return begin;
};
banner.stop = () => { if (node) { node.stop(); node.disconnect(); node = null; } };
const TILE = { '4:3': [122.55, 92.62], '16:9': [126.82, 92.47] }; // layout units across the tile picture, filled in from tests/overlay.py
const icon = new Player('i', 'icon', () => [animLane(doc.scenes.icon, 'Animation', '--icon')], t => views.icon.draw(t * FPS, view(...TILE[aspect])));
// The icon makes no sound, so it plays whenever it's on screen, until someone pauses it.
let iconStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
const playIcon = () => { if (doc && !iconStill && !icon.playing && !$('iconpanel').hidden) icon.play(); };
$('iplay').addEventListener('click', () => { iconStill = !icon.playing; });
$('volume').oninput = e => { if (gain) gain.gain.value = e.target.value; }; $('timing').onchange = () => { banner.build(); banner.seek(banner.now()); }; $('lang').onchange = () => { banner.draw(); icon.draw(); }; $('showshell').onchange = e => { $('shell').hidden = !e.target.checked; };
for (const box of document.querySelectorAll('[data-aspect]')) box.onclick = e => { const v = e.target.dataset.v; if (!v) return; aspect = v; const wide = v === '16:9'; for (const x of ['editor', 'studio']) $(x).classList.toggle('wide', wide); for (const b of document.querySelectorAll('[data-aspect] button')) b.setAttribute('aria-pressed', b.dataset.v === v); $('banner').width = wide ? 1622 : 1216; $('icon').width = wide ? 960 : 640; $('icon').height = wide ? 540 : 480; $('shell').src = $('sshellimg').src = `img/menu-${wide ? '169' : '43'}.png`; banner.draw(); icon.draw(); };
function peaks() { wave = null; }
addEventListener('resize', () => { if (doc) { banner.draw(); icon.draw(); PARTS.forEach(pad); } }); WC.font.onchange(() => { if (!doc) return; if (WC.studio?.part) return WC.studio.fonts(); banner.draw(); icon.draw(); PARTS.forEach(partUi); });

// ---------- tabs and number arrows ----------
const TABS = { channel: 'Channel', program: 'Program', music: 'Music', banner: 'Banner', icon: 'Icon' };
function tab(name, focus) {
  WC.studio?.close();
  if (sheet) closeSheet(); $('editor').dataset.tab = name; for (const t of Object.keys(TABS)) { const b = $('t-' + t), on = t === name; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('p-' + t).hidden = !on; if (on && focus) b.focus(); }
  const noBanner = name === 'icon', noIcon = name === 'banner'; $('bannerpanel').hidden = noBanner; $('iconpanel').hidden = noIcon; if (noBanner) banner.pause(); if (noIcon) icon.pause(); else playIcon(); if (doc) { banner.draw(); icon.draw(); PARTS.forEach(pad); } $('editor').scrollTop = 0;
}
$('tabs').replaceChildren(...Object.entries(TABS).map(([t, text]) => { const b = el('button', { id: 't-' + t, textContent: text, onclick: () => tab(t) }); b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'p-' + t); return b; }));
$('tabs').onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], L = Object.keys(TABS); if (d) tab(L[(L.indexOf($('editor').dataset.tab) + d + L.length) % L.length], true); }; tab('channel');
for (const i of document.querySelectorAll('.dial input')) {
  const go = d => () => { if (i.disabled) return; const v = (parseFloat(i.value) || 0) + d * i.dataset.step; i.value = Math.max(i.min, Math.min(i.max || Infinity, +v.toFixed(3))); i.dispatchEvent(new Event('change')); }, arrow = (c, d, t) => { const b = el('button', { className: 'arrow ' + c, onclick: go(d) }); b.setAttribute('aria-label', `${i.labels[0].textContent}: ${t}`); return b; };
  const n = i.closest('.num'); n.before(arrow('up', 1, 'more')); n.after(arrow('down', -1, 'less'));
}

// ---------- files in and out ----------
function accept(node, kind, fn) {
  const over = e => { if ([...e.dataTransfer.items].some(i => i.kind === 'file')) { e.preventDefault(); e.stopPropagation(); $('cover').hidden = true; node.classList.add('over'); } };
  node.addEventListener('dragenter', over); node.addEventListener('dragover', over); node.addEventListener('dragleave', () => node.classList.remove('over'));
  node.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; node.classList.remove('over'); if (!f || /\.(wad|zip)$/i.test(f.name)) return; e.preventDefault(); e.stopPropagation(); fn(f); });
}
const pick = (id, fn) => { $(id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) fn(f); }; };
pick('pick', open); pick('soundfile', setSound); pick('dol', setDol); accept($('sounddrop').closest('section'), 'audio/', setSound); accept($('mode').closest('section'), 'dol', f => { doc.mode = 'program'; setDol(f); });
$('open').onclick = () => $('pick').click(); $('bigdrop').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('pick').click(); } };
addEventListener('dragover', e => { e.preventDefault(); if (!e.target.closest?.('.over')) $('cover').hidden = false; }); addEventListener('dragleave', e => { if (!e.relatedTarget) $('cover').hidden = true; }); addEventListener('drop', e => { e.preventDefault(); $('cover').hidden = true; document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); const f = e.dataTransfer.files[0]; if (f) open(f); });
addEventListener('keydown', e => { if (e.key === ' ' && doc && !WC.studio?.part && !/^(INPUT|SELECT|BUTTON|SUMMARY|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); $('bplay').click(); } });
$('open').hidden = $('export').hidden = $('saveproject').hidden = true;
/* ---------- projects ----------
   A .zip of everything as it is now. project.json says what each file is; original.wad is the channel first opened, so Undo still works later.
   The files are also there to be used and edited. Where one is only a copy to look at (a .png beside its .tpl, a .wav beside its .bns), project.json has its hash, so a changed copy is noticed and used. */
const sha = d => [...WC.sha1(d)].map(b => b.toString(16).padStart(2, '0')).join('');
const png = async (w, h, draw) => { const c = el('canvas', { width: w, height: h }); draw(c.getContext('2d')); return new Uint8Array(await (await new Promise(r => c.toBlob(r))).arrayBuffer()); };
async function projectZip() {
  const L = [], taken = new Set(), add = (name, data) => { name = name.replace(/[\\:*?"<>|]/g, '_').normalize(); const [, a, z] = /^(.*?)(\.[^./]*)?$/.exec(name); for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${a} ${i}${z || ''}`; taken.add(name.toLowerCase()); L.push([name, data]); return name; };
  const programs = (dir, list, boot) => list.filter(c => c.index).map(c => ({ index: c.index, cid: c.cid, type: c.type, file: add(`${dir}/${String(c.index).padStart(8, '0')}${c.index === boot ? ' (starts first)' : ''}.${isDol(c.data) ? 'dol' : 'bin'}`, c.data) }));
  const P = { format: 'wii-channel-project', version: 1, original: add('original.wad', doc.bytes), file: doc.file, id: doc.id, names: doc.names, starts: { mode: doc.mode, steps: stepList(), quiet: doc.quiet, end: doc.end, ios: doc.ios }, program: programs('program', doc.w.contents, doc.w.boot), replacement: null, parts: {}, sound: null };
  if (doc.own?.dol) P.replacement = { name: doc.own.name, file: add('program/replacement/program.dol', doc.own.dol) };
  else if (doc.own) { const { contents, boot, ios, access } = doc.own.from; P.replacement = { name: doc.own.name, boot, ios, access, files: programs('program/replacement', contents, boot) }; }
  for (const k of PARTS) {
    const part = P.parts[k] = { base: doc.base[k] === doc.app.parts[k].inner ? null : add(`${k}/borrowed ${k}.bin`, doc.base[k]), files: [] };
    for (const f of doc.files[k]) {
      const x = { path: f.path, file: add(`${k}/${f.name}`, f.data) }; part.files.push(x);
      if (f.shown) { const d = await png(f.shown.w, f.shown.h, g => g.putImageData(new ImageData(f.shown.data, f.shown.w, f.shown.h), 0, 0)); x.copy = add(`${k}/${bare(f.name)}.png`, d); x.copySha1 = sha(d); }
      if (f.img) Object.assign(x, { source: add(`${k}/sources/${bare(f.name)}.png`, await png(f.img.width, f.img.height, g => g.drawImage(f.img, 0, 0))), fit: f.fit, format: f.format }); if (f.hidden) x.hidden = true;
    }
  }
  const s = doc.sound; if (s) {
    const { name, original, end, loop, loopStart, delay } = s, S = P.sound = { name, original, end, loop, loopStart, delay };
    if (original) { S.file = add(`music/sound.${WC.cstr(s.bytes, 0, 4) === 'BNS ' ? 'bns' : 'wav'}`, s.bytes); const d = wavBytes(); S.copy = add('music/music.wav', d); S.copySha1 = sha(d); } else S.file = add('music/music.wav', wavBytes(s.total));
  }
  L.unshift(['project.json', new TextEncoder().encode(JSON.stringify(P, null, 2))]); return WC.zip(L);
}
async function openProject(d, name) {
  const Z = await WC.unzip(d), at = [...Z.keys()].filter(n => /(^|\/)project\.json$/.test(n) && !n.startsWith('__MACOSX')).sort((a, b) => a.length - b.length)[0], no = new Error('This .zip isn’t a project saved here.'); if (at === undefined) throw no;
  let P; try { P = JSON.parse(new TextDecoder().decode(Z.get(at))); } catch { throw new Error('This project’s project.json can’t be read.'); } if (P?.format !== 'wii-channel-project') throw no; if (P.version !== 1) throw new Error('This project was saved by a newer version of this page.');
  const root = at.slice(0, -'project.json'.length), get = n => { const x = Z.get(root + n); if (!x) throw new Error(`This project is missing ${n}.`); return x; }, changed = [], one = (v, list, or) => list.includes(v) ? v : or, number = (v, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
  const load = list => list.map(({ index, cid, type, file }) => ({ index, cid, type, data: get(file) }));
  const next = read(get(P.original), name, w => { for (const x of P.program) { const c = w.contents.find(c => c.index && c.index === x.index), now = get(x.file); if (c && !WC.same(c.data, now)) c.data = isDol(c.data) ? WC.channelDol(now).data : now; } });
  next.id = String(P.id); next.names = next.names.map((n, i) => String(P.names[i] ?? n).slice(0, 41));
  const S = P.starts; Object.assign(next, { mode: one(S.mode, ['program', 'forwarder'], next.mode), steps: S.steps.map(x => toStep(String(x))), quiet: !!S.quiet, end: one(S.end, ['menu', 'hbc', 'back', 'off'], 'menu'), ios: parseInt(S.ios, 10) || null });
  const R = P.replacement; if (R) next.own = R.file ? oneDol(get(R.file), String(R.name)) : wholeProgram({ contents: load(R.files), boot: R.boot, ios: R.ios, access: R.access }, String(R.name));
  for (const k of PARTS) {
    const { base, files } = P.parts[k]; if (base) loadPart(next, k, get(base)); const was = new Map(next.files[k].map(f => [f.path, f])), list = [];
    for (const x of files) {
      const data = get(x.file); let f = was.get(x.path); if (!f) { f = { ...entry(String(x.path), data), orig: null }; if (f.was) f.was = null; }
      else if (!WC.same(data, f.data)) { f.data = data; if (f.kind === 'picture') { f.shown = null; try { f.shown = TPL.decode(data); delete f.error; } catch (e) { f.error = e.message; } } }
      if (x.source) try { f.img = await createImageBitmap(new Blob([get(x.source)])); f.fit = one(x.fit, ['contain', 'cover', 'stretch', 'own'], 'contain'); f.format = one(x.format, TPL.writable, 5); } catch (e) { throw new Error(`${x.source} isn’t a picture this browser can read.`); }
      f.hidden = !!x.hidden; if (x.copy && Z.has(root + x.copy) && sha(get(x.copy)) !== x.copySha1) changed.push(() => replace(f, new File([get(x.copy)], x.copy))); list.push(f);
    }
    const scene = WC.makeScene(list, k); next.files[k] = list; next.scenes[k] = scene; next.checks[k] = WC.checkScene(scene);
  }
  const s = P.sound; if (s) {
    const raw = get(s.file), old = next.app.parts.sound?.inner, o = s.original ? fromBytes(old && WC.same(raw, old) ? old : raw) : (({ pcm, rate, n }) => ({ original: false, pcm, rate, total: n }))(SND.decode(raw)), end = Math.round(number(s.end, 1, o.total));
    next.sound = Object.assign(o, { name: String(s.name), end, loop: !!s.loop, loopStart: Math.round(number(s.loopStart, 0, end - 1)), delay: number(s.delay, 0, 10) }); if (s.copy && Z.has(root + s.copy) && sha(get(s.copy)) !== s.copySha1) changed.push(() => setSound(new File([get(s.copy)], 'music.wav')));
  }
  enter(next); for (const fn of changed) await fn();
}
$('saveproject').onclick = async () => {
  clear(); const b = $('saveproject'); b.disabled = true; try { save(await projectZip(), `${doc.id.replace(/[\\/:*?"<>|]/g, '') || 'Channel'}.zip`, 'application/zip'); saved = stamp(); } catch (e) { fail(e); } b.disabled = false;
};
const isDol = d => { try { WC.channelDol(d); return true; } catch { return false; } };
// ---------- export ----------
// Laid out like the Wii's panel for one channel's save data: its icon, size and name, then what can be done with it.
$('export').onclick = () => {
  const from = $('icon'), to = $('exportthumb'); to.width = from.width; to.height = from.height; icon.draw(); to.getContext('2d').drawImage(from, 0, 0);
  $('exportblocks').textContent = $('used').textContent.replace(/\D/g, ''); $('exportblocks').title = $('used').textContent; $('exportname').textContent = $('name').value || 'Channel'; $('exportpop').showModal();
};
$('exportback').onclick = () => $('exportpop').close(); $('exportpop').onclick = e => { if (e.target === $('exportpop')) $('exportpop').close(); };
const partsNow = () => ({ banner: partBytes('banner'), icon: partBytes('icon'), sound: soundBytes() });
// problem: says why it can't be done yet, and goes to the tab where that's fixed. make: the file's bytes.
async function exportAs(type, problem, make) {
  $('exportpop').close(); clear(); const wrong = problem(); if (wrong) { fail(new Error(wrong)); return; }
  const b = $('export'); b.disabled = true; b.textContent = 'Exporting…'; await new Promise(r => setTimeout(r, 30));
  try { save(make(), `${($('name').value || 'Channel').replace(/[\\/:*?"<>|]/g, '')} - ${doc.id.replace(/[\\/:*?"<>|]/g, '')}.${type}`, 'application/octet-stream'); const now = stamp(); saved = type === 'wad' ? now : { ...saved, look: now.look }; } catch (e) { fail(e); }
  b.disabled = false; b.textContent = 'Export';
}
const partProblem = () => { const p = newProblems()[0]; if (p) tab(PARTS.find(k => doc.checks[k].errors.includes(p))); return p; };
$('exportwad').onclick = () => exportAs('wad', () => { const p = pathProblem(); if (p) tab('program'); return p || partProblem(); },
  () => WC.build(doc.w, doc.app, { id: doc.id, names: doc.names, parts: partsNow(), ios: doc.ios, program: { mode: source(), steps: stepList(), quiet: doc.quiet, end: doc.end, dol: doc.own?.dol, from: doc.own?.from } }));
$('exportbnr').onclick = () => exportAs('bnr', partProblem, () => WC.writeBnr(doc.app, { names: doc.names, parts: partsNow() }));
WC.app = { $, el, fontNote, unsaved, open, banner, icon, FPS, fmt, fail, clear, entry, named, animDir, withIntro, restructure, languages: fillLangs, newPicture, replace, pickFile, accept, sizes, playIcon, music, viewOf: k => k === 'banner' ? view(608, 456) : view(...TILE[aspect]), get doc() { return doc; } };
})();
