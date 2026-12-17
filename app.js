// Recall: a free, no-account flashcard app with spaced repetition and blank-page testing.
// Decks live in /decks as JSON (listed per topic in topics.json) or get imported locally by pasting.
// Progress is saved in this browser's localStorage. Back up and Restore on the home screen move it between devices.

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const DAY = 86400000;
// Scheduling follows the studies listed in RESEARCH.md. No made-up intervals.

const store = {
  get(k, d) { try { const v = localStorage.getItem('recall:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('recall:' + k, JSON.stringify(v)); } catch { saveFailed(); } },
  del(k) { try { localStorage.removeItem('recall:' + k); } catch {} },
};
// Never lose progress silently: say so once if the browser refuses to save.
function saveFailed() {
  if (document.getElementById('saveFail')) return;
  document.body.insertAdjacentHTML('afterbegin', '<p id="saveFail" class="alert" role="alert">This browser isn\'t saving your progress (storage is full or blocked). Back up progress from the home screen before you close this tab.</p>');
}

// Coach hooks (coach.js) and screen helpers.
function ev(type, extra) { const e = store.get('coach:ev', []); e.push({ at: Date.now(), type, ...extra }); store.set('coach:ev', e.slice(-300)); }
function coachSee(c) { window.__coachCtx = c; if (window.Coach) Coach.see(c); }
const light = (what, ...a) => { if (window.Aura) Aura[what](...a); }; // aura.js reactions
// Touch screens: the keyboard only comes up by itself if you typed on the last card. Answering out loud keeps the card in view.
const touch = matchMedia('(hover: none) and (pointer: coarse)');
let typedLast = false;
const focusAnswer = el => { if (!touch.matches || typedLast) el.focus({ preventScroll: true }); };
// While the phone keyboard is open, study screens shrink to the space above it.
if (window.visualViewport) visualViewport.addEventListener('resize', () => {
  const kb = touch.matches && innerHeight - visualViewport.height > 140;
  document.documentElement.classList.toggle('kb', kb); document.documentElement.style.setProperty('--vvh', visualViewport.height + 'px');
});
document.addEventListener('touchstart', () => {}, { passive: true }); // iPhone Safari only shows :active presses if someone is listening
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let firstView = true;
function setView(v) {
  if (here !== null) scrolls[here] = scrollY; here = location.hash;
  app.dataset.view = v; document.onkeydown = null; window.scrollTo(0, 0);
  // Move focus to the new screen's heading so keyboard and screen-reader users land on it.
  const skip = firstView; firstView = false;
  if (!skip && ['home', 'topic', 'deck', 'done', 'import'].includes(v)) requestAnimationFrame(() => {
    const h = app.querySelector('h1'); if (h && !app.contains(document.activeElement)) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  });
}
// Browser Back and Forward move between screens. Study sessions share one '#study' entry.
let skipPop = false;
function nav(hash) {
  const cur = location.hash;
  if ((cur || '#') === (hash || '#')) return;
  if (cur === '#study' && history.state && (history.state.prev || '#') === (hash || '#')) { skipPop = true; history.back(); return; }
  history.pushState({ prev: cur }, '', hash || location.pathname + location.search);
}
function route() {
  const m = location.hash.match(/^#(t|d)\/(.+)$/), id = m && decodeURIComponent(m[2]);
  const t = m && m[1] === 't' && topics.find(x => x.id === id), d = m && m[1] === 'd' && decks.find(x => x.id === id);
  // Browser Back and Forward get the same grow and shrink: the deeper of the two screens names the tile.
  const was = (here || '').match(/^#(t|d)\/(.+)$/), depth = x => x ? (x[1] === 'd' ? 2 : 1) : 0, up = depth(was) > depth(m);
  const tile = up ? was : m, key = tile && `${tile[1]}:${decodeURIComponent(tile[2])}`;
  morph(key, () => { if (t) topicView(t); else if (d) deckView(d); else { if (location.hash) history.replaceState(null, '', location.pathname + location.search); home(); } }, up);
}
addEventListener('popstate', () => { if (skipPop) { skipPop = false; return; } route(); });
// Rows that act as buttons answer to Enter and Space, like real buttons.
function pressable(el, go) { el.onclick = go; el.onkeydown = e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } }; }
// Numbers roll like an odometer, from what this screen last showed to what's true now.
const rolled = {};
function countUp(el) {
  const to = el.dataset.count + (el.dataset.suffix || ''), k = location.hash + app.dataset.view + [...app.querySelectorAll('[data-count]')].indexOf(el), from = rolled[k] ?? '0';
  rolled[k] = el.dataset.count;
  if (from === el.dataset.count || reduceMotion()) { el.textContent = to; return; }
  const n = el.dataset.count.length, f = from.padStart(n, '0').slice(-n);
  el.innerHTML = `<span class="roll" role="img" aria-label="${to}">${[...el.dataset.count].map((d, i) => `<span class="reel" style="--from:${f[i]};--to:${d};--i:${i}"><i>${d}</i><span>${'0123456789'.split('').map(x => `<b>${x}</b>`).join('')}</span></span>`).join('')}${el.dataset.suffix || ''}</span>`;
  setTimeout(() => { if (el.isConnected) el.textContent = to; }, 560);
}
// The tile you tap grows into the next screen. Both sides carry the same data-vt; without support it just renders.
const scrolls = {}; let here = null;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
function morph(key, render, up) {
  const find = () => [...app.querySelectorAll('[data-vt]')].find(e => e.dataset.vt === key);
  const draw = () => { render(); if (up) window.scrollTo(0, scrolls[location.hash] || 0); };
  const from = document.startViewTransition && !reduceMotion() && !document.hidden && find();
  if (!from) return draw();
  from.style.viewTransitionName = 'grow';
  const vt = document.startViewTransition(() => {
    from.style.viewTransitionName = ''; draw();
    const to = find(); if (!to) return;
    to.style.viewTransitionName = 'grow'; vt.finished.finally(() => { to.style.viewTransitionName = ''; });
  });
  vt.ready.catch(() => {}); vt.finished.catch(() => {});
}

let decks = [];  // every deck: {id, title, cards, source, topic}
let topics = []; // {id, title, kind, exam, decks:[deck]}

async function loadDecks() {
  decks = []; topics = [];
  let list = [];
  try { list = await (await fetch('topics.json', { cache: 'no-store' })).json(); } catch {}
  for (const t of list) {
    const topic = { id: t.id, title: t.title, kind: t.kind || 'Personal', exam: t.exam || null, decks: [] };
    for (const file of t.decks || []) {
      try {
        const d = await (await fetch('decks/' + file, { cache: 'no-store' })).json();
        const deck = { id: file.replace(/\.json$/, ''), title: d.title, cards: d.cards, source: 'repo', topic };
        topic.decks.push(deck); decks.push(deck); migrate(deck);
      } catch {}
    }
    topics.push(topic);
  }
  const byName = {};
  for (const d of store.get('localDecks', [])) {
    const name = d.topic || 'Imported';
    let topic = topics.find(t => t.title === name) || byName[name];
    if (!topic) { topic = byName[name] = { id: 'local-' + name.toLowerCase().replace(/\W+/g, '-'), title: name, kind: 'Personal', exam: null, decks: [] }; topics.push(topic); }
    const deck = { ...d, source: 'local', topic }; topic.decks.push(deck); decks.push(deck); migrate(deck);
  }
}

// ---------- scheduling (see RESEARCH.md) ----------
// Successive relearning (Rawson & Dunlosky 2011): recall each card correctly 3 times in its first session,
// then 1 time in each later session. Never drop a card after one correct recall (Karpicke & Roediger 2008).
// Gap between sessions scales with time left before the exam (Cepeda et al. 2008): about 30% of the time left
// at a 1-week horizon, falling to about 7.5% at a 1-year horizon (midpoints of the reported 20-40% and 5-10%).
// Progress is stored per card, not per position, so adding, removing or reordering cards in a deck file never moves
// your history onto a different card. A card's id is its front plus its picture; changing the back keeps progress.
function hash(t) { let a = 5381, b = 52711; for (const ch of t) { const c = ch.codePointAt(0); a = (a * 33) ^ c; b = (b * 31) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
function cardIds(deck) {
  if (deck._ids && deck._ids.length === deck.cards.length) return deck._ids;
  const n = {};
  return (deck._ids = deck.cards.map(c => { const h = hash(c.front + '|' + (c.image || (c.wiki || []).join('|') || c.commons || '')); n[h] = (n[h] || 0) + 1; return n[h] > 1 ? h + '-' + n[h] : h; }));
}
const cid = (deck, i) => cardIds(deck)[i];
// One-time move from the old position-based format. The old record is kept under srs-v1 as a fallback.
function migrate(deck) {
  const raw = store.get('srs:' + deck.id, null);
  if (raw && raw.v !== 2) {
    store.set('srs-v1:' + deck.id, raw);
    const c = {}; deck.cards.forEach((_, i) => { if (raw[i]) c[cid(deck, i)] = raw[i]; });
    store.set('srs:' + deck.id, { v: 2, c });
  }
  if (store.get('cards-v2:' + deck.id, false)) return;
  deck.cards.forEach((_, i) => ['elab', 'pick'].forEach(k => {
    const old = store.get(k + ':' + deck.id + ':' + i, null);
    if (old !== null) { store.set(k + ':' + deck.id + ':' + cid(deck, i), old); store.del(k + ':' + deck.id + ':' + i); }
  }));
  store.set('cards-v2:' + deck.id, true);
}
// Callers still work by position; these two translate to and from card ids.
function srs(deck) { const c = (store.get('srs:' + deck.id, null) || {}).c || {}, out = {}; deck.cards.forEach((_, i) => { const r = c[cid(deck, i)]; if (r) out[i] = r; }); return out; }
function saveSrs(deck, s) { const c = { ...((store.get('srs:' + deck.id, null) || {}).c || {}) }; deck.cards.forEach((_, i) => { if (s[i]) c[cid(deck, i)] = s[i]; else delete c[cid(deck, i)]; }); store.set('srs:' + deck.id, { v: 2, c }); }
function examStr(topic) { const v = store.get('exam:' + topic.id, undefined); return v === undefined ? topic.exam : v; }
// Everything is planned in whole local calendar days: 0 = today, 1 = tomorrow, negative = past.
function dayStart(offset = 0) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d.getTime(); }
function examIn(topic) { const v = topic ? examStr(topic) : null; return v ? Math.round((new Date(v + 'T00:00:00').getTime() - dayStart()) / DAY) : null; }
const isPast = topic => { const d = examIn(topic); return d !== null && d < 0; };
const isDue = c => !c || !c.due || c.due < dayStart(1); // due any time today counts as due now
function learnedCount(deck) { const s = srs(deck); return deck.cards.filter((_, i) => s[i] && s[i].sessions > 0).length; }
function dueCount(deck) {
  const s = srs(deck);
  return deck.cards.filter((_, i) => isDue(s[i])).length;
}
function gapRatio(daysLeft) {
  const d = Math.min(365, Math.max(7, daysLeft));
  const t = (Math.log(d) - Math.log(7)) / (Math.log(365) - Math.log(7)); // log-linear between the two reported points
  return 0.30 + t * (0.075 - 0.30);
}
function nextDue(deck) {
  const left = examIn(deck.topic);
  if (left === 0) return dayStart(); // exam today: keep cards available for another pass before it
  const horizon = left !== null && left > 0 ? left : 30; // no exam ahead: plan for retention a month out
  let gap = Math.max(1, Math.round(gapRatio(horizon) * horizon));
  if (left !== null && left > 0 && gap > left - 1) gap = Math.max(1, left - 1); // last relearning the day before
  return dayStart(gap);
}
function criterion(deck, i) { const c = srs(deck)[i]; return c && c.sessions > 0 ? 1 : 3; }
function finishCard(deck, i) {
  const s = srs(deck); const c = s[i] || { sessions: 0 };
  c.sessions = (c.sessions || 0) + 1; c.due = nextDue(deck); c.last = Date.now();
  s[i] = c; saveSrs(deck, s);
}
function markMissed(deck, i) { const s = srs(deck); const c = s[i] || { sessions: 0 }; c.due = dayStart(); s[i] = c; saveSrs(deck, s); }

// ---------- helpers ----------
const esc = t => String(t ?? '').replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function parts(text) {
  const rows = String(text).split('\n').map(l => l.match(/^([A-Za-z][A-Za-z /]{1,40}):\s*(.+)$/)).filter(Boolean);
  return rows.length >= 2 ? rows.map(m => ({ label: m[1], value: m[2] })) : null;
}
function judgeHTML(answer) {
  const p = parts(answer);
  if (!p) return { html: `<div class="back">${esc(answer)}</div>`, multi: false };
  const extra = String(answer).split('\n').filter(l => !/^([A-Za-z][A-Za-z /]{1,40}):\s*(.+)$/.test(l) && l.trim());
  return { multi: true, html: `<div class="back"><p class="hint">Check off only the parts you actually had. It counts as right only if you had every part.</p>` +
    p.map((x, k) => `<label class="part"><input type="checkbox" data-part="${k}"> <span><b>${esc(x.label)}:</b> ${esc(x.value)}</span></label>`).join('') +
    extra.map(l => `<p class="hint">${esc(l)}</p>`).join('') + '</div>' };
}
// Elaboration (Pressley et al. 1988; Rogers, Kuiper & Kirker 1977): explain why it's true or tie it to your own life.
// Asked when a card is new or was just missed; your note comes back on later reveals.
function elabHTML(deck, i, ask) {
  const saved = store.get('elab:' + deck.id + ':' + cid(deck, i), '');
  if (!ask && !saved) return '';
  if (!ask) return `<div class="elab"><p class="lbl">Your connection</p><p>${esc(saved)}</p></div>`;
  return `<div class="elab"><label for="elab"><b>Make it stick:</b> why is this true, or what does it connect to in your own life?</label>
    <textarea id="elab" placeholder="One line in your own words (optional)">${esc(saved)}</textarea></div>`;
}
function wireElab(deck, i) { const t = document.getElementById('elab'); if (t) t.oninput = () => store.set('elab:' + deck.id + ':' + cid(deck, i), t.value.trim()); }
function crumb(t) { $('#crumb').textContent = t || ''; document.title = t ? t + ' · Recall' : 'Recall'; }
function sides(deck, i, flip) {
  const c = deck.cards[i];
  const pic = (c.image || c.wiki || c.commons) ? art(deck, i) : '';
  return flip ? { q: c.back, a: c.front, img: '', aImg: pic } : { q: c.front, a: c.back, img: pic, aImg: '' };
}

// ---------- artwork images ----------
// A card can carry "image": URL, or "wiki": [Wikipedia titles]. Wiki images load live from Wikipedia;
// if the first one is the wrong view, "Next image" cycles through that article's pictures and remembers the pick.
const mediaCache = {};
function art(deck, i) {
  const c = deck.cards[i];
  const q = encodeURIComponent((c.search || '') + ' artwork');
  return `<figure class="art" data-deck="${esc(deck.id)}" data-i="${i}"><img alt="Artwork to identify" referrerpolicy="no-referrer">
    <figcaption>${(c.wiki || c.commons) ? '<button class="link" data-next>Wrong image? Next</button> · ' : ''}<a href="https://www.google.com/search?tbm=isch&q=${q}" target="_blank" rel="noopener">Search images</a></figcaption></figure>`;
}
// Image sources, tried in order: Wikimedia Commons file search (best for a specific view), the Wikipedia
// article's images, then a Wikipedia search. All are public APIs that allow browser requests (origin=*).
async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw 0; return r.json(); }
const big = s => s && !/\.svg/i.test(s) && !/icon|logo|map|flag|symbol|location/i.test(s);
async function fromCommons(q) {
  const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url|mime&iiurlwidth=1200&gsrsearch=' + encodeURIComponent(q);
  const j = await getJSON(u); const pages = Object.values((j.query || {}).pages || {}).sort((a, b) => a.index - b.index);
  return pages.map(p => p.imageinfo && p.imageinfo[0]).filter(i => i && /jpeg|png/.test(i.mime)).map(i => i.thumburl || i.url).filter(big);
}
async function fromArticle(t) {
  const j = await getJSON('https://en.wikipedia.org/api/rest_v1/page/media-list/' + encodeURIComponent(t));
  return (j.items || []).filter(it => it.type === 'image' && it.srcset && it.srcset.length)
    .map(it => { let s = it.srcset[it.srcset.length - 1].src; return s.startsWith('//') ? 'https:' + s : s; }).filter(big);
}
async function fromSearch(q) {
  const u = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=3&prop=pageimages&piprop=original&gsrsearch=' + encodeURIComponent(q);
  const j = await getJSON(u); return Object.values((j.query || {}).pages || {}).sort((a, b) => a.index - b.index).map(p => p.original && p.original.source).filter(big);
}
async function mediaList(c) {
  const k = 'v2|' + (c.commons || '') + '|' + (c.wiki || []).join('|');
  if (mediaCache[k]) return mediaCache[k];
  const saved = store.get('media:' + k, null);
  if (saved && saved.length) return (mediaCache[k] = saved);
  let out = [];
  if (c.commons) { try { out.push(...await fromCommons(c.commons)); } catch {} }
  for (const t of c.wiki || []) { try { out.push(...await fromArticle(t)); } catch {} }
  if (!out.length && c.search) { try { out.push(...await fromSearch(c.search)); } catch {} }
  out = [...new Set(out)];
  if (out.length) store.set('media:' + k, out);
  return (mediaCache[k] = out);
}
async function hydrate(fig) {
  const deck = decks.find(d => d.id === fig.dataset.deck); if (!deck) return;
  const i = +fig.dataset.i, c = deck.cards[i], img = fig.querySelector('img');
  const none = () => { img.remove(); fig.querySelector('[data-next]')?.remove(); fig.insertAdjacentHTML('afterbegin', '<p class="hint">No picture found. Use Search images.</p>'); };
  img.onclick = () => fig.classList.toggle('zoom'); // after the answer shows the picture shrinks; a tap brings it back
  if (c.image && !(c.wiki || c.commons)) { img.onerror = none; img.src = c.image; return; }
  const list = c.image ? [c.image, ...(await mediaList(c)).filter(u => u !== c.image)] : await mediaList(c);
  if (!list.length) return none();
  const pick = store.get('pick:' + deck.id + ':' + cid(deck, i), 0) % list.length;
  img.src = list[pick];
  img.onerror = () => { const n = (pick + 1) % list.length; if (n !== pick && !img.dataset.tried) { img.dataset.tried = 1; store.set('pick:' + deck.id + ':' + cid(deck, i), n); img.src = list[n]; } };
  const nb = fig.querySelector('[data-next]');
  if (nb) nb.onclick = e => { e.preventDefault(); store.set('pick:' + deck.id + ':' + cid(deck, i), (pick + 1) % list.length); hydrate(fig); };
}
new MutationObserver(() => {
  document.querySelectorAll('figure.art:not([data-done])').forEach(f => { f.dataset.done = '1'; hydrate(f); });
  document.querySelectorAll('[data-count]:not([data-counted])').forEach(el => { el.dataset.counted = '1'; countUp(el); });
}).observe(document.getElementById('app'), { childList: true, subtree: true });

// ---------- shared pieces ----------
// Topics are tubes, decks are bowls, sessions are tracks. Each is a well holding liquid (drawn by aura.js).
// data-lit marks the few that carry the living light; the rest hold still, quiet liquid.
const ICONS = {
  go: 'M9 5.5 15.5 12 9 18.5', back: 'M15 5.5 8.5 12 15 18.5', plus: 'M12 5.5v13M5.5 12h13',
  save: 'M12 4.5v10m-4-4 4 4 4-4M5 19h14', load: 'M12 14.5v-10m-4 4 4-4 4 4M5 19h14',
  learn: 'M4.5 12a7.5 7.5 0 0 1 13-5.1L19.5 9M19.5 4.5V9H15M19.5 12a7.5 7.5 0 0 1-13 5.1L4.5 15M4.5 19.5V15H9',
  cram: 'M13 3.5 5.5 13.5H12L11 20.5l7.5-10H12z', test: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4M10 12.5h5M10 16h3',
  cards: 'M8 7.5h11.5v12H8zM4.5 16V4.5H16',
};
// Titles like "Aviation · Final" break after the dot, never before it.
const ttl = t => esc(t).replace(/ · /g, '\u00a0· ');
const ico = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
const lum = (mode, at = '') => `<canvas class="aura" data-aura="${mode}" ${at} aria-hidden="true"></canvas>`;
// The primary action: a raised cap with light escaping around its edge. One per screen.
const keyBtn = (id, label, at = '', cls = '') => `<button class="btn primary key ${cls}" id="${id}" ${at}>${lum('rim')}<span class="cap">${label}</span></button>`;
function vessel(kind, k, learned, total, lit) {
  const v = total ? learned / total : 0;
  return `<span class="${kind}" role="progressbar" aria-label="Cards learned" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${learned}">${lum('level', `data-key="${esc(k)}" data-level="${v}" style="--lv:${v}" ${lit ? 'data-lit' : ''}`)}</span>`;
}
const track = (v, label, now, max) => `<div class="progress" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${now}">${lum('track', `data-key="track" data-level="${v}" style="--lv:${v}" data-lit`)}</div>`;
const backBtn = label => `<button class="round" id="up" aria-label="Back to ${esc(label)}">${ico('back')}</button>`;

// ---------- dashboard ----------
const countdown = d => d === 0 ? 'Exam today' : d === 1 ? 'Exam tomorrow' : d > 1 ? `Exam in ${d} days` : d !== null ? 'Exam passed' : '';
// Mixing helps people tell similar pictures apart; it has not helped with word or term cards (RESEARCH.md #4).
const isVisual = t => { const c = t.decks.flatMap(d => d.cards); return c.filter(x => x.image || x.wiki || x.commons).length >= 2; };
function topicStats(t) {
  const total = t.decks.reduce((n, d) => n + d.cards.length, 0);
  const learned = t.decks.reduce((n, d) => n + learnedCount(d), 0);
  const due = t.decks.reduce((n, d) => n + dueCount(d), 0);
  return { total, learned, due, left: examIn(t) };
}
const topicRefs = t => t.decks.flatMap(refsOf);
// Paused Learn sessions in a topic, newest first: the whole-topic one and any single-deck ones.
function pausedIn(t) {
  return [{ key: 'topic:' + t.id, deck: null }, ...t.decks.map(d => ({ key: d.id, deck: d }))]
    .map(x => ({ ...x, s: savedSession(x.key, false) })).filter(x => x.s && x.s.queue.length).sort((a, b) => (b.s.at || 0) - (a.s.at || 0));
}
// The one thing to study now. Nearest exam first, using the same primary action that topic's own page would offer.
// It only orders what's already there; it schedules nothing. A topic crammed today steps aside for the next one.
function studyNow(live) {
  for (const x of live) {
    const t = x.t, key = 'topic:' + t.id;
    if (x.left === 0) {
      const cr = savedSession(key, true);
      if (!cr && store.get('log', []).some(l => l.cram && l.key === key && l.at >= dayStart())) continue;
      return { x, verb: cr ? 'Resume Cram' : 'Cram all', n: cr ? cr.queue.length : x.total, what: cr ? 'left' : 'cards', go: () => learn(topicRefs(t), false, true, t.title, home, key) };
    }
    const p = pausedIn(t)[0];
    if (p) return { x, verb: 'Resume', n: p.s.queue.length, what: 'left', deck: p.deck, go: () => learn(p.deck ? refsOf(p.deck) : topicRefs(t), false, false, p.deck ? p.deck.title : t.title, home, p.key) };
    if (x.due) return { x, verb: 'Start', n: x.due, what: 'due', go: () => learn(topicRefs(t), false, false, t.title, home, key) };
  }
  return null;
}
// Counts whole days. One turn of the dial is four weeks; the arc shrinks toward the top as the exam gets close.
function dialHTML(nx) {
  const d = nx ? nx.left : null, f = d === null ? 0 : Math.min(1, d / 28), a = f * 2 * Math.PI, C = 2 * Math.PI * 78;
  const ticks = Array.from({ length: 28 }, (_, i) => `<line class="${i % 7 ? '' : 'wk'}" x1="100" x2="100" y1="${i % 7 ? 35 : 33}" y2="${i % 7 ? 38 : 43}" transform="rotate(${i * 360 / 28} 100 100)"/>`).join('');
  const num = d === null ? '—' : d === 0 ? 'Today' : d, unit = d === null ? 'No exam date set' : d === 0 ? '' : d === 1 ? 'day' : 'days';
  return `<${nx ? 'button' : 'div'} class="dial" ${nx ? `id="dial" aria-label="Next exam: ${esc(nx.t.title)}, ${countdown(d).toLowerCase()}"` : ''}>
    <svg viewBox="0 0 200 200" aria-hidden="true"><circle class="groove" cx="100" cy="100" r="78"/><circle class="arc" cx="100" cy="100" r="78" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 100 100)"/>
    ${ticks}${d === null ? '' : `<circle class="dot" cx="${(100 + 78 * Math.sin(a)).toFixed(2)}" cy="${(100 - 78 * Math.cos(a)).toFixed(2)}" r="7"/>`}</svg>
    <span class="dial-in"><b class="${d === 0 ? 'word' : ''}">${num}</b>${unit ? `<span>${unit}</span>` : ''}${nx ? `<small>${ttl(nx.t.title)}</small>` : ''}</span></${nx ? 'button' : 'div'}>`;
}
function gaugesHTML(dueAll, totalAll, last) {
  const log = store.get('log', []).filter(x => x.at > Date.now() - 7 * DAY), mins = log.reduce((n, x) => n + x.mins, 0);
  const days = Array.from({ length: 7 }, (_, i) => { const a = dayStart(i - 6), b = dayStart(i - 5); return log.filter(x => x.at >= a && x.at < b).reduce((n, x) => n + x.mins, 0); });
  const top = Math.max(1, ...days), R = 2 * Math.PI * 40, gap = last ? last.actual - last.predicted : 0;
  return `<section class="gauges" aria-label="At a glance">
    <div class="g-test"><span class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="groove" cx="50" cy="50" r="40"/>${last ? `<circle class="arc" cx="50" cy="50" r="40" stroke-dasharray="${last.actual / 100 * R} ${R}" transform="rotate(-90 50 50)"/><line class="guess" x1="50" y1="4" x2="50" y2="16" transform="rotate(${last.predicted * 3.6} 50 50)"/>` : ''}</svg><b>${last ? last.actual : '—'}</b></span>
      <p><b>Last test</b><span>${last ? `Guessed ${last.predicted}%, gap ${gap > 0 ? '+' : ''}${gap}` : 'Guess, then test'}</span></p></div>
    <div class="g-week"><p><b class="fig"><span data-count="${mins}">${mins}</span><small>min</small></b><span>${log.length} session${log.length === 1 ? '' : 's'} this week</span></p>
      <span class="days" aria-hidden="true">${days.map(m => `<i style="--h:${m / top}"></i>`).join('')}</span></div>
    <div class="g-due"><b class="fig" data-count="${dueAll}">${dueAll}</b><span>due today<br>of ${totalAll}</span></div>
  </section>`;
}
function home() {
  nav(''); crumb(''); setView('home');
  const stats = topics.map(t => ({ t, ...topicStats(t) }));
  const upcoming = stats.filter(x => x.left !== null && x.left >= 0).sort((a, b) => a.left - b.left);
  const rank = x => x.left === null ? 1e6 : x.left >= 0 ? x.left : 2e6 - x.left;
  const rows = stats.slice().sort((a, b) => rank(a) - rank(b));
  const live = rows.filter(x => !isPast(x.t)), past = rows.filter(x => isPast(x.t)); // finished exams don't add to today's workload
  const dueAll = live.reduce((n, x) => n + x.due, 0);
  const learnedAll = live.reduce((n, x) => n + x.learned, 0), totalAll = live.reduce((n, x) => n + x.total, 0);
  let last = null;
  for (const d of decks) for (const r of store.get('tests:' + d.id, [])) if (!last || r.at > last.at) last = { ...r, deck: d };
  const now = studyNow(live), d = new Date();
  const back = now ? 0 : live.flatMap(x => x.t.decks.flatMap(k => Object.values(srs(k)).map(c => c.due))).filter(v => v >= dayStart(1)).sort((a, b) => a - b)[0];
  const when = x => x.left === null ? '' : countdown(x.left);
  app.innerHTML = `
    <div class="dash">
      <section class="device">
        <div class="now">
          <p class="date"><b>${d.getMonth() + 1}/${d.getDate()}</b><span>${d.toLocaleDateString('en-US', { weekday: 'long' })}</span></p>
          <div class="slot">
            <p class="lbl">${now ? 'Study now' : topics.length ? 'All clear' : 'Start here'}</p>
            <h1>${now ? ttl(now.x.t.title) : topics.length ? 'Nothing due today' : 'Nothing here yet'}</h1>
            <p class="meta">${now ? [now.deck ? esc(now.deck.title) : '', when(now.x)].filter(Boolean).join(' · ') || `${now.x.total} cards` : topics.length ? `Every card is scheduled for later. The gap is what makes it stick.${back ? ` Next up ${new Date(back).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}.` : ''}` : 'Tell Claude "I want to learn ___" and it builds the topic, or import a Quizlet set.'}</p>
            ${now ? keyBtn('now', `<span>${now.verb}</span><span class="n">${now.n} ${now.what}</span>`, `aria-label="${now.verb}: ${esc(now.x.t.title)}, ${now.n} ${now.what}"`) : topics.length ? '' : keyBtn('imp0', 'Import a set')}
          </div>
        </div>
        ${topics.length ? `<div class="instruments">${dialHTML(upcoming[0])}
          <figure class="pod"><span class="coal">${lum('blob', `data-key="pod" data-level="${totalAll ? learnedAll / totalAll : 0}" data-lit`)}</span><figcaption><b><span data-count="${learnedAll}">${learnedAll}</span>/${totalAll}</b> cards learned</figcaption></figure></div>` : ''}
      </section>
      <div class="col">
        ${live.length ? `<h2 class="section">Topics</h2><div class="tubes">${live.map(x => { const p = pausedIn(x.t)[0]; return `
          <div class="topic" data-n="${topics.indexOf(x.t)}" data-vt="t:${esc(x.t.id)}" tabindex="0" role="button">
            <p class="fig"><span data-count="${x.learned}">${x.learned}</span><small>/${x.total}</small></p><p class="lbl">learned</p>
            ${vessel('tube', 't:' + x.t.id, x.learned, x.total, now && now.x === x)}
            <h3>${ttl(x.t.title)}</h3>
            <p class="meta">${[`${x.due} due${p ? ', paused' : ''}`, when(x)].filter(Boolean).join('<br>')}</p>
          </div>`; }).join('')}</div>` : ''}
        ${past.length ? `<h2 class="section">Finished</h2><div class="pasts">${past.map(x => `
          <div class="topic past" data-n="${topics.indexOf(x.t)}" data-vt="t:${esc(x.t.id)}" tabindex="0" role="button">
            ${vessel('tube mini', 't:' + x.t.id, x.learned, x.total)}
            <div><h3>${ttl(x.t.title)}</h3><p class="meta">${x.learned}/${x.total} learned · exam passed</p></div>${ico('go')}
          </div>`).join('')}</div>` : ''}
        ${topics.length ? gaugesHTML(dueAll, totalAll, last) : ''}
        <div class="tools"><button class="btn" id="imp"${topics.length ? '' : ' hidden'}>${ico('plus')}Import a set</button><button class="btn" id="exp">${ico('save')}<span>Back up<i> progress</i></span></button><button class="btn" id="restore">${ico('load')}<span>Restore<i> a backup</i></span></button></div>
        <p class="foot"><a href="RESEARCH.md" target="_blank" rel="noopener">Why Recall works this way</a></p>
      </div>
    </div>`;
  if (now) $('#now').onclick = now.go;
  if ($('#imp0')) $('#imp0').onclick = importView;
  if ($('#dial')) $('#dial').onclick = () => morph('t:' + upcoming[0].t.id, () => topicView(upcoming[0].t));
  app.querySelectorAll('.topic').forEach(el => pressable(el, () => { const t = topics[+el.dataset.n]; morph('t:' + t.id, () => topicView(t)); }));
  $('#restore').onclick = restoreProgress;
  $('#imp').onclick = importView;
  $('#exp').onclick = exportProgress;
  coachSee({ view: 'home' });
}

function topicView(t) {
  nav('#t/' + encodeURIComponent(t.id)); crumb(t.title); setView('topic');
  const st = topicStats(t), eve = st.left === 0 || st.left === 1, key = 'topic:' + t.id;
  const sv = savedSession(key, false), cr = savedSession(key, true);
  const study = primary => { const l = sv ? ['Resume session', `${sv.queue.length} left`] : ['Study everything due', st.due], off = sv || st.due ? '' : 'disabled'; return primary ? keyBtn('all', `<span>${l[0]}</span><span class="n">${l[1]}</span>`, off) : `<button class="btn" id="all" ${off}>${l[0]} <span class="n">${l[1]}</span></button>`; };
  const cram = primary => { const l = cr ? ['Resume Cram', `${cr.queue.length} left`] : ['Cram all', st.total]; return primary ? keyBtn('cramall', `<span>${l[0]}</span><span class="n">${l[1]}</span>`) : `<button class="btn" id="cramall">${l[0]} <span class="n">${l[1]}</span></button>`; };
  app.innerHTML = `
    <div class="page">
    <section class="sheet" data-vt="t:${esc(t.id)}">
      <div class="sheet-top">${backBtn('all topics')}<span class="lbl">${esc(t.kind)}</span></div>
      <div class="lead"><div><h1${t.title.length > 34 ? ' class="long"' : ''}>${ttl(t.title)}</h1>
        <p class="fig big"><span data-count="${st.learned}">${st.learned}</span><small>/${st.total} learned</small></p>
        <p class="meta">${st.due} due today${st.left !== null ? `<br>${countdown(st.left)}` : ''}</p></div>
        ${vessel('tube tall', 't:' + t.id, st.learned, st.total, true)}</div>
      <div class="acts">${st.left === 0 ? cram(true) + study(false) : study(true) + (eve ? cram(false) : '')}</div>
      <p class="hint">${st.left === 0 ? 'Exam today: Cram runs every card once and leaves your schedule alone. Answer before you look.' : isVisual(t) ? 'Mixes cards from every deck. Mixed practice beat grouped practice for telling artists apart (Kornell & Bjork 2008).' : 'Runs the due cards from every deck in one session.'}</p>
    </section>
    <div class="side">
      <h2 class="section">Decks</h2>
      ${t.decks.map((d, n) => { const l = learnedCount(d), p = savedSession(d.id, false); return `
        <div class="deck" data-n="${n}" data-vt="d:${esc(d.id)}" tabindex="0" role="button">
          ${vessel('bowl', 'd:' + d.id, l, d.cards.length)}
          <div><h3>${esc(d.title)}</h3><span class="meta">${l}/${d.cards.length} learned · ${p ? `${p.queue.length} left, paused` : `${dueCount(d)} due`}</span></div>${ico('go')}
        </div>`; }).join('')}
      <label class="opt date-opt"><span>Exam or goal date<small>${examStr(t) ? 'Every deck here is spaced to this date.' : 'No date: Recall spaces for a month out.'}</small></span><input type="date" id="exam" value="${examStr(t) || ''}"></label>
    </div></div>`;
  $('#up').onclick = () => morph('t:' + t.id, home, true);
  $('#exam').onchange = e => { store.set('exam:' + t.id, e.target.value || null); topicView(t); };
  const refs = () => topicRefs(t);
  $('#all').onclick = () => learn(refs(), false, false, t.title, () => topicView(t), key);
  if ($('#cramall')) $('#cramall').onclick = () => learn(refs(), false, true, t.title, () => topicView(t), key);
  app.querySelectorAll('.deck').forEach(el => pressable(el, () => { const d = t.decks[+el.dataset.n]; morph('d:' + d.id, () => deckView(d)); }));
  coachSee({ view: 'topic', topic: t });
}

// ---------- deck page ----------
function deckView(deck) {
  nav('#d/' + encodeURIComponent(deck.id)); crumb(deck.title); setView('deck');
  const last = examIn(deck.topic) === 0; // on exam day Cram is the main button
  const tests = store.get('tests:' + deck.id, []), n = deck.cards.length, l = learnedCount(deck), due = dueCount(deck);
  const hist = tests.slice(-8).reverse().map(t =>
    `<tr><td>${new Date(t.at).toLocaleDateString()}</td><td>${t.predicted}%</td><td>${t.actual}%</td><td>${t.actual - t.predicted > 0 ? '+' : ''}${t.actual - t.predicted}</td></tr>`).join('');
  const L = store.get('log', []).filter(x => x.title === deck.title).slice(-6).reverse();
  const sl = savedSession(deck.id, false), sc = savedSession(deck.id, true);
  const main = last ? keyBtn('cram', `<span>${sc ? 'Resume Cram' : 'Cram all'}</span><span class="n">${sc ? `${sc.queue.length} left` : n}</span>`)
    : keyBtn('learn', `<span>${sl ? 'Resume Learn' : 'Learn'}</span><span class="n">${sl ? `${sl.queue.length} left` : `${due} due`}</span>`);
  const mode = (id, ic, name, sub) => `<button class="mode" id="${id}">${ico(ic)}<b>${name}</b><span>${sub}</span></button>`;
  app.innerHTML = `
    <div class="page">
    <section class="sheet" data-vt="d:${esc(deck.id)}">
      <div class="sheet-top">${backBtn(deck.topic.title)}<span class="lbl">${esc(deck.topic.title)}</span></div>
      <div class="lead"><div><h1${deck.title.length > 34 ? ' class="long"' : ''}>${esc(deck.title)}</h1>
        <p class="fig big"><span data-count="${l}">${l}</span><small>/${n} learned</small></p><p class="meta">${due} due today</p></div>
        ${vessel('bowl big', 'd:' + deck.id, l, n, true)}</div>
      <div class="acts">${main}</div>
      <div class="modes">
        ${last ? mode('learn', 'learn', 'Learn', sl ? `${sl.queue.length} left` : `${due} due`) : mode('cram', 'cram', 'Cram', sc ? `${sc.queue.length} left` : 'every card')}
        ${mode('test', 'test', 'Test', 'blank page')}${mode('cards', 'cards', 'Flip', 'look only')}
      </div>
      <label class="opt toggle"><span>Answer with the term<small>Shows the definition first</small></span><input type="checkbox" id="flip"></label>
    </section>
    <div class="side">
    ${L.length ? `<h2 class="section">Study sessions</h2><table><tr><th>Date</th><th>Cards</th><th>Misses</th><th>Min</th></tr>${L.map(x => `<tr><td>${new Date(x.at).toLocaleDateString()}</td><td>${x.cards}</td><td>${x.misses}</td><td>${x.mins}</td></tr>`).join('')}</table>` : ''}
    ${hist ? `<h2 class="section">Test history</h2><table><tr><th>Date</th><th>Guess</th><th>Score</th><th>Gap</th></tr>${hist}</table>` : ''}
    <h2 class="section">How the modes differ</h2>
    <p class="note"><b>Learn</b> has you recall each card to criterion, then brings it back on a schedule set by your exam date. <b>Cram</b> runs every card once, last day only. <b>Test</b> has you predict, then prove it. <a href="RESEARCH.md" target="_blank" rel="noopener">Why it works this way</a></p>
    ${deck.source === 'local' ? '<div class="tools"><button class="btn" id="dl">Copy deck file (to add to the repo)</button><button class="btn" id="del">Delete deck</button></div>' : ''}
    </div></div>`;
  const flip = () => $('#flip').checked;
  $('#up').onclick = () => morph('d:' + deck.id, () => topicView(deck.topic), true);
  $('#learn').onclick = () => learn(refsOf(deck), flip(), false, deck.title, () => deckView(deck), deck.id);
  $('#cram').onclick = () => learn(refsOf(deck), flip(), true, deck.title, () => deckView(deck), deck.id);
  $('#test').onclick = () => testView(deck, flip());
  $('#cards').onclick = () => flipCards(deck, flip());
  if (deck.source === 'local') {
    $('#dl').onclick = async () => {
      const txt = JSON.stringify({ title: deck.title, cards: deck.cards }, null, 2);
      try { await navigator.clipboard.writeText(txt); $('#dl').textContent = 'Copied'; } catch { prompt('Copy this', txt); }
    };
    $('#del').onclick = () => {
      const b = $('#del');
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete for good?'; b.classList.add('again'); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Delete deck'; b.classList.remove('again'); } }, 5000); return; }
      nav('');
      store.set('localDecks', store.get('localDecks', []).filter(d => d.id !== deck.id));
      boot();
    };
  }
  coachSee({ view: 'deck', deck, topic: deck.topic });
}

