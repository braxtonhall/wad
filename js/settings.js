/* The Settings page: adding, replacing and removing the Wii's own two fonts. They're kept in this browser only (IndexedDB), and nothing that's exported or saved reads them from here. */
(() => {
const F = WC.font, { el } = WC.app, NAMES = { wbf1: 'plain font', wbf2: 'serif font' }, KNOWN = { '4fad97fd4a288c47e0587f3bbd292379f8709eb9': 'both', a2fc1b07f611f275d49a0dbcfc83b360dba342f4: 'wbf1', bd465557f356405fa5b09090f51fb121ac3a0f46: 'wbf2' }, SIZES = [3649020, 1839732, 1809180];
const hash = d => [...WC.sha1(d)].map(b => b.toString(16).padStart(2, '0')).join(''), cap = s => s[0].toUpperCase() + s.slice(1), and = L => L.join(' and '), pause = ms => new Promise(r => setTimeout(r, ms)), kinds = Object.keys(NAMES), info = {}; // info: what's stored about each font that was added
// ---------- keeping them ----------
let base = null; const asked = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => no(r.error || new Error('blocked')); });
const store = async (how, fn) => { base ||= asked(Object.assign(indexedDB.open('wii-channel-editor', 1), { onupgradeneeded: e => e.target.result.createObjectStore('fonts', { keyPath: 'kind' }) })); let d; try { d = await base; } catch (e) { base = null; throw e; } const t = d.transaction('fonts', how), done = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error || new Error('stopped')); }), r = asked(fn(t.objectStore('fonts'))); await done; return r; };
const use = x => { F.added[x.kind] = F.parse(x.data); info[x.kind] = { name: x.name, at: x.at, kept: x.kept !== false, known: x.known }; };
// Until the stored ones are read, no stand-in is loaded: it may not be needed. A browser that doesn't answer isn't waited for long.
F.wait(Promise.race([pause(2000), (async () => { try { for (const x of await store('readonly', s => s.getAll())) try { use(x); } catch {} if (kinds.some(k => F.added[k])) changed(); } catch {} })()]));
function changed() { F.change(); show(); }
async function keep(list) { for (const x of list) use(x); let ok = true; try { for (const x of list) await store('readwrite', s => s.put(x)); } catch { ok = false; for (const x of list) info[x.kind].kept = false; } changed(); return ok; }
async function remove(kind) { delete F.added[kind]; delete info[kind]; let ok = true; try { await store('readwrite', s => s.delete(kind)); } catch { ok = false; } changed(); say(ok ? `The ${NAMES[kind]} is gone from this browser. Text that needs it is shown with a stand-in.` : `The ${NAMES[kind]} isn’t used any more, but this browser didn’t let the page delete it. It may be back next time.`); page.querySelector(`[data-kind=${kind}] input`)?.focus(); }

// ---------- the popup ----------
/* It shows what's being done, and stays for a moment so that it can be read. What went wrong stays until it's closed. The picture is drawn here: a file whose letters go over to a console, one square after the other. */
const pop = el('dialog', { id: 'fontpop', className: 'wiipop' }), step = 350, last = 1100; pop.setAttribute('aria-labelledby', 'fontpopsay');
const ART = '<svg viewBox="0 0 320 110" aria-hidden="true"><path class="sheet_" d="M38 12h44l18 18v68H38z"/><path class="fold_" d="M82 12v18h18"/><text x="69" y="74">Aa</text><g class="hops">' + [0, 1, 2, 3, 4].map(i => `<rect x="${124 + i * 17}" y="50" width="10" height="10" style="--i:${i}"/>`).join('') + '</g><path class="box_" d="M238 12h30l6 86h-42z"/><path class="slot_" d="M247 26l1 40"/><circle class="light_" cx="263" cy="86" r="3"/></svg>';
function popup() {
  const text = el('p', { id: 'fontpopsay', textContent: '' }), more = el('div', { className: 'popacts' }), t0 = performance.now(); let at = 0; text.setAttribute('role', 'status'); pop.className = 'wiipop busy'; pop.replaceChildren(el('div', { className: 'poptop', innerHTML: ART }), el('div', { className: 'popsay' }, text, more), el('div', { className: 'popfoot' })); const foot = pop.lastChild; pop.tabIndex = -1; if (!pop.open) pop.showModal(); pop.focus();
  const button = (t, fn) => el('button', { className: 'pill', textContent: t, onclick: fn });
  return {
    async stage(t) { const left = at + step - performance.now(); if (at && left > 0) await pause(left); at = performance.now(); text.textContent = t; await pause(16); }, // (so that it's drawn before the work starts)
    ask(t, L) { return new Promise(ok => { pop.classList.remove('busy'); text.textContent = t; more.replaceChildren(...L.map(([v, name]) => button(name, () => { more.replaceChildren(); pop.classList.add('busy'); pop.focus(); ok(v); }))); more.firstChild.focus(); at = 0; pop.oncancel = e => { e.preventDefault(); more.lastChild.click(); }; }); },
    async end(t, bad) { const left = at + step - performance.now(); if (left > 0) await pause(left); pop.className = 'wiipop ' + (bad ? 'bad' : 'done'); text.textContent = t; text.setAttribute('role', bad ? 'alert' : 'status'); const ok = button('OK', () => pop.close()); foot.append(ok); ok.focus(); say(t, bad); pop.oncancel = null; pop.dataset.ms = Math.round(performance.now() - t0); if (!bad) { const timer = setTimeout(() => pop.close(), last); pop.addEventListener('close', () => clearTimeout(timer), { once: true }); } } };
}
pop.oncancel = null; pop.addEventListener('cancel', e => { if (pop.classList.contains('busy')) e.preventDefault(); });

