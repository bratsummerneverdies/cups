// Cups: log every cup of coffee as a little picture. Tomato + cream stamp-card system.
(() => {
'use strict';
const BASE = window.CUPS_BASE || '../';
const IMG = BASE + 'assets/web/cups/';
const $app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- the cups ----------------
// h = real-world height relative to the tallest cup, so an espresso stands shorter than a to-go cup
// typical caffeine per serving, in mg (rough, for a feel, not a lab number)
const MG = { espresso: 63, cortado: 126, cappuccino: 126, flatwhite: 130, latte: 126, americano: 126, drip: 145, pourover: 160, coldbrew: 200, icedlatte: 126, togo: 190, mocha: 126, matcha: 70, olla: 110 };
const KINDS = [
  ['espresso', 'Espresso', .5], ['cortado', 'Cortado', .58], ['cappuccino', 'Cappuccino', .7], ['flatwhite', 'Flat white', .62],
  ['latte', 'Latte', .88], ['americano', 'Americano', .66], ['drip', 'Drip', .74], ['pourover', 'Pour-over', .62],
  ['coldbrew', 'Cold brew', 1], ['icedlatte', 'Iced latte', .98], ['togo', 'To go', 1], ['mocha', 'Mocha', .92],
  ['matcha', 'Matcha', .7], ['olla', 'Café de olla', .7],
].map(([id, name, h]) => ({ id, name, h, mg: MG[id] }));
const K = Object.fromEntries(KINDS.map(k => [k.id, k]));
// strength picked when you stamp: scales the typical caffeine for that kind
const STRENGTH = [['decaf', 'Decaf', 0], ['single', 'Light', .5], ['regular', 'Regular', 1], ['double', 'Double', 2]];
const baseMg = e => e.kind === 'photo' ? 100 : (K[e.kind] || K.drip).mg;
const mgOf = e => e.mg ?? Math.round(baseMg(e) * ((STRENGTH.find(x => x[0] === (e.strength || 'regular')) || STRENGTH[2])[2]));
const mgDay = cs => cs.reduce((a, e) => a + mgOf(e), 0);
const GUIDE = 400;   // the usual daily guidance for adults (FDA)
const kindName = e => e.kind === 'photo' ? (e.label || 'My cup') : (K[e.kind] || {}).name || 'Coffee';

// ---------------- storage: IndexedDB (photos are blobs) ----------------
// ?demo=1 lives in its own database with its own settings, so sample cups can never touch a real log
const DEMO = !!new URLSearchParams(location.search).get('demo');
const DBNAME = DEMO ? 'cups-demo' : 'cups', PREFKEY = DEMO ? 'cups.pref.demo' : 'cups.pref';
const isSample = e => /^d/.test(e.id);   // sample cups start with d, stamped ones with c
let db = null, CUPS = [], MEM = null;    // MEM: where cups go when the browser won't give us a database (private windows, blocked storage)
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open(DBNAME, 1); r.onupgradeneeded = () => r.result.createObjectStore('cups', { keyPath: 'id' }); r.onerror = () => rej(r.error);
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
});
async function openStore() {
  try { db = await Promise.race([idb(), new Promise((_, rej) => setTimeout(() => rej(new Error('database timed out')), 6000))]); }
  catch (err) { console.warn('Cups: no database, keeping cups in memory', err); MEM = new Map(); }
}
const runTx = (mode, fn) => new Promise((res, rej) => { const t = db.transaction('cups', mode), out = fn(t.objectStore('cups')); t.oncomplete = () => res(out && out.result); t.onerror = t.onabort = () => rej(t.error || new Error('not saved')); });
async function tx(mode, fn) {
  if (MEM) return fn({ put: e => { MEM.set(e.id, e); }, delete: id => { MEM.delete(id); }, clear: () => MEM.clear(), getAll: () => ({ result: [...MEM.values()] }) })?.result;
  try { return await runTx(mode, fn); }
  catch (err) { if (err.name !== 'InvalidStateError' && err.name !== 'UnknownError') throw err; db = await idb(); return runTx(mode, fn); }   // iOS drops the connection when the app sleeps
}
async function loadAll() { CUPS = await tx('readonly', st => st.getAll()); CUPS.sort((a, b) => a.at - b.at); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); }
const nudgeWidget = () => { try { window.webkit?.messageHandlers?.cups?.postMessage('changed'); } catch (e) {} };
const putCup = e => tx('readwrite', st => { st.put(e); }).then(loadAll).then(() => { pushCup(e).then(nudgeWidget); keepSafe(); });
const delCup = id => tx('readwrite', st => { st.delete(id); }).then(loadAll).then(() => { unpushCup(id).then(nudgeWidget); });
// ask the browser once not to clear the log when space runs low
const keepSafe = () => { if (PREF.asked || DEMO) return; PREF.asked = true; savePref(); try { navigator.storage?.persist?.().catch(() => {}); } catch (e) {} };
const urls = new Map();
const photoUrl = e => { if (!urls.has(e.id)) urls.set(e.id, URL.createObjectURL(e.photo)); return urls.get(e.id); };
let PREF; try { PREF = JSON.parse(localStorage.getItem(PREFKEY) || '{}'); } catch (e) { PREF = {}; }
const savePref = () => { try { localStorage.setItem(PREFKEY, JSON.stringify(PREF)); } catch (e) {} };

// ---------------- dates ----------------
const dkey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => dkey(Date.now());
const onDay = k => CUPS.filter(e => dkey(e.at) === k);
const fmtTime = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();
const shortTime = t => fmtTime(t).replace('am', 'a').replace('pm', 'p');
const fmtDay = (d, o) => d.toLocaleDateString('en-US', o);
const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k) && dkey(fromKey(k)) === k;
const isMonth = ym => /^\d{4}-(0?[1-9]|1[0-2])$/.test(ym);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayNo = d => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 0)) / 864e5);   // card number = day of the year

// ---------------- a cup picture at a given height (px) ----------------
function cupPic(e, h) {
  if (e.kind === 'photo' && e.photo) return e.cut
    ? `<img class="cup" src="${photoUrl(e)}" alt="${esc(kindName(e))}" style="height:${Math.round(h * .82)}px;max-width:${Math.round(h * 1.1)}px;object-fit:contain">`
    : `<img class="snap" src="${photoUrl(e)}" alt="${esc(kindName(e))}" style="height:${Math.round(h * .66)}px">`;
  const k = K[e.kind] || K.drip;
  return `<img class="cup" src="${IMG}${k.id}.png" alt="${esc(k.name)}" style="height:${Math.round(h * k.h)}px">`;
}

// ---------------- chrome ----------------
const ICON = {
  back: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  cam: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.6"/></svg>',
  sound: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/></svg>',
  mute: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 10l4 4M20 10l-4 4"/></svg>',
  plus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
};
// a coffee-ring stain, for the paper pages
const RING = st => `<svg class="ring" viewBox="0 0 200 200" style="${st}" aria-hidden="true"><circle cx="100" cy="100" r="74" fill="none" stroke="#8a4a2b" stroke-width="7" stroke-dasharray="300 18 60 12 90 8" opacity=".55"/><circle cx="100" cy="100" r="70" fill="none" stroke="#8a4a2b" stroke-width="2" opacity=".35"/><path d="M38 132c-6 4-9 10-6 13s9 0 12-6" fill="#8a4a2b" opacity=".35"/></svg>`;
const tabs = on => `<nav class="tabs" aria-label="Main">${[['today', 'Today'], ['cal', 'Punch card'], ['friends', 'Friends'], ['month', 'Month']].map(([r, t]) => `<a href="#/${r}" ${r === on ? 'class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.querySelectorAll('.toast').forEach(x => x.remove()); $app.appendChild(t); setTimeout(() => t.remove(), Math.max(1800, m.length * 70));
  const live = document.getElementById('live'); if (live) { live.textContent = ''; setTimeout(() => live.textContent = m, 60); } }

// ---------------- screens ----------------
const screens = {};
let justAdded = null;