// ---------- learn / cram ----------
// Learn: due cards, each must reach its recall criterion (3 correct the first time, 1 after). Correct-but-not-done
// and missed cards come back later in the same session, after other cards (spaced, interleaved).
// Cram: every card once to criterion 1, schedule untouched. Use it only in the last day or two.
function refsOf(deck) { return deck.cards.map((_, i) => ({ deck, i })); }
function sessionKey(key, cram) { return 'session:' + (cram ? 'cram:' : 'learn:') + key; }
function savedSession(key, cram) { return store.get(sessionKey(key, cram), null); }
function logSession(entry) { const log = store.get('log', []); log.push(entry); store.set('log', log.slice(-500)); }
function learn(refs, flip, cram, title, back, key) {
  key = key || title;
  const sk = sessionKey(key, cram);
  const saved = store.get(sk, null);
  let items, need = new Map(), got = new Map(), queue, progress = 0, misses = 0, active = 0, started = Date.now();
  const byId = (d, i) => refs.find(r => r.deck.id === d && r.i === i);
  const deckIds = [...new Set(refs.map(r => r.deck.id))];
  const topic = refs[0] && refs[0].deck.topic;
  const soloDeck = deckIds.length === 1 ? refs[0].deck : null;
  const ctx = { view: 'learn', key, cram: !!cram, topic, deck: soloDeck };
  nav('#study'); setView('learn');
  if (saved && saved.items) {
    // resume exactly where you left off
    // a card that has since left the deck drops out; everything else keeps its own counts
    const at = saved.items.map(([d, c]) => { const r0 = refs.find(r => r.deck.id === d); return !r0 ? null : byId(d, typeof c === 'number' ? c : cardIds(r0.deck).indexOf(c)) || null; });
    at.forEach((r, n) => { if (r) { need.set(r, saved.need[n]); got.set(r, saved.got[n]); } });
    items = at.filter(Boolean); queue = saved.queue.map(n => at[n]).filter(Boolean);
    progress = items.reduce((t, r) => t + got.get(r), 0); misses = saved.misses; active = saved.active || 0; started = saved.started; flip = saved.flip;
  } else {
    const st = new Map([...new Set(refs.map(r => r.deck))].map(d => [d, srs(d)]));
    items = refs.filter(r => cram || isDue(st.get(r.deck)[r.i]));
    if (!items.length) {
      app.innerHTML = `<section class="sheet quiet"><h1>Nothing due</h1><p class="meta">Every card is scheduled for later. Recall it then, not now: the gap is what makes it stick.</p><button class="btn" id="back">Back</button></section>`;
      $('#back').onclick = back; coachSee({ ...ctx, view: 'nothing' }); return;
    }
    items.forEach(r => { need.set(r, cram ? 1 : criterion(r.deck, r.i)); got.set(r, 0); });
    queue = shuffle(items);
    ev('study', { topic: topic && topic.id, deck: soloDeck ? soloDeck.id : null, mixed: deckIds.length > 1, cram: !!cram });
  }
  const totalNeed = items.reduce((t, r) => t + need.get(r), 0);
  let lastAct = Date.now(), noGuess = 0, noElab = 0;
  const tick = () => { const n = Date.now(); active += Math.min(n - lastAct, 5 * 60000); lastAct = n; };
  const save = () => store.set(sk, {
    items: items.map(r => [r.deck.id, cid(r.deck, r.i)]), need: items.map(r => need.get(r)), got: items.map(r => got.get(r)),
    queue: queue.map(r => items.indexOf(r)), progress, misses, active, started, flip, title, at: Date.now() });
  const missedNow = new Set(); let undo = null, cameBack = '';
  const later = (r, gap) => queue.splice(Math.min(gap, queue.length), 0, r);
  // The next card is live in the same instant; the finished one flies off behind it (see fling).
  const leave = (dir, then, v) => { fling(app.querySelector('.card'), dir, v); then(); };
  const next = () => {
    if (!queue.length) {
      store.del(sk);
      const mins = Math.max(1, Math.round(active / 60000));
      logSession({ at: Date.now(), title, cards: items.length, misses, mins, cram: !!cram, key, topic: topic && topic.id });
      const nextDueAt = cram ? null : Math.min(...items.map(r => (srs(r.deck)[r.i] || {}).due || Infinity));
      light('flood', $('#yes'), () => app.querySelector('.orb'));
      setView('done'); crumb(title);
      app.innerHTML = `<section class="done"><div class="orb">${lum('fill', 'data-key="orb" data-lit')}<p class="cap"><b data-count="${items.length}">${items.length}</b><span>card${items.length === 1 ? '' : 's'}</span></p></div>
        <h1>Session done</h1>
        <p class="sum"><span><b>${misses}</b> miss${misses === 1 ? '' : 'es'}</span><span><b>${mins}</b> min</span></p>
        <p class="meta">${cram ? 'Cram does not change the schedule.' : examIn(topic) === 0 ? 'Exam today, so these stay available for another pass.' : 'Each card is now scheduled for its next relearning session.'} Saved to your history.</p>
        ${keyBtn('back', 'Back')}</section>`;
      $('#back').onclick = back;
      coachSee({ ...ctx, view: 'done', at: Date.now(), next: isFinite(nextDueAt) ? nextDueAt : null });
      return;
    }
    save();
    const from = cameBack; cameBack = '';
    const r = queue[0]; const { deck, i } = r; const { q, a, img, aImg } = sides(deck, i, flip);
    const prior = srs(deck)[i]; const isNew = !prior || !prior.sessions;
    const firstTry = isNew && got.get(r) === 0 && !missedNow.has(r);
    const pct = (progress / totalNeed) * 100;
    crumb(`${title} · ${cram ? 'Cram' : 'Learn'} · ${got.get(r)}/${need.get(r)} correct`);
    app.innerHTML = `
      <div class="hud">${track(pct / 100, 'Session progress', Math.round(pct), 100)}<span class="left">${queue.length} left</span></div>
      <div class="card deal${from ? ` from-${from}` : ''}">${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
        <div class="ask"><textarea id="ans" aria-label="Your answer" enterkeyhint="go" placeholder="${firstTry ? 'Your best guess' : 'Answer from memory first'}"></textarea>
        ${firstTry ? '<p class="hint">New card: guess before you look, even if you have no idea. A wrong guess still helps you learn it.</p>' : ''}</div>
        <div class="act">${pips(got.get(r), need.get(r))}${keyBtn('show', 'Reveal <span class="kbd">enter</span>')}</div></div></div>
      <div class="under"><button class="btn ghost" id="pause">Save and exit</button>${undo ? '<button class="btn ghost" id="undo">Undo last card</button>' : '<span class="hint">Progress saves after every card.</span>'}</div>`;
    coachSee(ctx);
    $('#pause').onclick = () => { tick(); save(); back(); };
    if (undo) $('#undo').onclick = () => {
      const u = undo; undo = null; cameBack = u.dir; // it comes back from the side it left
      queue = u.queue; got.set(u.r, u.got); progress = u.progress; misses = u.misses; u.missed ? missedNow.add(u.r) : missedNow.delete(u.r);
      if (!cram) { const sv = srs(u.r.deck); if (u.srs) sv[u.r.i] = u.srs; else delete sv[u.r.i]; saveSrs(u.r.deck, sv); }
      next();
    };
    const ans = $('#ans'); focusAnswer(ans);
    ans.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) $('#show').click(); } }; // a held key counts once
    $('#show').onclick = () => {
      const typed = ans.value.trim(); const j = judgeHTML(a); typedLast = !!typed;
      light('bloom', $('#show'));
      if (firstTry && !typed && ++noGuess === 3) Coach.push({
        key: `guess:${key}:${started}`, prio: 88,
        title: 'Guess first, even blind',
        body: 'You\'ve revealed three new cards without a guess. Type anything. Students who guessed and got it wrong still scored 75% vs 56% for extra study time.',
        src: Coach.SRC.guess });
      const askElab = isNew && got.get(r) === 0 || missedNow.has(r);
      const card = app.querySelector('.card'), settle = carry(card);
      card.classList.remove('deal', 'from-l', 'from-r'); card.classList.add('revealed');
      card.innerHTML = `${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
        ${typed ? `<div class="yours">You said: ${esc(typed)}</div>` : ''}${aImg}${j.html}
        ${elabHTML(deck, i, askElab)}
        <div class="act grade"><button class="btn again" id="no">Missed <span class="kbd">←</span></button>${keyBtn('yes', 'Got it all <span class="kbd">enter</span>', '', 'good')}${j.multi ? '<span class="hint keys">Press 1–9 to check parts, then enter.</span>' : ''}</div></div>`;
      settle(); wireElab(deck, i);
      const yes = $('#yes');
      const boxes = [...app.querySelectorAll('[data-part]')];
      if (j.multi) {
        const sync = () => {
          const was = yes.disabled; yes.disabled = !boxes.every(b => b.checked);
          if (was && !yes.disabled && !reduceMotion()) { yes.classList.remove('pop'); void yes.offsetWidth; yes.classList.add('pop'); }
        };
        boxes.forEach(b => b.onchange = sync); sync();
      }
      const checkElab = () => { if (askElab && !(document.getElementById('elab') || {}).value && ++noElab === 5) Coach.push({
        key: `elab:${key}:${started}`, prio: 45,
        title: 'Try one "Make it stick" line',
        body: 'Five skipped in a row. One line on why it\'s true, or what it connects to in your life, beat careful reading in the studies. It shows up again next time you see the card.',
        src: Coach.SRC.elab }); };
      const mark = dir => { undo = { dir, r, queue: queue.slice(), got: got.get(r), progress, misses, missed: missedNow.has(r), srs: srs(deck)[i] }; };
      const miss = v => { mark('l'); document.onkeydown = null; checkElab(); tick(); queue.shift(); misses++; missedNow.add(r); if (!cram) markMissed(deck, i); later(r, 3); light('sink'); leave(-1, next, v); };
      const hit = v => {
        if (yes.disabled) { nudge(yes); return; }
        mark('r'); document.onkeydown = null; checkElab(); tick(); queue.shift();
        // With no other card left to put in between, another repeat would be back to back, and massed repeats
        // added nothing over one recall (RESEARCH.md #10). Finish the card here.
        const n = queue.length ? 1 : need.get(r) - got.get(r);
        got.set(r, got.get(r) + n); progress += n;
        if (got.get(r) >= need.get(r)) { if (!cram) finishCard(deck, i); }
        else later(r, 5);
        light('swell'); leave(1, next, v);
      };
      $('#no').onclick = () => miss(); yes.onclick = () => hit();
      document.onkeydown = e => {
        if (e.target.closest && e.target.closest('textarea,input[type=text]')) return;
        // Enter reveals, Enter again means got it. Holding the key down doesn't count, and Undo covers a slip.
        if (e.key === 'ArrowRight' || (e.key === 'Enter' && !e.repeat && !(e.target.closest && e.target.closest('button,a')))) { e.preventDefault(); hit(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); miss(); }
        else if (/^[1-9]$/.test(e.key) && boxes[+e.key - 1]) { const b = boxes[+e.key - 1]; b.checked = !b.checked; b.dispatchEvent(new Event('change')); }
      };
      swipe(card, hit, miss, () => !yes.disabled);
      card.tabIndex = -1; card.focus({ preventScroll: true });
    };
  };
  next();
}
// dots showing correct recalls toward this card's criterion
function pips(n, need) { return need > 1 ? `<span class="pips" aria-label="${n} of ${need} correct">${Array.from({ length: need }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>` : ''; }
function nudge(el) { if (reduceMotion()) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
// The question glides from where it was asked to where it sits above the answer.
function carry(card) {
  const a = card.querySelector('.face').getBoundingClientRect(), fs = parseFloat(getComputedStyle(card.querySelector('.face')).fontSize);
  return () => {
    const f = card.querySelector('.face'); if (reduceMotion() || !f.animate) return;
    const b = f.getBoundingClientRect(), k = fs / parseFloat(getComputedStyle(f).fontSize);
    f.style.transformOrigin = '0 0';
    f.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${k})` }, { transform: 'none' }], { duration: 240, easing: glide() });
  };
}
const glide = () => getComputedStyle(document.documentElement).getPropertyValue('--glide').trim() || 'ease-out';
// A finished card leaves with the speed it had. It is lifted out of the page first, so it can't be clicked,
// typed into or counted again, and the next card never waits for it.
const ghosts = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'ghosts' })); ghosts.setAttribute('aria-hidden', 'true');
function fling(card, dir, v = 0) {
  if (!card || reduceMotion() || !card.animate) return;
  const x = +card.dataset.x || 0; card.style.transform = 'none';
  const r = card.getBoundingClientRect(), D = innerWidth * .5 + r.width * .55 - Math.abs(x), speed = Math.min(6, Math.max(1.6, Math.abs(v))); // px per ms
  card.querySelectorAll('[id]').forEach(e => e.removeAttribute('id')); card.inert = true; card.classList.remove('deal'); card.dataset.lean = '';
  Object.assign(card.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', transition: 'none' });
  while (ghosts.children.length > 1) ghosts.firstChild.remove();
  ghosts.append(card);
  const T = Math.min(300, Math.max(150, D / speed)), slope = Math.min(3, speed * T / D), to = x + dir * D;
  card.animate([{ transform: `translateX(${x}px) rotate(${x / 40}deg)`, opacity: 1 }, { opacity: 1, offset: .35 }, { transform: `translateX(${to}px) rotate(${dir * 7}deg)`, opacity: 0 }],
    { duration: T, easing: `cubic-bezier(.3,${Math.min(1, .3 * slope).toFixed(2)},.7,1)`, fill: 'forwards' }).finished.then(() => card.remove(), () => card.remove());
}
// touch: the revealed card follows your finger. Right is Got it, left is Missed. A flick counts; pulling back cancels.
function swipe(card, right, left, canRight) {
  let x0 = null, dx = 0, base = 0, pts = [], raf = 0;
  const put = x => { dx = x; card.dataset.x = x; card.style.transform = x ? `translateX(${x}px) rotate(${x / 40}deg)` : ''; card.dataset.lean = x > 40 && canRight() ? 'good' : x < -40 ? 'miss' : ''; };
  const speed = () => { const b = pts[pts.length - 1], a = pts.find(p => b.t - p.t < 90) || b; return b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0; };
  // let go without deciding: a spring takes it home, starting at the speed you left it with
  const home = v => {
    let last = performance.now(); if (reduceMotion()) return put(0);
    const f = t => { const h = Math.min(.032, (t - last) / 1000); last = t; for (let i = 0; i < 4; i++) { v += (-dx * 340 - v * 1000 * 27) * h / 4 / 1000; dx += v * 1000 * h / 4; }
      if (Math.abs(dx) < .4 && Math.abs(v) < .02) return put(0); put(dx); raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
  };
  card.onpointerdown = e => {
    if (e.pointerType === 'mouse' || x0 !== null || e.target.closest('textarea,input,label,button,a')) return;
    cancelAnimationFrame(raf); card.classList.remove('deal'); x0 = e.clientX; base = dx; pts = [{ x: e.clientX, t: e.timeStamp }]; card.classList.add('held');
  };
  card.onpointermove = e => {
    if (x0 === null) return;
    pts.push({ x: e.clientX, t: e.timeStamp }); if (pts.length > 12) pts.shift();
    const d = base + e.clientX - x0; put(d > 0 && !canRight() ? d * .25 : d);
  };
  card.onpointerup = e => {
    if (x0 === null) return; x0 = null; card.classList.remove('held');
    if (e.timeStamp - pts[pts.length - 1].t > 70) pts = [{ x: e.clientX, t: e.timeStamp }]; // held still before letting go: no speed
    const v = speed(), go = d => dx * d > 90 ? v * d > -.35 : dx * d > 36 && v * d > .45;
    if (go(1) && canRight()) right(v); else if (go(-1)) left(v); else home(v);
  };
  card.onpointercancel = () => { if (x0 === null) return; x0 = null; card.classList.remove('held'); home(0); }; // the browser took the gesture: never grade on it
}

// ---------- blank-page test ----------
// Predict first, then answer every card cold. Students' predictions don't track how much they've learned
// (Karpicke & Roediger 2008; Kornell & Bjork 2008), so the gap is shown and kept.
function testView(deck, flip) {
  nav('#study'); crumb(deck.title + ' · Test'); setView('test'); coachSee({ view: 'test', deck, topic: deck.topic });
  app.innerHTML = `<section class="sheet quiet">
    <h1>Blank-page test</h1>
    <p>Before you start: what percent of these ${deck.cards.length} cards will you get fully right? Your guess goes next to your real score.</p>
    <p class="pred"><input type="number" id="pred" min="0" max="100" inputmode="numeric" enterkeyhint="go" aria-label="Predicted percent right" placeholder="0"><span>%</span></p>
    <div class="acts">${keyBtn('go', 'Start')}<button class="btn" id="quit">Back</button></div></section>`;
  $('#quit').onclick = () => deckView(deck);
  $('#pred').onkeydown = e => { if (e.key === 'Enter') $('#go').click(); };
  $('#pred').focus();
  $('#go').onclick = () => {
    const predicted = Math.max(0, Math.min(100, parseInt($('#pred').value, 10)));
    if (isNaN(predicted)) { $('#pred').focus(); return; }
    const order = shuffle(deck.cards.map((_, i) => i)); let k = 0, right = 0; const wrong = [];
    const step = () => {
      if (k >= order.length) {
        const actual = Math.round((right / order.length) * 100);
        const tests = store.get('tests:' + deck.id, []); tests.push({ at: Date.now(), predicted, actual }); store.set('tests:' + deck.id, tests);
        wrong.forEach(i => markMissed(deck, i));
        ev('test', { topic: deck.topic && deck.topic.id, deck: deck.id, predicted, actual });
        app.innerHTML = `<section class="sheet quiet score">
          <h1 class="fig huge"><span data-count="${actual}" data-suffix="%">${actual}%</span></h1>
          <div class="scale" aria-hidden="true">${lum('track', `data-key="score" data-level="${actual / 100}" style="--lv:${actual / 100}" data-lit`)}<i style="left:${predicted}%"></i></div>
          <p class="stat">Predicted ${predicted}% · actual ${actual}% · gap ${actual - predicted > 0 ? '+' : ''}${actual - predicted}</p>
          <p class="meta">${wrong.length ? `${wrong.length} missed. ${wrong.length === 1 ? 'It\'s' : 'They\'re'} due now in Learn.` : 'Every card right. Keep your relearning sessions until the exam.'}</p>
          <div class="acts">${keyBtn('miss', `Learn the ${wrong.length} missed`)}<button class="btn" id="back">Back</button></div></section>`;
        $('#back').onclick = () => deckView(deck);
        $('#miss').onclick = () => { store.del(sessionKey(deck.id, false)); learn(refsOf(deck), flip, false, deck.title, () => deckView(deck), deck.id); };
        if (!wrong.length) $('#miss').remove();
        coachSee({ view: 'testdone', deck, topic: deck.topic });
        return;
      }
      const i = order[k]; const { q, a, img, aImg } = sides(deck, i, flip);
      app.innerHTML = `
        <div class="hud">${track(k / order.length, 'Test progress', k, order.length)}<span class="left">${k + 1} of ${order.length}</span></div>
        <div class="card deal">${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
          <div class="ask"><textarea id="ans" aria-label="Your answer" placeholder="Write the full answer from memory"></textarea></div>
          <div class="act">${keyBtn('show', 'Check')}</div></div></div>
        <div class="under"><button class="btn ghost" id="quit">Quit test</button><span class="hint">Quitting keeps your misses but saves no score.</span></div>`;
      $('#quit').onclick = () => { wrong.forEach(i => markMissed(deck, i)); deckView(deck); };
      focusAnswer($('#ans'));
      $('#show').onclick = () => {
        const typed = $('#ans').value.trim(); const j = judgeHTML(a); typedLast = !!typed; light('bloom', $('#show'));
        const card = app.querySelector('.card'), settle = carry(card); card.classList.remove('deal'); card.classList.add('revealed');
        card.innerHTML = `${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
          <div class="yours">You wrote: ${esc(typed || '(nothing)')}</div>${aImg}${j.html}
          <div class="act grade"><button class="btn again" id="no">Wrong</button>${keyBtn('yes', 'Right', '', 'good')}</div></div>`;
        settle(); const yes = $('#yes');
        if (j.multi) { const boxes = [...app.querySelectorAll('[data-part]')]; const sync = () => { yes.disabled = !boxes.every(b => b.checked); }; boxes.forEach(b => b.onchange = sync); sync(); }
        yes.onclick = () => { right++; k++; light('swell'); fling(card, 1); step(); };
        $('#no').onclick = () => { wrong.push(i); k++; light('sink'); fling(card, -1); step(); };
      };
    };
    step();
  };
}

// ---------- flip cards ----------
// Prev and Next are one drop of material. Press a side and it bulges that way while the neck thins, then springs back.
const goo = { x: 0, v: 0, aim: 0, raf: 0 };
function gooPath(p) {
  const a = 32 - Math.max(0, p) * 2.5 + Math.max(0, -p) * 2, b = 32 - Math.max(0, -p) * 2.5 + Math.max(0, p) * 2, l = 34 + p * 4, r = 114 + p * 4, n = Math.abs(p), y = 19, k = 27 + n * 5;
  const ax = l + Math.sqrt(a * a - y * y), bx = r - Math.sqrt(b * b - y * y), m = (ax + bx) / 2;
  return `M${l} ${34 - a}A${a} ${a} 0 0 1 ${ax} 15Q${m} ${k} ${bx} 15A${b} ${b} 0 1 1 ${bx} 53Q${m} ${68 - k} ${ax} 53A${a} ${a} 0 1 1 ${l} ${34 - a}Z`;
}
function gooTo(aim, kick = 0) {
  goo.aim = aim; goo.v += kick; if (goo.raf || reduceMotion()) return;
  let last = performance.now();
  const f = t => {
    const h = Math.min(.032, (t - last) / 1000) / 4; last = t;
    for (let i = 0; i < 4; i++) { goo.v += ((goo.aim - goo.x) * 620 - goo.v * 22) * h; goo.x += goo.v * h; }
    const done = !goo.aim && Math.abs(goo.x) < .004 && Math.abs(goo.v) < .05; if (done) goo.x = goo.v = 0;
    const el = app.querySelector('.goo path'); if (el) el.setAttribute('d', gooPath(goo.x));
    goo.raf = done || !el ? 0 : requestAnimationFrame(f);
  };
  goo.raf = requestAnimationFrame(f);
}
function flipCards(deck, flip) {
  nav('#study'); setView('flip'); ev('flip', { topic: deck.topic && deck.topic.id, deck: deck.id });
  coachSee({ view: 'flip', deck, topic: deck.topic });
  const order = deck.cards.map((_, i) => i); let k = 0, shown = false;
  const turn = () => {
    const a = $('#c .side-a'), b = $('#c .side-b');
    $('#c').classList.toggle('over', shown); a.inert = shown; b.inert = !shown;
  };
  const draw = dir => {
    const { q, a, img, aImg } = sides(deck, order[k], flip);
    crumb(`${deck.title} · ${k + 1}/${order.length}`);
    app.innerHTML = `
      <div class="hud">${track((k + 1) / order.length, 'Deck position', k + 1, order.length)}<span class="left">${k + 1} of ${order.length}</span></div>
      <div class="turn${dir ? ` slide-${dir > 0 ? 'r' : 'l'}` : ''}" id="c">
        <div class="card side-a">${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div></div></div>
        <div class="card side-b"><div class="cbody"><p class="lbl">${esc(q)}</p>${aImg}<div class="face answer">${esc(a)}</div></div></div>
      </div>
      <div class="flipbar">
        <div class="goo"><svg viewBox="0 0 148 68" aria-hidden="true"><path d="${gooPath(goo.x)}"/></svg><button id="p" aria-label="Previous card">${ico('back')}</button><button id="n" aria-label="Next card">${ico('go')}</button></div>
        ${keyBtn('f', 'Flip <span class="kbd">space</span>')}</div>
      <div class="under"><button class="btn ghost" id="back">Done</button><p class="hint">Flipping is closer to rereading than to recall, which won at 2 days and 1 week (Roediger & Karpicke 2006). Use Learn or Test before an exam.</p></div>`;
    turn();
    $('#f').onclick = () => { shown = !shown; turn(); };
    $('#c').onclick = e => { if (!e.target.closest('a,button') && !String(getSelection())) $('#f').click(); };
    $('#n').onclick = () => { k = (k + 1) % order.length; shown = false; gooTo(0, 14); draw(1); };
    $('#p').onclick = () => { k = (k - 1 + order.length) % order.length; shown = false; gooTo(0, -14); draw(-1); };
    $('#n').onpointerdown = () => gooTo(1); $('#p').onpointerdown = () => gooTo(-1);
    document.querySelector('.goo').onpointerleave = document.querySelector('.goo').onpointercancel = () => gooTo(0);
    $('#back').onclick = () => { document.onkeydown = null; deckView(deck); };
    document.onkeydown = e => { if (e.target.closest && e.target.closest('button,a') && e.key === ' ') return; if (e.key === ' ') { e.preventDefault(); $('#f').click(); } if (e.key === 'ArrowRight') $('#n').click(); if (e.key === 'ArrowLeft') $('#p').click(); };
  };
  draw();
}

// ---------- import ----------
function importView() {
  nav('#study'); crumb('Import'); setView('import'); coachSee({ view: 'import' });
  app.innerHTML = `<section class="sheet form">
    <h1>Import a deck</h1>
    <p>In Quizlet: open the set, click <b>⋯</b> then <b>Export</b>, keep "Tab" between term and definition and "New line" between cards, then copy. Paste below.</p>
    <div class="pair"><label class="field"><span>Topic</span><input type="text" id="topic" placeholder="Countries, ACCT Exam 3"></label>
    <label class="field"><span>Deck name</span><input type="text" id="title" placeholder="Capitals"></label></div>
    <label class="field"><span>Cards</span><textarea id="raw" aria-label="Cards to import" placeholder="term&#9;definition"></textarea></label>
    <p class="hint">Pictures: start a term with <code>img:URL |</code> to show one on the front, e.g. <code>img:https://.../olmec.jpg | Focus work 1</code>.</p>
    <p id="msg" class="msg" role="status"></p>
    <div class="acts">${keyBtn('save', 'Save deck')}<button class="btn" id="back">Cancel</button></div></section>`;
  $('#back').onclick = home;
  $('#save').onclick = () => {
    const title = $('#title').value.trim() || 'Imported deck';
    const cards = parseImport($('#raw').value);
    if (!cards.length) { $('#msg').textContent = 'No cards found. Each line needs a term, a tab, then the definition.'; return; }
    const local = store.get('localDecks', []);
    local.push({ id: 'local-' + Date.now(), title, cards, topic: $('#topic').value.trim() || 'Imported' });
    store.set('localDecks', local);
    nav(''); boot();
  };
}
function parseImport(raw) {
  // Quizlet exports can put line breaks inside a definition: a line with no tab continues the previous card.
  const rows = [];
  for (const l of raw.split(/\r?\n/)) {
    if (!l.trim()) continue;
    if (l.includes('\t') || !rows.length) rows.push(l); else rows[rows.length - 1] += '\n' + l.trim();
  }
  return rows.map(l => {
    let [front, ...rest] = l.split('\t'); let back = rest.join('\t');
    if (!back && l.includes(' - ')) [front, back] = [l.slice(0, l.indexOf(' - ')), l.slice(l.indexOf(' - ') + 3)];
    let image;
    const m = front.match(/^img:(\S+)\s*\|\s*(.*)$/);
    if (m) { image = m[1]; front = m[2]; }
    return { front: front.trim(), back: (back || '').trim(), ...(image ? { image } : {}) };
  }).filter(c => c.front && c.back);
}

// ---------- export ----------
function exportProgress() {
  const out = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('recall:')) out[k] = localStorage.getItem(k); } } catch {}
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'recall-progress.json'; a.click();
}

// Restore a backup file made by Back up progress. Asks first, because it overwrites what's on this device.
function restoreProgress() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    let data = null;
    try { data = JSON.parse(await inp.files[0].text()); } catch {}
    const keys = data && typeof data === 'object' && !Array.isArray(data) ? Object.keys(data).filter(k => {
      if (!k.startsWith('recall:') || typeof data[k] !== 'string') return false;
      try { JSON.parse(data[k]); return true; } catch { return false; }
    }) : [];
    nav('#study'); crumb('Restore'); setView('import');
    app.innerHTML = `<section class="sheet quiet">${keys.length ? `<h1>Restore this backup?</h1><p>It replaces all Recall progress in this browser with the backup. This can't be undone, so back up this device first if it has progress you want.</p>
      <div class="acts"><button class="btn again" id="yes">Replace progress</button><button class="btn" id="back">Cancel</button></div>`
      : `<h1>That isn't a Recall backup</h1><p>Pick the recall-progress.json file that Back up progress saved. Nothing was changed.</p><div class="acts"><button class="btn" id="back">Back</button></div>`}</section>`;
    $('#back').onclick = home;
    if (keys.length) $('#yes').onclick = () => {
      try {
        Object.keys(localStorage).filter(k => k.startsWith('recall:')).forEach(k => localStorage.removeItem(k));
        keys.forEach(k => localStorage.setItem(k, data[k]));
      } catch { saveFailed(); }
      nav(''); boot();
    };
  };
  inp.click();
}

async function boot() { document.onkeydown = null; await loadDecks(); route(); }
$('#homeBtn').onclick = () => { nav(''); boot(); };
boot();