// ---------- adding ----------
const HELP = 'It’s in the Wii’s system files, in the folder shared1. Settings says where that is.';
let busy = false, from = null; // from: what had the focus before the popup. The list behind it is made anew, so its button has to be looked up again
const button_ = t => [...page.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === t); pop.addEventListener('close', () => { if (page.open) (button_(from) || button_(from?.replace('Add the', 'Replace the')) || button_('Add font files')).focus(); });
// Look through files for the Wii's fonts: by what's in them, never by their names. The likely ones first, so that a whole folder doesn't take long.
async function add(files) {
  if (busy || !files.length) return; busy = true; from = document.activeElement?.getAttribute('aria-label'); const P = popup(), found = new Map(), odd = []; let old = '';
  try {
    await P.stage(files.length > 1 ? `Checking ${files.length} files…` : 'Checking the file…'); const L = files.filter(f => f.size > 64 && f.size < 2 ** 23).sort((a, b) => SIZES.includes(b.size) - SIZES.includes(a.size)), packs = [], all = () => kinds.every(k => found.has(k));
    const single = (d, name, sha = hash(d)) => { const k = KNOWN[sha], tag = WC.cstr(d, 0, 4); if (kinds.includes(k)) found.set(k, { kind: k, data: d, name, known: true }); else if (tag === 'RFNA' || tag === 'RFNT') { try { F.parse(d); odd.push({ data: d, name }); } catch (e) { old = `${name}: ${e.message}`; } } };
    for (const f of L) { if (all() || packs.some(x => x.sure)) break; const d = new Uint8Array(await f.arrayBuffer()), sha = hash(d); if (KNOWN[sha] === 'both') packs.unshift({ d, name: f.name, sure: true }); else if (WC.view(d).getUint32(0) === 0x55aa382d) packs.push({ d, name: f.name }); else single(d, f.name, sha); }
    if (packs.length && !all()) { await P.stage('Unpacking the fonts…'); for (const x of packs) { if (all()) break; let inner = []; try { inner = WC.u8(x.d); } catch {} for (const f of inner) if (/\.brfn[at]$/i.test(f.path)) single(f.data.slice(), f.path.replace(/^.*\//, '')); } }
    for (const x of odd.slice(0, 4)) { if (all()) break; const left = kinds.filter(k => !found.has(k)), k = await P.ask(`${x.name} is a font, but not one this page recognises. It may be from another region. Which one is it?`, [...left.map(k => [k, cap(NAMES[k])]), ['', 'Neither']]); if (k) found.set(k, { ...x, kind: k, known: false }); }
    if (!found.size) { await P.end(odd.length ? 'Nothing was added.' : old ? `${old} Try copying the file again.` : `${files.length > 1 ? 'None of these files has' : `${files[0].name} doesn’t have`} the Wii’s fonts in it. ${HELP}`, !odd.length); return; }
    await P.stage('Saving them in this browser…'); const list = [...found.values()].map(x => ({ ...x, at: Date.now() })), kept = await keep(list), names = and(list.map(x => `the ${NAMES[x.kind]}`));
    await P.end(kept ? `Added ${names}. Text is now shown the way a Wii does it.` : `Added ${names}, but only for this visit: this browser doesn’t let the page keep files. Add ${list.length > 1 ? 'them' : 'it'} again next time.`, !kept);
  } catch (e) { console.error(e); await P.end(`That didn’t work: ${e.message}`, true); } finally { busy = false; }
}

// ---------- the page ----------
const page = el('dialog', { id: 'settings' }); page.setAttribute('aria-labelledby', 'settingsname'); let said = ['', false]; const say = (t, bad) => { said = [t, bad]; const x = page.querySelector('#settingssay'); if (x) { x.textContent = t; x.className = 'note' + (bad ? ' bad' : ''); x.hidden = !t; } };
const chooser = (text, more = {}, cls = 'big') => { const i = el('input', { type: 'file', multiple: true, onchange: e => { const L = [...e.target.files]; e.target.value = ''; add(L); } }); if (more.folder) i.webkitdirectory = true; i.setAttribute('aria-label', more.label || text); return el('label', { className: `button ${cls}`, title: more.title || '' }, i, text); };
function show() {
  if (!page.open) return; const a = page.contains(document.activeElement) && document.activeElement.getAttribute('aria-label'), row = k => {
    const x = info[k], r = el('li', {}, el('div', {}, el('h3', { textContent: cap(NAMES[k]) }), el('p', { className: 'note', textContent: !x ? 'Not here. A free stand-in is used, with letters about as wide.' : `${x.kept ? `Added on ${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Added for this visit only'}${x.known ? '' : `, from ${x.name}. Not one this page recognises`}.` })),
      el('div', { className: 'fontacts' }, chooser(x ? 'Replace' : 'Add', { label: `${x ? 'Replace' : 'Add'} the ${NAMES[k]}` }, 'small'), ...(x ? [(b => { b.setAttribute('aria-label', `Remove the ${NAMES[k]}`); return b; })(el('button', { className: 'small', textContent: 'Remove', onclick: () => remove(k) }))] : []))); r.dataset.kind = k; r.classList.toggle('has', !!x); return r; };
  page.replaceChildren(el('header', { className: 'top' }, el('div', { className: 'crumbs' }, el('h1', { id: 'settingsname', textContent: 'Settings' }))),
    el('div', { className: 'setbody' }, el('section', {}, el('h2', { textContent: 'The Wii’s own fonts' }), el('p', { textContent: 'Most text in channels is drawn with two fonts that are built into the Wii. They belong to Nintendo, so they don’t come with this page, but you can add the ones from your own Wii. Text then looks the way it does there.' }),
      el('ul', { className: 'fontlist' }, ...kinds.map(row)), el('div', { className: 'choices two' }, chooser('Add font files', { title: 'One or several files. Their names don’t matter' }), chooser('Add from the folder shared1', { folder: true, title: 'Choose the whole folder, and the right file is found in it' })), el('p', { className: 'note' + (said[1] ? ' bad' : ''), id: 'settingssay', role: 'status', textContent: said[0], hidden: !said[0] })),
      el('section', {}, el('h2', { textContent: 'Where to find them' }), el('ol', {}, el('li', { textContent: 'Both are in one file in the folder Wii/shared1, in Dolphin’s folder or in a copy of your own Wii’s system files. In Dolphin, File ▸ Open User Folder leads there.' }), el('li', { textContent: 'The file is called something like 00000011.app, but the number differs from one Wii to another. So choose the whole folder, or all the files in it.' }), el('li', { textContent: 'If the folder is empty or missing, the Wii’s system software isn’t installed. In Dolphin, choose Tools ▸ Perform Online System Update first.' })), el('p', { className: 'note', textContent: 'Files called wbf1.brfna and wbf2.brfna work as well.' })),
      el('section', {}, el('h2', { textContent: 'Where they stay' }), el('p', { textContent: 'Only in this browser. They aren’t sent anywhere, and never go into an exported channel or a saved project. Browsers sometimes clear what pages keep: Safari does after about a week without a visit. Then add them again.' }))),
    el('footer', { className: 'bottom' }, el('button', { className: 'pill', textContent: 'Back', onclick: () => page.close() }))); if (a) button_(a)?.focus();
}
function open() { if (page.open) return; say(''); page.showModal(); show(); page.querySelector('footer .pill').focus(); page.querySelector('.setbody').scrollTop = 0; }
for (const d of [page, pop]) { document.body.append(d); d.addEventListener('keydown', e => e.stopPropagation()); for (const t of ['dragover', 'drop']) d.addEventListener(t, e => { e.preventDefault(); e.stopPropagation(); if (t === 'drop' && d === page) add([...e.dataTransfer.files]); }); }
for (const b of document.querySelectorAll('[data-settings]')) b.onclick = open;
WC.settings = { open, add, info, NAMES };
})();