screens.today = () => {
  const k = todayKey(), cups = onDay(k), n = cups.length, now = new Date();
  // ten stamps to a card, like a real loyalty card: full cards get stamped, a fresh one starts below
  const last = cups[n - 1];
  const cards = Math.max(1, Math.ceil((n + 1) / 10));
  const cardHtml = Array.from({ length: cards }, (_, c) => {
    const slots = Array.from({ length: 10 }, (_, s) => {
      const i = c * 10 + s, e = cups[i];
      if (e) return `<button class="slot f ${e.id === justAdded ? 'land' : ''}" data-id="${e.id}" aria-label="${esc(kindName(e))} at ${fmtTime(e.at)}"><div class="pic" style="transform:rotate(${tilt(e.id)}deg)">${cupPic(e, 54)}</div><span class="tag t">${shortTime(e.at)}</span></button>`;
      return i === n ? `<button class="slot next" id="nextslot" aria-label="Stamp a cup"><span class="num">+</span></button>` : `<div class="slot"><span class="num">${s + 1}</span></div>`;
    }).join('');
    const full = (c + 1) * 10 <= n, isLast = c === cards - 1;
    return `<div class="card ${c ? 'second' : ''}" style="${c ? 'margin-top:12px' : ''}"><span class="hole"></span>
      <div class="hd"><span class="disp" style="font-size:26px">${fmtDay(now, { weekday: 'long' })}${cards > 1 ? ` <span class="serif" style="font-size:18px;text-transform:none">card ${c + 1}</span>` : ''}</span><span class="label mute">No. ${String(dayNo(now)).padStart(4, '0')}${cards > 1 ? '-' + (c + 1) : ''}</span></div>
      <div class="slots">${slots}</div>
      ${isLast ? `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-top:14px;min-height:22px">${last ? `<span class="serif clamp2" style="font-size:17px">${esc(kindName(last))}${last.where ? ` at ${esc(last.where)}` : ''}${last.note ? `. ${esc(last.note)}` : ''}</span><span class="label" style="flex:none">${fmtTime(last.at)}</span>` : `<span class="serif mute" style="font-size:17px">Every cup gets a stamp.</span>`}</div>` : ''}
      ${full ? `<div class="stampmark fullcard ${n === (c + 1) * 10 && justAdded ? 'thunk' : ''}">Full card<small>free refill, from yourself</small></div>` : ''}
    </div>`;
  }).join('');
  const start = new Date(now); start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const weekTotal = week.reduce((a, d) => a + onDay(dkey(d)).length, 0);
  const dots = week.map(d => { const dk = dkey(d), c = onDay(dk).length, fut = d > now && dk !== k;
    const tag = fut ? 'span style="opacity:.4"' : `a href="#/day/${dk}" aria-label="${fmtDay(d, { weekday: 'long' })}, ${c} ${c === 1 ? 'cup' : 'cups'}"`;
    return `<${tag}><span class="c ${c ? 'f' : ''} ${dk === k ? 'today' : ''}">${c || ''}</span><span class="d">${fmtDay(d, { weekday: 'short' }).slice(0, 2)}</span></${fut ? 'span' : 'a'}>`; }).join('');
  const streak = streakNow(), samples = CUPS.some(isSample);
  return { bg: 'var(--tomato)', html: `
  <div class="top label on-tomato"><span>Cups</span><span style="display:flex;align-items:center;gap:12px">${fmtDay(now, { weekday: 'short', month: 'short', day: 'numeric' })}<button id="snd" class="hit" aria-label="Stamp sound" aria-pressed="${!PREF.mute}">${PREF.mute ? ICON.mute : ICON.sound}</button></span></div>
  <div class="scroll" style="display:flex;flex-direction:column;padding-bottom:16px">
    <div style="padding:10px 20px 18px" class="on-tomato">
      <div class="disp" style="font-size:${bigSize(n)}">${n} ${n === 1 ? 'cup' : 'cups'}</div>
      <div class="serif" style="font-size:26px;margin-top:6px">${subtitle(n, now)}</div>
      ${n ? meter(mgDay(cups)) : ''}
    </div>
    ${cardHtml}
    <div class="card" style="margin-top:12px;padding:12px 16px 10px">
      <div class="hd" style="margin-bottom:10px"><span class="label">This week</span><span class="label mute">${streak > 1 ? `<span class="streak">${streak}-day streak</span>` : ''}${weekTotal} ${weekTotal === 1 ? 'cup' : 'cups'}</span></div>
      <div class="dots">${dots}</div>
    </div>
    <div style="margin-top:auto;padding:22px 20px 0"><button class="btn" id="log">${ICON.plus} Stamp a cup</button>${samples ? `<button class="label on-tomato under hit" id="fresh">These are sample cups. Start fresh</button>` : CUPS.length < 3 ? `<button class="label on-tomato under hit" id="sample">New here? Try a sample month</button>` : ''}${MEM ? `<p class="on-tomato" style="font-size:13px;line-height:1.4;text-align:center;margin-top:14px">This browser won't let Cups save, so today's cups go when you close it. A regular (not private) window fixes that.</p>` : ''}</div>
  </div>${tabs('today')}`,
  mount(el) {
    el.querySelector('#log').onclick = () => logSheet();
    // a first-time visitor can fill the app with a sample month, then wipe just the samples
    const sm = el.querySelector('#sample'); if (sm) sm.onclick = async () => { await seedDemo(true);
      // the sample always shows a morning already under way, whatever the real time is
      const t = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
      await tx('readwrite', st => { [['flatwhite', t(7, 12), 'Home', ''], ['cortado', t(9, 40), 'The corner café', 'Best one this week.'], ['espresso', t(13, 5), 'Office kitchen', 'Needed this.']].forEach(([kind, at, where, note], i) => st.put({ id: 'dtoday' + i, kind, at, where, note })); });
      await loadAll(); render(); };
    const fr = el.querySelector('#fresh'); if (fr) fr.onclick = async () => { if (DEMO) { location.href = location.pathname; return; } const ids = CUPS.filter(isSample).map(e => e.id); await tx('readwrite', st => { ids.forEach(id => st.delete(id)); }); await loadAll(); render(); };
    const ns = el.querySelector('#nextslot'); if (ns) ns.onclick = () => logSheet();
    el.querySelectorAll('.slot[data-id]').forEach(b => b.onclick = () => logSheet(CUPS.find(e => e.id === b.dataset.id)));
    el.querySelector('#snd').onclick = () => { PREF.mute = !PREF.mute; savePref(); render(); $app.querySelector('#snd').focus(); if (!PREF.mute) sfx(); };
    if (justAdded) { const land = el.querySelector('.slot.land'); if (land) land.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setTimeout(() => justAdded = null, 700); }
  } };
};
// the big count shrinks a step on small phones and with three digits, so it always fits on one line
const bigSize = n => n >= 100 ? 'min(80px, 21vw)' : 'min(96px, 28vw)';
// caffeine so far today, against the usual 400 mg daily guide
function meter(mg) {
  const pct = Math.min(100, mg / GUIDE * 100), over = mg > GUIDE;
  return `<div class="meter ${over ? 'over' : ''}"><div class="bar"><i style="width:${pct}%"></i></div><span><b>≈ ${mg} mg</b> caffeine${over ? ' · past the 400 mg guide' : ` · ${GUIDE - mg} mg to the usual 400`}</span></div>`;
}
// what the subtitle says depends on how the day is going
function subtitle(n, now) {
  const h = now.getHours();
  if (!n) return h < 11 ? `today's card is blank. Pour one.` : h < 17 ? `nothing yet? Bold.` : `a coffee-free day, so far.`;
  if (n === 1) return h < 10 ? `first stamp of the morning.` : `one stamp on today's card.`;
  if (n <= 3) return `stamps on today's card.`;
  if (n <= 5) return `that's a lot of stamps.`;
  return `are your hands okay?`;
}
// consecutive days with at least one cup, ending today (or yesterday, if today's card is still blank)
function streakNow() {
  const days = new Set(CUPS.map(e => dkey(e.at))); const d = new Date(); if (!days.has(dkey(d))) d.setDate(d.getDate() - 1);
  let s = 0; while (days.has(dkey(d))) { s++; d.setDate(d.getDate() - 1); } return s;
}
function longestStreak(cs) {
  const ks = [...new Set(cs.map(e => dkey(e.at)))].sort(); let best = 0, run = 0, prev = null;
  for (const k of ks) { const d = fromKey(k); run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; } return best;
}
// a sticker never sits perfectly straight: a small tilt, always the same for the same cup
const tilt = id => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return ((Math.abs(h) % 9) - 4) * .9; };
// the rubber-stamp thunk (ElevenLabs, from the Twenty set)
// Web Audio, not an <audio> tag: it lands on time, and on an iPhone it won't pause whatever you're listening to
let AC = null, thunk = null;
function warmSound() {   // call from a tap, so the browser lets the sound through later
  if (PREF.mute) return;
  try {
    if (!AC) { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; AC = new (window.AudioContext || window.webkitAudioContext)(); }
    if (AC.state !== 'running') AC.resume().catch(() => {});
    thunk ||= fetch(BASE + 'assets/sfx/stamp.mp3').then(r => r.arrayBuffer()).then(b => AC.decodeAudioData(b)).catch(() => { thunk = null; });
  } catch (e) {}
}
async function sfx() {
  if (PREF.mute) return; warmSound(); if (navigator.vibrate) navigator.vibrate(12);
  const buf = await thunk; if (!buf) return;
  const src = AC.createBufferSource(), vol = AC.createGain(); vol.gain.value = .55; src.buffer = buf; src.connect(vol).connect(AC.destination); src.start();
}

screens.cal = ym => {
  const now = new Date(); let [y, m] = (ym || `${now.getFullYear()}-${now.getMonth() + 1}`).split('-').map(Number);
  const first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate(), lead = (first.getDay() + 6) % 7;
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${m - 1}`, next = m === 12 ? `${y + 1}-1` : `${y}-${m + 1}`;
  const futureMonth = new Date(y, m, 1) > new Date(now.getFullYear(), now.getMonth(), 1);
  let cells = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<div class="wd">${d}</div>`).join('');
  for (let i = 0; i < lead; i++) cells += '<div></div>';
  let total = 0; const filled = [];
  for (let d = 1; d <= days; d++) {
    const dt = new Date(y, m - 1, d), k = dkey(dt), cs = onDay(k); total += cs.length; filled[d] = cs.length > 0;
    const fut = dt > now && k !== todayKey();
    const tag = fut ? 'span' : `a href="#/day/${k}" aria-label="${fmtDay(dt, { month: 'long', day: 'numeric' })}, ${cs.length} ${cs.length === 1 ? 'cup' : 'cups'}"`;
    cells += `<${tag} class="day ${cs.length ? 'f' : ''} ${k === todayKey() ? 'today' : ''} ${fut ? 'future' : ''}"><span class="n">${d}</span>${cs.length > 2 ? `<span class="more">${cs.length}</span>` : ''}<div class="cups">${cs.slice(0, 2).map(e => `<span style="display:block;transform:rotate(${tilt(e.id)}deg)">${cupPic(e, 44)}</span>`).join('')}</div></${fut ? 'span' : 'a'}>`;
  }
  // a "full week" stamp for every Monday-to-Sunday where each day had a cup;
  // a week that straddles two months is stamped on the month holding most of it
  const stamps = [];
  for (let d = 1 - lead; d <= days; d += 7) {
    const wk = Array.from({ length: 7 }, (_, i) => d + i);
    if (wk.filter(x => x >= 1 && x <= days).length >= 4 && wk.every(x => x >= 1 && x <= days ? filled[x] : onDay(dkey(new Date(y, m - 1, x))).length)) stamps.push({ from: d, to: d + 6 });
  }
  const weekLabel = s => { const a = new Date(y, m - 1, s.from), b = new Date(y, m - 1, s.to), mon = d => MONTHS[d.getMonth()].slice(0, 3);
    return `${mon(a)} ${a.getDate()}–${mon(a) === mon(b) ? '' : mon(b) + ' '}${b.getDate()}`; };
  return { bg: 'var(--tomato)', html: `
  <div class="top label on-tomato"><a href="#/cal/${prev}" aria-label="Previous month">${ICON.back}</a><span>${total} ${total === 1 ? 'stamp' : 'stamps'}</span><a href="#/cal/${next}" aria-label="Next month" style="${futureMonth ? 'visibility:hidden' : ''}">${ICON.next}</a></div>
  <div class="scroll" style="padding-bottom:20px">
    <div style="padding:6px 20px 14px" class="on-tomato"><div class="disp" style="font-size:min(58px, 17vw)">${MONTHS[m - 1]}</div><div class="serif" style="font-size:24px">punch card, ${y}</div></div>
    <div class="card" style="padding:12px 10px 12px"><div class="punch" id="punch">${cells}</div></div>
    <div style="padding:18px 20px 0"><a class="btn cream" href="#/month/${y}-${m}">The ${MONTHS[m - 1]} poster →</a></div>
  </div>${tabs('cal')}`,
  mount(el) {
    const grid = el.querySelector('#punch'); if (!stamps.length) return;
    const cellsEl = [...grid.querySelectorAll('.day')], card = grid.parentElement;
    stamps.forEach(s => {
      const row = cellsEl.filter((c, i) => i + 1 >= s.from && i + 1 <= s.to); if (!row.length) return;
      const a = row[0].getBoundingClientRect(), b = row[row.length - 1].getBoundingClientRect(), cr = card.getBoundingClientRect();
      const st = document.createElement('div'); st.className = 'stampmark'; st.style.fontSize = '22px';
      st.innerHTML = `Full week<small>${weekLabel(s)}</small>`;
      card.appendChild(st);
      st.style.left = (a.left - cr.left + (b.right - a.left) / 2 - st.offsetWidth / 2) + 'px';
      st.style.top = (a.top - cr.top + a.height / 2 - st.offsetHeight / 2) + 'px';
    });
  } };
};

screens.day = k => {
  const d = fromKey(k), cs = onDay(k), isToday = k === todayKey(), ahead = d > new Date();
  return { bg: 'var(--cream)', html: `
  <div class="top label"><a href="#/cal/${d.getFullYear()}-${d.getMonth() + 1}">${ICON.back} ${MONTHS[d.getMonth()].slice(0, 3)}</a><span>${cs.length} ${cs.length === 1 ? 'cup' : 'cups'}</span></div>
  <div class="scroll" style="position:relative">${RING('right:-30px;top:40px;width:190px;transform:rotate(18deg)')}
    <div style="padding:6px 20px 16px;position:relative"><div class="disp" style="font-size:52px">${fmtDay(d, { weekday: 'long' })}</div><div class="serif" style="font-size:26px;color:var(--tomato)">${fmtDay(d, { month: 'long', day: 'numeric', year: 'numeric' })}</div>${cs.length ? `<div style="margin-top:12px">${meter(mgDay(cs)).replace('class="meter', 'class="meter ink')}</div>` : ''}</div>
    ${cs.length ? cs.map(e => `<button class="entry" data-id="${e.id}"><div class="pic">${cupPic(e, 70)}</div><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><b style="font-size:17px">${esc(kindName(e))}</b><span class="label" style="flex:none">${fmtTime(e.at)}</span></div><div class="mute" style="font-size:11px;margin-top:1px">${mgOf(e) ? `≈ ${mgOf(e)} mg` : 'decaf'}${e.strength && e.strength !== 'regular' ? ' · ' + STRENGTH.find(x => x[0] === e.strength)[1].toLowerCase() : ''}</div>${e.where ? `<div class="mute" style="font-size:12px;margin-top:2px">${esc(e.where)}</div>` : ''}${e.note ? `<div class="serif" style="font-size:18px;line-height:1.15;margin-top:4px">${esc(e.note)}</div>` : ''}</div></button>`).join('') : `<div class="serif mute" style="padding:30px 20px;font-size:22px">${ahead ? "This day hasn't happened yet." : "No stamps this day."}</div>`}
    ${ahead ? '' : `<div style="padding:18px 20px 24px"><button class="btn red" id="add">${ICON.plus} ${isToday ? 'Stamp a cup' : 'Add a cup to this day'}</button></div>`}
  </div>${tabs('cal')}`,
  mount(el) {
    el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => logSheet(CUPS.find(e => e.id === b.dataset.id)));
    const add = el.querySelector('#add'); if (add) add.onclick = () => logSheet(null, isToday ? null : k);
  } };
};

screens.month = ym => {
  const now = new Date(); const [y, m] = (ym || `${now.getFullYear()}-${now.getMonth() + 1}`).split('-').map(Number);
  const cs = CUPS.filter(e => { const d = new Date(e.at); return d.getFullYear() === y && d.getMonth() === m - 1; });
  const st = monthStats(cs);
  const sz = cs.length > 60 ? 34 : cs.length > 30 ? 44 : 56;
  return { bg: 'var(--tomato)', html: `
  <div class="top label on-tomato"><a href="#/cal/${y}-${m}">${ICON.back} Punch card</a><span>${MONTHS[m - 1]} ${y}</span></div>
  <div class="scroll" id="poster" style="padding-bottom:22px">
    <div style="padding:6px 20px 14px" class="on-tomato"><div class="disp" style="font-size:${bigSize(cs.length)}">${cs.length} ${cs.length === 1 ? 'cup' : 'cups'}</div><div class="serif" style="font-size:30px">in ${MONTHS[m - 1]}.</div></div>
    <div class="card"><div style="display:flex;flex-wrap:wrap;align-items:flex-end;gap:4px 0">${cs.map(e => `<div style="height:${sz}px;width:${sz * .74}px;display:flex;justify-content:center;align-items:flex-end;transform:rotate(${tilt(e.id)}deg)">${cupPic(e, sz)}</div>`).join('') || '<div class="serif mute" style="font-size:20px">Nothing poured yet this month.</div>'}</div>
    ${cs.length ? `<div style="margin-top:14px">
      <div class="stat"><span>Your usual</span><b>${esc(st.fav[0])} <span class="mute" style="font-weight:600">× ${st.fav[1]}</span></b></div>
      ${st.place ? `<div class="stat"><span>Most poured at</span><b>${esc(st.place[0])}</b></div>` : ''}
      <div class="stat"><span>Biggest day</span><b>${fmtDay(fromKey(st.busy[0]), { weekday: 'short', month: 'short', day: 'numeric' })} · ${st.busy[1]} ${st.busy[1] === 1 ? 'cup' : 'cups'}</b></div>
      <div class="stat"><span>Earliest cup</span><b>${fmtTime(st.early.at)} · ${fmtDay(new Date(st.early.at), { month: 'short', day: 'numeric' })}</b></div>
      <div class="stat"><span>Days with coffee</span><b>${st.days} of ${new Date(y, m, 0).getDate()}</b></div>
      <div class="stat"><span>Caffeine, on coffee days</span><b>≈ ${Math.round(mgDay(cs) / Math.max(1, st.days))} mg a day</b></div>
      ${st.streak > 1 ? `<div class="stat"><span>Longest streak</span><b>${st.streak} days in a row</b></div>` : ''}
    </div>` : ''}</div>
    ${cs.length ? `<div style="padding:18px 20px 0"><button class="btn cream" id="save">Save the poster</button></div>` : ''}
  </div>${tabs('month')}`,
  mount(el) { const s = el.querySelector('#save'); if (s) s.onclick = async () => { if (s.disabled) return; s.disabled = true; try { await savePoster(y, m, cs, st); } catch (err) { console.warn(err); toast("Couldn't make the poster. Try again?"); } s.disabled = false; }; } };
};
function monthStats(cs) {
  const count = f => { const c = {}; cs.forEach(e => { const v = f(e); if (v) c[v] = (c[v] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]; };
  return { fav: count(kindName), place: count(e => (e.where || '').trim()), busy: count(e => dkey(e.at)),
    early: cs.length ? cs.reduce((a, e) => { const t = new Date(e.at), mm = t.getHours() * 60 + t.getMinutes(); return mm < a.m ? { m: mm, e } : a; }, { m: 1e9 }).e : null,
    days: new Set(cs.map(e => dkey(e.at))).size, streak: longestStreak(cs) };
}

// ---------------- the stamp sheet ----------------
let sheet = null, leaving = null;   // the open sheet, and the promise that resolves once its history step is gone
addEventListener('popstate', () => { if (leaving) leaving(); else if (sheet) sheet.drop(); });   // the phone's back button closes the sheet
function logSheet(edit, dayKey) {
  if (sheet) return;
  warmSound();
  const e = edit ? { ...edit } : { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: PREF.last || 'latte', at: null, where: '', note: '' };
  // photo state: the original (for re-cutting), the round version and the cutout
  let orig = null, round = edit && edit.kind === 'photo' ? (edit.cut ? edit.round || null : edit.photo) : null, cut = edit && edit.kind === 'photo' && edit.cut ? edit.photo : null;
  let useCut = !!(edit && edit.cut);
  const when = e.at ? new Date(e.at) : dayKey ? fromKey(dayKey) : new Date();
  if (!e.at && dayKey) when.setHours(9, 0, 0, 0);
  const recents = [...new Set(CUPS.slice().reverse().map(c => (c.where || '').trim()).filter(Boolean))].slice(0, 4);
  const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const w = document.createElement('div'), opener = document.activeElement; w.className = 'sheet-wrap';
  w.innerHTML = `<div class="scrim" data-close></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="shtitle"><button class="grab" id="grab" aria-label="Close"></button><div class="in">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><div class="disp" id="shtitle" role="heading" aria-level="2" tabindex="-1" style="font-size:34px">${edit ? 'This cup' : "What's in the cup?"}</div>${edit ? '<button class="label hit" id="del" style="color:var(--tomatoT)">Delete</button>' : ''}</div>
    <div class="kinds" style="margin-top:14px">
      <button class="kind camera ${e.kind === 'photo' ? 'on' : ''}" data-k="photo" aria-pressed="${e.kind === 'photo'}"><div class="pic" id="campic">${ICON.cam}</div><span id="camlab">Your photo</span></button>
      ${KINDS.map(k => `<button class="kind ${e.kind === k.id ? 'on' : ''}" data-k="${k.id}" aria-pressed="${e.kind === k.id}"><div class="pic"><img src="${IMG}${k.id}.png" alt="" style="height:${Math.round(54 * (.55 + k.h * .45))}px"></div><span>${k.name}</span></button>`).join('')}
    </div>
    <div id="photo"></div>
    <input type="file" accept="image/*" id="file" hidden>
    <div class="field"><div class="label">Strength · <span id="mgnow"></span></div><div class="chips">${STRENGTH.map(([k, l]) => `<button class="chip ${(e.strength || 'regular') === k ? 'on' : ''}" data-str="${k}" aria-pressed="${(e.strength || 'regular') === k}">${l}</button>`).join('')}</div></div>
    <label class="field"><div class="label">When</div><div style="display:flex;gap:10px;align-items:center"><input type="time" id="time" aria-label="Time" value="${hhmm(when)}" style="width:auto;font-size:17px;font-weight:700"><span class="mute" id="whenday" aria-live="polite" style="font-size:12px"></span></div>
      ${!edit && !dayKey ? `<div class="chips"><button class="chip on" data-ago="0" aria-pressed="true">Now</button><button class="chip" data-ago="30">30 min ago</button><button class="chip" data-ago="60">1 hr ago</button><button class="chip" data-ago="120">2 hrs ago</button></div>` : ''}</label>
    <label class="field"><div class="label">Where</div><input id="where" aria-label="Where" maxlength="80" enterkeyhint="done" value="${esc(e.where)}" placeholder="Home, the café on the corner…" autocomplete="off">
      ${recents.length ? `<div class="chips">${recents.map(r => `<button class="chip" data-where="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}</label>
    <label class="field"><div class="label">How was it</div><textarea id="note" aria-label="How was it" maxlength="280" rows="2" class="serif" style="font-size:19px" placeholder="One line.">${esc(e.note)}</textarea></label>
    <button class="btn red" id="save" style="margin-top:14px">${edit ? 'Save' : 'Stamp it'}</button>
  </div></div>`;
  const scr = $app.querySelector('.scr'); if (scr) scr.inert = true;
  $app.appendChild(w);
  history.pushState({ sheet: 1 }, '');
  const $ = s => w.querySelector(s), born = Date.now();
  let job = null;   // the background remover, while it runs
  const gone = () => { if (job) job.stop(); w.remove(); sheet = null; document.removeEventListener('keydown', keys); if (scr) scr.inert = false; };
  const drop = () => { gone(); if (opener && opener.isConnected) opener.focus({ preventScroll: true }); newDay(); };
  const close = () => { if (sheet !== me) return; drop(); return new Promise(res => { const t = setTimeout(() => leaving && leaving(), 500); leaving = () => { clearTimeout(t); leaving = null; res(); }; history.back(); }); };
  const keys = ev => {
    if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
    if (ev.key !== 'Tab') return;
    const f = [...w.querySelectorAll('button, input:not([hidden]), textarea')], a = document.activeElement;
    if (ev.shiftKey && (a === f[0] || a === $('#shtitle'))) { ev.preventDefault(); f[f.length - 1].focus(); } else if (!ev.shiftKey && a === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
  };
  const me = sheet = { gone, drop };
  document.addEventListener('keydown', keys);
  $('#shtitle').focus({ preventScroll: true });
  $('.scrim').onclick = () => { if (Date.now() - born > 400) close(); };   // not the second half of a double tap
  // the grab bar: tap it, or pull the sheet down by it
  let y0 = null; const card = $('.sheet'), grab = $('#grab');
  grab.onclick = close;
  grab.onpointerdown = ev => { y0 = ev.clientY; grab.setPointerCapture(ev.pointerId); };
  grab.onpointermove = ev => { if (y0 !== null) card.style.transform = `translateY(${Math.max(0, ev.clientY - y0)}px)`; };
  grab.onpointerup = grab.onpointercancel = ev => { if (y0 === null) return; const far = ev.clientY - y0 > 90; y0 = null; card.style.transform = ''; if (far) close(); };

  // when: a time picked here never lands in the future. Just after midnight, 11:30pm means last night.
  let ago = 0, picked = false;
  function whenAt() {
    const now = Date.now(), v = $('#time').value;
    if (edit && v === hhmm(when)) return { at: e.at };
    if (!edit && !dayKey && (!picked || !v)) { const d = new Date(now - ago * 6e4); d.setSeconds(0, 0); return { at: d.getTime() }; }
    if (!v) return { at: when.getTime() };
    const [hh, mm] = v.split(':').map(Number), at = new Date(when); at.setHours(hh, mm, 0, 0);
    if (at > now && dkey(at) === todayKey()) {
      const lastNight = new Date(at); lastNight.setDate(at.getDate() - 1);
      if (!edit && !dayKey && now - lastNight < 12 * 36e5) return { at: lastNight.getTime() };
      return { at: new Date(now).setSeconds(0, 0), early: true };
    }
    return { at: at.getTime() };
  }
  const showDay = () => { const r = whenAt(); $('#whenday').textContent = r.early ? "Not that late yet, so we'll stamp it now" : fmtDay(new Date(r.at), { weekday: 'short', month: 'short', day: 'numeric' }); };
  const on = (sel, hit) => w.querySelectorAll(sel).forEach(x => { x.classList.toggle('on', x === hit); x.setAttribute('aria-pressed', x === hit); });
  const showMg = () => { const m = Math.round(baseMg(e) * STRENGTH.find(x => x[0] === (e.strength || 'regular'))[2]); $('#mgnow').textContent = m ? `≈ ${m} mg caffeine` : 'no caffeine'; };
  const pickKind = id => { e.kind = id; on('.kind', $(`.kind[data-k="${id}"]`)); if (id !== 'photo') $('#photo').innerHTML = ''; else drawPhoto(); showMg(); };
  w.querySelectorAll('[data-str]').forEach(b => b.onclick = ev => { ev.preventDefault(); e.strength = b.dataset.str; on('[data-str]', b); showMg(); });

  // the photo panel: preview + "round photo" / "remove background"
  const current = () => useCut && cut ? cut : round;
  const outline = 'filter:drop-shadow(1px 0 0 #fff) drop-shadow(-1px 0 0 #fff) drop-shadow(0 1px 0 #fff) drop-shadow(0 -1px 0 #fff)';
  let url = '';
  function drawPhoto() {
    const blob = current(); if (url) URL.revokeObjectURL(url); url = '';
    if (!blob) { $('#photo').innerHTML = ''; return; }
    url = URL.createObjectURL(blob);
    const isCut = useCut && cut;
    $('#campic').innerHTML = isCut ? `<img src="${url}" alt="" style="max-height:48px;max-width:50px;${outline}">` : `<img src="${url}" alt="" style="width:54px;height:54px;border-radius:50%;object-fit:cover">`;
    $('#camlab').textContent = 'Your cup';
    $('#photo').innerHTML = `<div class="photo">
      <div class="prev">${isCut ? `<img class="cup" src="${url}" alt="Your cup, cut out" style="max-height:104px;max-width:104px">` : `<img class="snap" src="${url}" alt="Your cup" style="height:96px">`}${job ? `<div class="busy" id="busy" role="status"></div>` : ''}</div>
      <div><div class="label" style="margin-bottom:8px">Your cup as</div><div class="seg">${job ? '<button data-mode="stop">Cancel</button>' : `
        ${round ? `<button data-mode="round" class="${!isCut ? 'on' : ''}" aria-pressed="${!isCut}">A round photo</button>` : ''}
        <button data-mode="cut" class="${isCut ? 'on' : ''}" aria-pressed="${!!isCut}">${cut ? 'A cut-out sticker' : `Remove background${cutterReady() ? '' : `<small>First time downloads ${CUTTER.mb} MB</small>`}`}</button>
        <button data-mode="new" style="border-style:dashed">Choose another photo</button>`}</div></div></div>`;
    w.querySelectorAll('[data-mode]').forEach(b => b.onclick = ev => {
      ev.preventDefault(); const mode = b.dataset.mode;
      if (mode === 'stop') return job && job.stop();
      if (mode === 'new') return $('#file').click();
      if (mode === 'round') { useCut = false; return drawPhoto(); }
      if (cut) { useCut = true; return drawPhoto(); }
      cutIt();
    });
  }
  async function cutIt() {
    const mine = job = cutter(orig || round, mb => { const b = $('#busy'); if (b) b.textContent = mb === null || cutterReady() ? 'Cutting out your cup…' : `Getting the cutter, first time only: ${Math.min(99, Math.round(mb / CUTTER.mb * 100))}%`; });
    drawPhoto(); $('#busy').textContent = cutterReady() ? 'Cutting out your cup…' : 'Getting the cutter, first time only: 0%';
    try {
      const out = await trimCut(await mine.done); if (job !== mine) return;
      cut = out; useCut = true; PREF.cutter = CUTTER.model; savePref();
    } catch (err) {
      if (err.name !== 'AbortError') { console.warn(err); toast(!navigator.onLine || /fetch|import|network|load failed/i.test(err.message) ? "Couldn't get the cutter. Check your connection and try again." : "Couldn't cut that one out. It's still round."); }
    }
    if (job !== mine) return;
    job = null; if (sheet === me && e.kind === 'photo') drawPhoto();
  }
  w.querySelectorAll('.kind').forEach(b => b.onclick = ev => { ev.preventDefault(); if (b.dataset.k === 'photo') { if (round || cut) pickKind('photo'); else $('#file').click(); } else pickKind(b.dataset.k); });
  $('#file').onchange = async () => {
    const f = $('#file').files[0]; if (!f) return; $('#file').value = '';
    try { const o = await fitImage(f, 1200, 'image/jpeg'), r = await squareCrop(o); orig = o; round = r; }
    catch (err) { console.warn(err); toast("Couldn't open that photo. Try a JPEG or PNG."); return; }
    if (job) { job.stop(); job = null; } cut = null; useCut = false;
    pickKind('photo');
  };
  if (e.kind === 'photo') drawPhoto();
  showMg();
  showDay();
  $('#time').oninput = () => { picked = true; on('[data-ago]', null); showDay(); };
  w.querySelectorAll('[data-ago]').forEach(b => b.onclick = ev => { ev.preventDefault(); ago = +b.dataset.ago; picked = false; $('#time').value = hhmm(new Date(Date.now() - ago * 6e4)); on('[data-ago]', b); showDay(); });
  w.querySelectorAll('[data-where]').forEach(b => b.onclick = ev => { ev.preventDefault(); $('#where').value = b.dataset.where; });
  let saving = false;
  if ($('#del')) { const del = $('#del'); del.onclick = async () => { if (!del.dataset.armed) { del.dataset.armed = 1; del.textContent = 'Tap again to delete'; setTimeout(() => { delete del.dataset.armed; del.textContent = 'Delete'; }, 5000); return; }
    if (saving) return; saving = true;
    try { await delCup(e.id); } catch (err) { console.warn(err); saving = false; toast("Couldn't remove that one. Try again?"); return; }
    await close(); render(); refocus(); toast('Cup removed'); }; }
  $('#save').onclick = async () => {
    if (saving) return;
    if (job) { toast('Still cutting out your cup. Give it a moment, or cancel.'); return; }
    saving = true; warmSound();
    const photo = current(), { at } = whenAt();
    const rec = { id: e.id, kind: e.kind === 'photo' && !photo ? (PREF.last || 'latte') : e.kind, at, where: $('#where').value.trim(), note: $('#note').value.trim(), strength: e.strength || 'regular' };
    rec.mg = mgOf(rec);
    if (rec.kind === 'photo') { rec.photo = photo; rec.cut = !!(useCut && cut); if (rec.cut && round) rec.round = round; }   // the round one stays too, so a cut-out can go back
    try { await putCup(rec); } catch (err) { console.warn(err); saving = false; toast("Couldn't save that cup. This device may be out of space."); return; }
    if (rec.kind !== 'photo') { PREF.last = rec.kind; savePref(); }
    await close();
    if (edit) { render(); refocus(); return; }
    sfx();
    if (dkey(rec.at) === todayKey()) { justAdded = rec.id; if (location.hash !== '#/today') history.pushState(null, '', '#/today'); }
    render(); refocus(); toast(dkey(rec.at) === todayKey() || dayKey ? `${kindName(rec)} stamped` : `${kindName(rec)} stamped on ${fmtDay(new Date(rec.at), { weekday: 'long' })}`);
  };
}
const refocus = () => $app.querySelector('#log, #add')?.focus({ preventScroll: true });

// ---------------- images ----------------
const loadImg = blob => new Promise((res, rej) => { const im = new Image(), u = URL.createObjectURL(blob); im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(u), 3e4); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('not a photo this browser can open')); }; im.src = u; });
const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('no picture came out')), type, q));
async function fitImage(file, max, type) {
  const im = await loadImg(file), s = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s));
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // see-through PNGs get white behind them, not black
  g.drawImage(im, 0, 0, c.width, c.height);
  return toBlob(c, type, .88);
}
async function squareCrop(blob) {
  const im = await loadImg(blob), s = Math.min(im.width, im.height), c = document.createElement('canvas'); c.width = c.height = 480;
  c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 480, 480);
  return toBlob(c, 'image/jpeg', .85);
}
// remove the background on the device (no upload), then trim, clean faint leftovers and size it like the built-in stickers
// The cutter runs in a worker, so the app stays alive while it works, Cancel really stops it, and a failed download can be retried.
const CUTTER = { lib: 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.6.0/+esm', model: 'isnet_quint8', mb: 56 };   // model + engine, downloaded once
const cutterReady = () => PREF.cutter === CUTTER.model;
const cutRun = async (lib, blob, model, tell) => (await import(lib)).removeBackground(blob, { model, output: { format: 'image/png' }, progress: (k, now) => { tell(k, now); } });
function cutter(blob, tell) {
  let stop = () => {}; const got = {};
  const progress = (k, now) => { if (k.startsWith('fetch:')) { got[k] = now; tell(Object.values(got).reduce((a, b) => a + b, 0) / 1e6); } else tell(null); };
  const done = new Promise((res, rej) => {
    const src = URL.createObjectURL(new Blob([`const run = ${cutRun}; onmessage = async ({ data: d }) => { try { const out = await run(d.lib, d.blob, d.model, (k, now) => postMessage({ k, now })); postMessage({ out }); } catch (e) { postMessage({ err: String(e && e.message || e) }); } };`], { type: 'text/javascript' }));
    const here = () => cutRun(CUTTER.lib, blob, CUTTER.model, progress).then(res, rej);   // no workers here: do it in the page
    let w, heard = false; try { if (typeof OffscreenCanvas === 'undefined') throw 0; w = new Worker(src, { type: 'module' }); } catch (e) { stop = () => rej(new DOMException('cancelled', 'AbortError')); here(); return; }
    const end = fn => v => { w.terminate(); URL.revokeObjectURL(src); fn(v); };
    stop = () => end(rej)(new DOMException('cancelled', 'AbortError'));
    w.onerror = ev => { if (heard) end(rej)(new Error(ev.message || 'the cutter stopped')); else end(here)(); };
    w.onmessage = ({ data: d }) => { heard = true; if (d.k) progress(d.k, d.now); else if (d.out) end(res)(d.out); else end(rej)(new Error(d.err)); };
    w.postMessage({ lib: CUTTER.lib, model: CUTTER.model, blob });
  });
  return { done, stop: () => stop() };
}
// keep the cup (and anything nearly as big), drop stray specks the cutter left behind
function dropSpecks(px, W, H) {
  const seen = new Int32Array(W * H), sizes = [0], stack = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || !px[i * 4 + 3]) continue;
    const id = sizes.length; let n = 0; seen[i] = id; stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % W; n++;
      for (const q of [x ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < W * H && !seen[q] && px[q * 4 + 3]) { seen[q] = id; stack.push(q); }
    }
    sizes.push(n);
  }
  const keep = Math.max(...sizes) * .04;
  for (let i = 0; i < W * H; i++) if (seen[i] && sizes[seen[i]] < keep) px[i * 4 + 3] = 0;
}
async function trimCut(out) {
  const im = await loadImg(out), c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), px = d.data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 48) px[i] = 0;
  dropSpecks(px, c.width, c.height);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (px[(y * c.width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0 || y1 <= y0) throw new Error('nothing left after cutting');
  g.putImageData(d, 0, 0);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, s = Math.min(1, 520 / Math.max(w, h)), o = document.createElement('canvas');
  o.width = Math.round(w * s); o.height = Math.round(h * s); o.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, o.width, o.height);
  return toBlob(o, 'image/png');
}

// ---------------- poster (PNG) ----------------
async function savePoster(y, m, cs, st) {
  const cut = (t, w) => { if (g.measureText(t).width <= w) return t; while (t && g.measureText(t + '…').width > w) t = t.slice(0, -1); return t.trimEnd() + '…'; };
  const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  await document.fonts.ready;
  g.fillStyle = '#E2553A'; g.fillRect(0, 0, W, H); g.fillStyle = '#F2ECDF'; g.textBaseline = 'top';
  g.font = '900 250px Archivo'; const t = `${cs.length} ${cs.length === 1 ? 'CUP' : 'CUPS'}`; const sx = Math.min(.7, 940 / g.measureText(t).width);
  g.save(); g.scale(sx, 1); g.fillText(t, 70 / sx, 90); g.restore();
  g.font = 'italic 90px "Instrument Serif"'; g.fillText(`in ${MONTHS[m - 1]}.`, 74, 330);
  const cx = 50, cy = 480, cw0 = W - 100, chH = 1260;
  g.fillStyle = '#C4442B'; roundRect(g, cx, cy + 10, cw0, chH, 40); g.fill(); g.fillStyle = '#F7F1E6'; roundRect(g, cx, cy, cw0, chH, 40); g.fill();
  const load = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = src; });
  // more cups, smaller cups: add columns until every one fits above the caption
  const n = cs.length; let cols = n > 60 ? 12 : n > 30 ? 9 : 7; while (Math.ceil(n / cols) * (cw0 - 80) / cols * 1.45 > chH - 240) cols++;
  const cw = (cw0 - 80) / cols, ch = cw * 1.45;
  for (let i = 0; i < n; i++) {
    const e = cs[i], col = i % cols, row = Math.floor(i / cols), x = cx + 40 + col * cw, yb = cy + 40 + (row + 1) * ch;
    if (e.kind === 'photo' && e.photo && !e.cut) { const im = await load(photoUrl(e)); if (!im) continue; const d = cw * .82; g.save(); g.beginPath(); g.arc(x + cw / 2, yb - d / 2, d / 2, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(x + cw / 2, yb - d / 2, d / 2 - 5, 0, 7); g.clip(); g.drawImage(im, x + cw / 2 - d / 2, yb - d, d, d); g.restore(); continue; }
    const src = e.kind === 'photo' ? photoUrl(e) : IMG + (K[e.kind] || K.drip).id + '.png', hf = e.kind === 'photo' ? .82 : (K[e.kind] || K.drip).h;
    const im = await load(src); if (!im) continue;
    let h = ch * .9 * hf, w = h * im.width / im.height; if (w > cw * .98) { w = cw * .98; h = w * im.height / im.width; }
    g.drawImage(im, x + (cw - w) / 2, yb - h, w, h);
  }
  g.fillStyle = '#161616'; g.font = '700 34px Archivo';
  if (st.fav) g.fillText(cut(`Your usual: ${st.fav[0]} × ${st.fav[1]}`, cw0 - 80), cx + 40, cy + chH - 150);
  g.font = '500 30px Archivo'; g.fillText(cut(`${st.days} ${st.days === 1 ? 'day' : 'days'} with coffee${st.place ? ' · mostly at ' + st.place[0] : ''}`, cw0 - 80), cx + 40, cy + chH - 100);
  g.fillStyle = '#F2ECDF'; g.font = '800 26px Archivo'; g.textAlign = 'right'; g.fillText('CUPS', W - 70, H - 90);
  const png = await toBlob(cv, 'image/png'), name = `cups-${y}-${String(m).padStart(2, '0')}.png`;
  // on a phone the share sheet is the way into Photos; everywhere else it's a download
  const file = new File([png], name, { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(png); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast('Poster saved');
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---------------- demo data (?demo=1): a believable month and a half ----------------
async function seedDemo(keepReal) {
  // the sample button keeps cups the visitor already stamped; ?demo=1 starts over, but only in its own database
  await tx('readwrite', st => { if (keepReal) CUPS.filter(isSample).forEach(e => st.delete(e.id)); else st.clear(); });
  let s = 11; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth() - 1, 8);
  const places = ['Home', 'Home', 'Home', 'The corner café', 'Office kitchen', 'Blue door bakery'];
  const notes = ['', '', '', 'Perfect.', 'A little burnt.', 'Needed this.', 'Too sweet, still finished it.', 'Best one this week.', ''];
  const recs = [];
  for (let d = new Date(start); d <= now; d.setDate(d.getDate() + 1)) {
    const wk = d.getDay() === 0 || d.getDay() === 6, n = R() < .07 ? 0 : wk ? 1 + (R() < .5 ? 1 : 0) : 1 + Math.floor(R() * 3.2);
    for (let j = 0; j < n; j++) {
      const at = new Date(d); at.setHours(7 + j * 3 + Math.floor(R() * 2), Math.floor(R() * 60), 0, 0);
      if (at > now) continue;
      const kind = j === 0 ? (wk ? 'pourover' : R() < .6 ? 'latte' : 'flatwhite') : pick(R, j === 2 ? ['coldbrew', 'icedlatte', 'togo', 'americano'] : ['cortado', 'espresso', 'americano', 'drip', 'cappuccino', 'togo', 'matcha', 'mocha', 'olla']);
      recs.push({ id: 'd' + at.getTime().toString(36) + j, kind, at: at.getTime(), where: j === 0 ? (wk ? 'Home' : pick(R, places)) : pick(R, places), note: pick(R, notes) });
    }
  }
  // the first thing a visitor sees is today, so it always has a few cups, however early it is
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  if (recs.filter(r => r.at >= day0).length < 3) {
    for (let i = recs.length; i--;) if (recs[i].at >= day0) recs.splice(i, 1);
    const span = Math.min(now - day0, 9 * 36e5);
    [['flatwhite', .9, 'Home', ''], ['cortado', .5, 'The corner café', 'Best one this week.'], ['icedlatte', .1, 'Office kitchen', '']].forEach(([kind, back, where, note], j) => {
      const at = Math.round(now - span * back); recs.push({ id: 'd' + at.toString(36) + j, kind, at, where, note });
    });
  }
  await tx('readwrite', st => { recs.forEach(r => st.put(r)); });
}
const pick = (R, a) => a[Math.floor(R() * a.length)];


// ---------------- friends (Supabase) ----------------
// Local-first: cups are saved on the phone, then copied up when you're signed in. Friends see kind, time and caffeine only.
const SBC = window.CUPS_SUPABASE || {};
const online = () => !DEMO && !!(SBC.url && SBC.anonKey);
let sb = null, ME = null, FRIENDS = null;
async function supa() {
  if (!online()) return null;
  if (!sb) { const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm'); sb = createClient(SBC.url, SBC.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cups.auth' } }); }
  return sb;
}
async function uid() { const c = await supa(); if (!c) return null; const { data } = await c.auth.getSession(); return data.session ? data.session.user.id : null; }
const remote = e => ({ id: e.id, at: new Date(e.at).toISOString(), kind: e.kind, mg: mgOf(e) });
async function pushCup(e) {
  if (isSample(e)) return;
  try { if (!(await uid())) return; const { error } = await sb.from('cups').upsert(remote(e)); if (error) throw error; }
  catch (err) { (PREF.outbox ||= []).push({ op: 'put', id: e.id }); savePref(); }
}
async function unpushCup(id) {
  try { if (!(await uid())) return; const { error } = await sb.from('cups').delete().eq('id', id); if (error) throw error; }
  catch (err) { (PREF.outbox ||= []).push({ op: 'del', id }); savePref(); }
}
// copy everything up (first sign-in) and replay anything that failed while offline
async function syncAll() {
  if (!(await uid())) return;
  const mine = CUPS.filter(e => !isSample(e));   // sample cups never leave the phone
  for (let i = 0; i < mine.length; i += 200) { const { error } = await sb.from('cups').upsert(mine.slice(i, i + 200).map(remote)); if (error) return; }
  const dels = (PREF.outbox || []).filter(o => o.op === 'del').map(o => o.id);
  if (dels.length) await sb.from('cups').delete().in('id', dels);
  PREF.outbox = []; savePref();
}
async function loadMe() { const id = await uid(); if (!id) { ME = null; return null; } const { data } = await sb.from('profiles').select('*').eq('id', id).single(); ME = data; return ME; }
async function loadFriends() {
  const id = await uid(); if (!id) return [];
  const { data: fr } = await sb.from('friendships').select('friend_id').eq('user_id', id);
  const ids = (fr || []).map(f => f.friend_id); if (!ids.length) return (FRIENDS = []);
  const since = new Date(); since.setDate(since.getDate() - 40); since.setHours(0, 0, 0, 0);
  const [{ data: ps }, { data: cs }] = await Promise.all([sb.from('profiles').select('id,name').in('id', ids), sb.from('cups').select('user_id,at,kind,mg').in('user_id', ids).gte('at', since.toISOString()).order('at')]);
  return (FRIENDS = (ps || []).map(p => ({ ...p, cups: (cs || []).filter(c => c.user_id === p.id).map(c => ({ ...c, at: Date.parse(c.at), id: p.id + c.at })) })));
}
const friendStreak = cups => { const days = new Set(cups.map(c => dkey(c.at))); const d = new Date(); if (!days.has(dkey(d))) d.setDate(d.getDate() - 1); let s = 0; while (days.has(dkey(d))) { s++; d.setDate(d.getDate() - 1); } return s; };
// ?friends=demo: sample friends, for screenshots before the backend exists
const DEMO_FRIENDS = () => { const t = new Date(); const at = (h, m) => { const d = new Date(t); d.setHours(h, m, 0, 0); return d.getTime(); };
  return [{ id: 'f1', name: 'Mara', cups: [{ kind: 'flatwhite', at: at(7, 10), mg: 130 }, { kind: 'cortado', at: at(11, 5), mg: 126 }, { kind: 'coldbrew', at: at(15, 40), mg: 200 }], streak: 23 },
          { id: 'f2', name: 'Theo', cups: [{ kind: 'matcha', at: at(9, 0), mg: 70 }], streak: 4 },
          { id: 'f3', name: 'Jo', cups: [{ kind: 'espresso', at: at(6, 45), mg: 63 }, { kind: 'espresso', at: at(8, 20), mg: 63 }, { kind: 'drip', at: at(10, 0), mg: 145 }, { kind: 'togo', at: at(13, 30), mg: 190 }, { kind: 'americano', at: at(16, 0), mg: 126 }], streak: 61 },
          { id: 'f4', name: 'Sam', cups: [], streak: 0 }]; };

screens.friends = arg => {
  const demo = !online() && (arg === 'sample' || CUPS.some(isSample)) || new URLSearchParams(location.search).get('friends') === 'demo';
  const head = `<div class="top label on-tomato">${arg === 'sample' ? `<a href="#/friends">${ICON.back} Friends</a>` : '<span>Friends</span>'}<span>${demo ? 'sample friends' : ''}</span></div>`;
  if (!online() && !demo) return { bg: 'var(--tomato)', html: `${head}
    <div class="scroll" style="padding-bottom:20px"><div style="padding:10px 20px 18px" class="on-tomato"><div class="disp" style="font-size:min(78px, 22vw)">Coffee<br>friends</div><div class="serif" style="font-size:24px;margin-top:6px">see who's on cup three.</div></div>
    <div class="card"><span class="hole"></span><div class="disp" style="font-size:26px">Opening soon</div><p style="font-size:14px;line-height:1.5;margin-top:10px">One day your friends' cups will show up here next to yours: how many, how strong, and who's ahead. For now it's just you, and every cup stays on this device.</p><a class="btn red" href="#/friends/sample" style="margin-top:14px">Try sample friends</a></div></div>${tabs('friends')}` };
  return { bg: 'var(--tomato)', html: `${head}<div class="scroll" id="fr" style="padding-bottom:20px"><div style="padding:10px 20px 18px" class="on-tomato"><div class="disp" style="font-size:min(78px, 22vw)">Coffee<br>friends</div><div class="serif" style="font-size:24px;margin-top:6px">see who's on cup three.</div></div><div id="frbody"><div class="card"><span class="serif mute" style="font-size:18px">Pouring…</span></div></div></div>${tabs('friends')}`,
    async mount(el) {
      const body = el.querySelector('#frbody');
      if (demo) { ME = { name: 'You', code: 'K7Q2XD', widget_key: '00000000-demo-key' }; return drawFriends(body, DEMO_FRIENDS(), true); }
      if (!(await uid())) return drawSignIn(body);
      await loadMe(); syncAll(); const list = await loadFriends();
      drawFriends(body, list.map(f => ({ ...f, cups: f.cups.filter(c => dkey(c.at) === todayKey()), streak: friendStreak(f.cups) })), false);
    } };
};
function drawSignIn(body, email) {
  body.innerHTML = `<div class="card"><span class="hole"></span><div class="disp" style="font-size:26px">${email ? 'Check your email' : 'Sign in'}</div>
    <p style="font-size:13px;line-height:1.5;margin-top:8px" class="mute">${email ? `We sent a 6-digit code to <b>${esc(email)}</b>.` : `No password. We email you a 6-digit code. Friends see your cups and caffeine, never your photos, places or notes.`}</p>
    <label class="field"><div class="label">${email ? 'Code' : 'Email'}</div><input id="in" ${email ? 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456"' : 'type="email" autocomplete="email" placeholder="you@example.com"'}></label>
    <div id="err" style="color:var(--tomatoT);font-size:12px;min-height:16px;margin-top:6px"></div>
    <button class="btn red" id="go" style="margin-top:6px">${email ? 'Sign in' : 'Email me a code'}</button>${email ? '<button class="label" id="back" style="margin-top:12px;text-decoration:underline">Use a different email</button>' : ''}</div>`;
  const go = body.querySelector('#go'), inp = body.querySelector('#in'), err = body.querySelector('#err');
  go.onclick = async () => {
    const v = inp.value.trim(); if (!v) return; go.disabled = true; err.textContent = '';
    try {
      if (!email) { const { error } = await sb.auth.signInWithOtp({ email: v, options: { shouldCreateUser: true } }); if (error) throw error; drawSignIn(body, v); }
      else { const { error } = await sb.auth.verifyOtp({ email, token: v, type: 'email' }); if (error) throw error; toast('Signed in'); render(); }
    } catch (e) { err.textContent = e.message || 'Something went wrong'; go.disabled = false; }
  };
  const back = body.querySelector('#back'); if (back) back.onclick = () => drawSignIn(body);
}
function drawFriends(body, list, demo) {
  const mine = onDay(todayKey()), myMg = mgDay(mine);
  const row = (name, cups, mg, streak, you, id) => `<div class="card friend ${you ? 'you' : ''}" style="margin-top:12px"><span class="hole"></span>
    <div class="hd"><span class="disp" style="font-size:26px">${esc(name)}${you && name !== 'You' ? ' <span class="serif" style="font-size:16px;text-transform:none">(you)</span>' : ''}</span><span class="label mute">${streak > 1 ? `<span class="streak">${streak}-day streak</span>` : ''}${cups.length} ${cups.length === 1 ? 'cup' : 'cups'}</span></div>
    <div class="frcups">${cups.length ? cups.map(c => `<span style="transform:rotate(${tilt(String(c.at))}deg)">${cupPic({ kind: K[c.kind] ? c.kind : 'drip', id: c.at }, 46)}</span>`).join('') : `<span class="serif mute" style="font-size:16px">no coffee yet today</span>`}</div>
    ${meter(mg).replace('class="meter', 'class="meter ink')}
    ${!you && !demo ? `<button class="label unf" data-id="${id}" style="margin-top:8px;color:var(--mute)">Unfriend</button>` : ''}</div>`;
  const ranked = list.map(f => ({ ...f, mg: f.cups.reduce((a, c) => a + (c.mg || 0), 0) })).sort((a, b) => b.mg - a.mg);
  body.innerHTML = `
    ${row(ME.name, mine, myMg, streakNow(), true)}
    ${ranked.map(f => row(f.name, f.cups, f.mg, f.streak || 0, false, f.id)).join('') || `<div class="card" style="margin-top:12px"><span class="serif mute" style="font-size:18px">No friends yet. Send them your code.</span></div>`}
    <div class="card" style="margin-top:12px"><div class="label">Your invite code</div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px"><span class="disp code" style="font-size:44px;letter-spacing:.06em">${esc(ME.code)}</span><button class="chip" id="copy">Copy</button></div>
      <label class="field"><div class="label">Add a friend by their code</div><input id="fcode" maxlength="6" placeholder="ABC123" style="text-transform:uppercase;letter-spacing:.1em"></label>
      <div id="ferr" style="color:var(--tomatoT);font-size:12px;min-height:16px;margin-top:6px"></div>
      <button class="btn" id="add">Add friend</button></div>
    <div class="card" style="margin-top:12px"><div class="label">Your name</div><label class="field" style="margin-top:6px"><input id="nm" value="${esc(ME.name)}" maxlength="40"></label>
      <div class="label" style="margin-top:14px">Widget key</div><p class="mute" style="font-size:12px;line-height:1.45;margin-top:4px">Paste this into the Cups widget so it can show you and your friends. Keep it to yourself.</p>
      <div style="display:flex;gap:8px;align-items:center;margin-top:6px"><code style="font-size:10px;flex:1;word-break:break-all">${esc(ME.widget_key)}</code><button class="chip" id="wk">Copy</button></div>
      ${demo ? '' : '<button class="label" id="out" style="margin-top:14px;text-decoration:underline">Sign out</button>'}</div>`;
  const $ = s => body.querySelector(s);
  $('#copy').onclick = () => { navigator.clipboard?.writeText(ME.code); toast('Code copied'); };
  $('#wk').onclick = () => { navigator.clipboard?.writeText(ME.widget_key); toast('Widget key copied'); };
  if (demo) { $('#add').onclick = () => toast('Just a sample for now'); return; }
  $('#add').onclick = async () => { const v = $('#fcode').value.trim(); if (!v) return; $('#ferr').textContent = ''; const { data, error } = await sb.rpc('add_friend', { friend_code: v }); if (error) { $('#ferr').textContent = error.message; return; } toast(`${data.name} added`); render(); };
  $('#nm').onchange = async () => { const v = $('#nm').value.trim(); if (!v) return; await sb.from('profiles').update({ name: v }).eq('id', ME.id); toast('Name saved'); };
  $('#out').onclick = async () => { await sb.auth.signOut(); ME = null; render(); };
  body.querySelectorAll('.unf').forEach(b => b.onclick = async () => { if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again to unfriend'; return; } await sb.rpc('remove_friend', { friend: b.dataset.id }); render(); });
}

// ---------------- router ----------------
let shownDay = null;
function render() {
  let [route, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (!screens[route]) { history.replaceState(null, '', '#/today'); route = 'today'; }
  // a mistyped day or month falls back to the current one
  if (arg && (route === 'day' ? !isDay(arg) : (route === 'cal' || route === 'month') && !isMonth(arg))) { history.replaceState(null, '', '#/' + route); arg = ''; }
  if (sheet) sheet.gone();
  shownDay = todayKey();
  const sc = route === 'day' ? screens.day(arg || shownDay) : screens[route](arg);
  [...$app.children].forEach(c => { if (!c.classList.contains('toast')) c.remove(); });
  $app.insertAdjacentHTML('afterbegin', `<section class="scr" style="background:${sc.bg}">${sc.html}</section>`);
  $app.style.background = sc.bg;
  document.querySelector('meta[name=theme-color]').content = sc.bg.includes('cream') ? '#F2ECDF' : '#E2553A';
  if (sc.mount) sc.mount($app.firstElementChild);
}
addEventListener('hashchange', render);
// left open past midnight (or reopened the next morning): turn to the new day's card
const newDay = () => { if (shownDay && !document.hidden && !sheet && shownDay !== todayKey() && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) render(); };
document.addEventListener('visibilitychange', newDay); addEventListener('pageshow', newDay); addEventListener('focus', newDay); setInterval(newDay, 2e4);
(async () => {
  await openStore();
  try { if (DEMO) await seedDemo(); await loadAll(); }
  catch (err) { console.warn(err); if (!MEM) { MEM = new Map(); CUPS = []; } }
  render();
  if (online()) uid().then(u => u && syncAll()).catch(() => {});
})();
})();
