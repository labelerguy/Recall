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
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let firstView = true;
function setView(v) {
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
  if (t) topicView(t); else if (d) deckView(d); else { if (location.hash) history.replaceState(null, '', location.pathname + location.search); home(); }
}
addEventListener('popstate', () => { if (skipPop) { skipPop = false; return; } route(); });
// Rows that act as buttons answer to Enter and Space, like real buttons.
function pressable(el, go) { el.onclick = go; el.onkeydown = e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } }; }
// numbers count up when a screen appears
function countUp(el) {
  const to = +el.dataset.count, suf = el.dataset.suffix || '';
  if (!to || reduceMotion()) { el.textContent = to + suf; return; }
  const t0 = performance.now(), dur = 700;
  const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(to * e) + suf; if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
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
  return { multi: true, html: `<div class="back"><p class="small muted">Check off only the parts you actually had. It counts as right only if you had every part.</p>` +
    p.map((x, k) => `<label class="part"><input type="checkbox" data-part="${k}"> <span><b>${esc(x.label)}:</b> ${esc(x.value)}</span></label>`).join('') +
    extra.map(l => `<p class="small muted" style="margin-top:10px">${esc(l)}</p>`).join('') + '</div>' };
}
// Elaboration (Pressley et al. 1988; Rogers, Kuiper & Kirker 1977): explain why it's true or tie it to your own life.
// Asked when a card is new or was just missed; your note comes back on later reveals.
function elabHTML(deck, i, ask) {
  const saved = store.get('elab:' + deck.id + ':' + cid(deck, i), '');
  if (!ask && !saved) return '';
  if (!ask) return `<div class="elab"><p class="small muted">Your connection</p><p>${esc(saved)}</p></div>`;
  return `<div class="elab"><label for="elab" class="small"><b>Make it stick:</b> why is this true, or what does it connect to in your own life?</label>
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
  if (c.image && !(c.wiki || c.commons)) { img.src = c.image; return; }
  const list = c.image ? [c.image, ...(await mediaList(c)).filter(u => u !== c.image)] : await mediaList(c);
  if (!list.length) { img.remove(); fig.querySelector('[data-next]')?.remove(); fig.insertAdjacentHTML('afterbegin', '<p class="small muted">No picture found. Use Search images.</p>'); return; }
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
function home() {
  nav(''); crumb(''); setView('home');
  const stats = topics.map(t => ({ t, ...topicStats(t) }));
  const upcoming = stats.filter(x => x.left !== null && x.left >= 0).sort((a, b) => a.left - b.left);
  const rank = x => x.left === null ? 1e6 : x.left >= 0 ? x.left : 2e6 - x.left;
  const rows = stats.slice().sort((a, b) => rank(a) - rank(b));
  const live = stats.filter(x => !isPast(x.t)); // finished exams don't add to today's workload
  const dueAll = live.reduce((n, x) => n + x.due, 0);
  const learnedAll = live.reduce((n, x) => n + x.learned, 0), totalAll = live.reduce((n, x) => n + x.total, 0);
  let last = null;
  for (const d of decks) for (const r of store.get('tests:' + d.id, [])) if (!last || r.at > last.at) last = { ...r, deck: d };
  const nx = upcoming[0];
  app.innerHTML = `
    <section class="hero"><p class="eyebrow">Learning headquarters</p><h1>What you're learning</h1></section>
    <div class="dash">
      <div class="col">
        ${rows.map((x, n) => `
          <div class="topic${isPast(x.t) ? ' past' : ''}" data-n="${topics.indexOf(x.t)}" tabindex="0" role="button">
            <div class="topic-top"><span class="pill">${esc(x.t.kind)}</span><span class="mono${x.left === 0 ? '' : ' muted'}">${countdown(x.left)}</span></div>
            <h2>${esc(x.t.title)}</h2>
            <div class="bar" role="progressbar" aria-label="Cards learned" aria-valuemin="0" aria-valuemax="${x.total}" aria-valuenow="${x.learned}"><i style="width:${x.total ? (x.learned / x.total) * 100 : 0}%"></i></div>
            <div class="topic-foot mono"><span><span data-count="${x.learned}">${x.learned}</span>/${x.total} learned</span><span>${isPast(x.t) ? 'done' : `<span data-count="${x.due}">${x.due}</span> due today`}</span></div>
          </div>`).join('') || '<div class="empty"><h2>Nothing here yet</h2><p class="muted">Tell Claude "I want to learn ___" and it builds the topic, or import a Quizlet set.</p></div>'}
        <div class="row"><button class="btn" id="imp">Import a set</button><button class="btn ghost" id="exp">Back up progress</button><button class="btn ghost" id="restore">Restore a backup</button></div>
      </div>
      <aside class="glance">
        <p class="eyebrow">At a glance</p>
        <div class="stat-row"><span>Due today</span><b class="mono ${dueAll ? 'gold' : ''}" data-count="${dueAll}">${dueAll}</b></div>
        <div class="stat-row"><span>Next exam</span><b class="mono">${nx ? (nx.left === 0 ? 'Today' : `${nx.left}d`) : '—'}</b></div>
        ${nx ? `<p class="small muted">${esc(nx.t.title)}</p>` : ''}
        <div class="stat-row"><span>This week</span><b class="mono">${(() => { const w = store.get('log', []).filter(x => x.at > Date.now() - 7 * DAY); return `${w.length} · ${w.reduce((n, x) => n + x.mins, 0)}m`; })()}</b></div>
        <div class="stat-row"><span>Cards learned</span><b class="mono"><span data-count="${learnedAll}">${learnedAll}</span>/${totalAll}</b></div>
        <div class="stat-row"><span>Last test</span><b class="mono">${last ? `${last.actual}%` : '—'}</b></div>
        ${last ? `<p class="small muted">You predicted ${last.predicted}%. Gap ${last.actual - last.predicted > 0 ? '+' : ''}${last.actual - last.predicted}.</p>` : '<p class="small muted">Run a blank-page test to see how your guess compares to your score.</p>'}
        <a class="small muted" href="RESEARCH.md" target="_blank" rel="noopener">Why Recall works this way</a>
      </aside>
    </div>`;
  app.querySelectorAll('.topic').forEach(el => pressable(el, () => topicView(topics[+el.dataset.n])));
  $('#restore').onclick = restoreProgress;
  $('#imp').onclick = importView;
  $('#exp').onclick = exportProgress;
  coachSee({ view: 'home' });
}

function topicView(t) {
  nav('#t/' + encodeURIComponent(t.id)); crumb(t.title); setView('topic');
  const st = topicStats(t), eve = st.left === 0 || st.left === 1, key = 'topic:' + t.id;
  app.innerHTML = `
    <p class="eyebrow"><button class="link" id="up">All topics</button> / ${esc(t.kind)}</p>
    <h1>${esc(t.title)}</h1>
    <p class="mono muted">${st.learned}/${st.total} learned · ${st.due} due today${st.left !== null ? ` · ${countdown(st.left).toLowerCase()}` : ''}</p>
    <label class="opt">Exam or goal date <input type="date" id="exam" value="${examStr(t) || ''}"></label>
    <p class="small muted">${examStr(t) ? 'Every deck here is spaced to this date.' : 'No date: Recall spaces for retention a month out.'}</p>
    <div class="row">${(() => {
      const sv = savedSession(key, false), cr = savedSession(key, true);
      const study = `<button class="btn${st.left === 0 ? '' : ' primary'}" id="all" ${sv || st.due ? '' : 'disabled'}>${sv ? `Resume session (${sv.queue.length} left)` : `Study everything due (${st.due})`}</button>`;
      const cram = eve ? `<button class="btn${st.left === 0 ? ' primary' : ''}" id="cramall">${cr ? `Resume Cram (${cr.queue.length} left)` : `Cram all ${st.total}`}</button>` : '';
      return st.left === 0 ? cram + study : study + cram;
    })()}</div>
    <p class="small muted">${st.left === 0 ? 'Exam today: Cram runs every card once and leaves your schedule alone. Answer before you look.' : isVisual(t) ? 'Mixes cards from every deck. Mixed practice beat grouped practice for telling artists apart (Kornell & Bjork 2008).' : 'Runs the due cards from every deck in one session.'}</p>
    <h2 class="section">Decks</h2>
    ${t.decks.map((d, n) => `
      <div class="deck" data-n="${n}" tabindex="0" role="button">
        <div><b>${esc(d.title)}</b><span class="meta mono">${d.cards.length} cards · ${learnedCount(d)} learned</span></div>
        <span class="due mono">${dueCount(d)} due</span>
      </div>`).join('')}`;
  $('#up').onclick = home;
  $('#exam').onchange = e => { store.set('exam:' + t.id, e.target.value || null); topicView(t); };
  const refs = () => t.decks.flatMap(refsOf);
  $('#all').onclick = () => learn(refs(), false, false, t.title, () => topicView(t), key);
  if ($('#cramall')) $('#cramall').onclick = () => learn(refs(), false, true, t.title, () => topicView(t), key);
  app.querySelectorAll('.deck').forEach(el => pressable(el, () => deckView(t.decks[+el.dataset.n])));
  coachSee({ view: 'topic', topic: t });
}

// ---------- deck page ----------
function deckView(deck) {
  nav('#d/' + encodeURIComponent(deck.id)); crumb(deck.title); setView('deck');
  const last = examIn(deck.topic) === 0; // on exam day Cram is the main button
  const tests = store.get('tests:' + deck.id, []);
  const hist = tests.slice(-8).reverse().map(t =>
    `<tr><td>${new Date(t.at).toLocaleDateString()}</td><td>${t.predicted}%</td><td>${t.actual}%</td><td>${t.actual - t.predicted > 0 ? '+' : ''}${t.actual - t.predicted}</td></tr>`).join('');
  app.innerHTML = `
    <p class="eyebrow"><button class="link" id="up">${esc(deck.topic.title)}</button></p>
    <h1>${esc(deck.title)}</h1>
    <p class="muted stat">${deck.cards.length} cards · ${dueCount(deck)} due today</p>
    <label class="opt"><input type="checkbox" id="flip"> Answer with the term (show definition first)</label>
    <div class="row">
      <button class="btn${last ? '' : ' primary'}" id="learn">${savedSession(deck.id, false) ? `Resume Learn (${savedSession(deck.id, false).queue.length} left)` : 'Learn (due cards)'}</button>
      <button class="btn${last ? ' primary' : ''}" id="cram">${savedSession(deck.id, true) ? `Resume Cram (${savedSession(deck.id, true).queue.length} left)` : 'Cram all'}</button>
      <button class="btn" id="test">Blank-page test</button>
      <button class="btn" id="cards">Flip cards</button>
    </div>
    <p class="small muted"><b>Learn</b>: recall each card to criterion, then it comes back on a schedule set by your exam date. <b>Cram</b>: every card once, last day only. <b>Test</b>: predict, then prove it. <a href="RESEARCH.md" target="_blank" rel="noopener">Why it works this way</a></p>
    ${(() => { const L = store.get('log', []).filter(x => x.title === deck.title).slice(-6).reverse(); return L.length ? `<h2>Study sessions</h2><table><tr><th>Date</th><th>Cards</th><th>Misses</th><th>Min</th></tr>${L.map(x => `<tr><td>${new Date(x.at).toLocaleDateString()}</td><td>${x.cards}</td><td>${x.misses}</td><td>${x.mins}</td></tr>`).join('')}</table>` : ''; })()}
    ${hist ? `<h2>Test history</h2><table><tr><th>Date</th><th>Predicted</th><th>Actual</th><th>Gap</th></tr>${hist}</table>` : ''}
    ${deck.source === 'local' ? '<div class="row"><button class="btn" id="dl">Copy deck file (to add to the repo)</button><button class="btn" id="del">Delete deck</button></div>' : ''}`;
  const flip = () => $('#flip').checked;
  $('#up').onclick = () => topicView(deck.topic);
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
      app.innerHTML = `<h1>Nothing due</h1><p class="muted">Every card is scheduled for later. Recall it then, not now: the gap is what makes it stick.</p><button class="btn" id="back">Back</button>`;
      $('#back').onclick = back; coachSee({ ...ctx, view: 'nothing' }); return;
    }
    items.forEach(r => { need.set(r, cram ? 1 : criterion(r.deck, r.i)); got.set(r, 0); });
    queue = shuffle(items);
    ev('study', { topic: topic && topic.id, deck: soloDeck ? soloDeck.id : null, mixed: deckIds.length > 1, cram: !!cram });
  }
  const totalNeed = items.reduce((t, r) => t + need.get(r), 0);
  let lastAct = Date.now(), lastPct = (progress / totalNeed) * 100, noGuess = 0, noElab = 0;
  const tick = () => { const n = Date.now(); active += Math.min(n - lastAct, 5 * 60000); lastAct = n; };
  const save = () => store.set(sk, {
    items: items.map(r => [r.deck.id, cid(r.deck, r.i)]), need: items.map(r => need.get(r)), got: items.map(r => got.get(r)),
    queue: queue.map(r => items.indexOf(r)), progress, misses, active, started, flip, title, at: Date.now() });
  const missedNow = new Set(); let undo = null;
  const later = (r, gap) => queue.splice(Math.min(gap, queue.length), 0, r);
  // card leaves to the right (got it) or left (missed), then the next one deals in
  const leave = (dir, then) => {
    const c = app.querySelector('.card');
    if (!c || reduceMotion()) return then();
    c.style.transition = ''; c.style.transform = '';
    c.classList.add(dir > 0 ? 'out-good' : 'out-miss');
    setTimeout(then, 260);
  };
  const next = () => {
    if (!queue.length) {
      store.del(sk);
      const mins = Math.max(1, Math.round(active / 60000));
      logSession({ at: Date.now(), title, cards: items.length, misses, mins, cram: !!cram, key, topic: topic && topic.id });
      const nextDueAt = cram ? null : Math.min(...items.map(r => (srs(r.deck)[r.i] || {}).due || Infinity));
      setView('done');
      app.innerHTML = `<div class="done-mark" aria-hidden="true"><i></i></div>
        <h1>Session done</h1><p class="stat mono"><span data-count="${items.length}">${items.length}</span> cards to criterion · ${misses} misses · ${mins} min</p>
        <p class="small muted">${cram ? 'Cram does not change the schedule.' : examIn(topic) === 0 ? 'Exam today, so these stay available for another pass.' : 'Each card is now scheduled for its next relearning session.'} Saved to your history.</p>
        <button class="btn primary" id="back">Back</button>`;
      $('#back').onclick = back;
      coachSee({ ...ctx, view: 'done', at: Date.now(), next: isFinite(nextDueAt) ? nextDueAt : null });
      return;
    }
    save();
    const r = queue[0]; const { deck, i } = r; const { q, a, img, aImg } = sides(deck, i, flip);
    const prior = srs(deck)[i]; const isNew = !prior || !prior.sessions;
    const firstTry = isNew && got.get(r) === 0 && !missedNow.has(r);
    const pct = (progress / totalNeed) * 100;
    crumb(`${title} · ${cram ? 'Cram' : 'Learn'} · ${got.get(r)}/${need.get(r)} correct`);
    app.innerHTML = `
      <div class="progress" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${lastPct}%"></i></div>
      <div class="card deal">${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
        ${firstTry ? '<p class="small muted">New card: guess before you look, even if you have no idea. A wrong guess still helps you learn it.</p>' : ''}
        <textarea id="ans" aria-label="Your answer" placeholder="${firstTry ? 'Your best guess' : 'Answer from memory first. Type it or say it out loud.'}"></textarea>
        <div class="act"><div class="row tight"><button class="btn primary" id="show">Reveal <span class="kbd">enter</span></button>${pips(got.get(r), need.get(r))}</div></div></div></div>
      <div class="row"><button class="btn ghost" id="pause">Save and exit</button>${undo ? '<button class="btn ghost" id="undo">Undo last card</button>' : ''}<span class="small muted" style="align-self:center">Progress saves after every card.</span></div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const bar = app.querySelector('.progress i'); if (bar) bar.style.width = pct + '%'; }));
    lastPct = pct;
    coachSee(ctx);
    $('#pause').onclick = () => { tick(); save(); back(); };
    if (undo) $('#undo').onclick = () => {
      const u = undo; undo = null;
      queue = u.queue; got.set(u.r, u.got); progress = u.progress; misses = u.misses; u.missed ? missedNow.add(u.r) : missedNow.delete(u.r);
      if (!cram) { const sv = srs(u.r.deck); if (u.srs) sv[u.r.i] = u.srs; else delete sv[u.r.i]; saveSrs(u.r.deck, sv); }
      next();
    };
    const ans = $('#ans'); ans.focus({ preventScroll: true });
    ans.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#show').click(); } };
    $('#show').onclick = () => {
      const typed = ans.value.trim(); const j = judgeHTML(a);
      if (firstTry && !typed && ++noGuess === 3) Coach.push({
        key: `guess:${key}:${started}`, prio: 88,
        title: 'Guess first, even blind',
        body: 'You\'ve revealed three new cards without a guess. Type anything. Students who guessed and got it wrong still scored 75% vs 56% for extra study time.',
        src: Coach.SRC.guess });
      const askElab = isNew && got.get(r) === 0 || missedNow.has(r);
      const card = app.querySelector('.card');
      card.classList.remove('deal'); card.classList.add('revealed');
      card.innerHTML = `${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
        ${typed ? `<div class="yours">You said: ${esc(typed)}</div>` : ''}${aImg}${j.html}
        ${elabHTML(deck, i, askElab)}
        <div class="act"><div class="row"><button class="btn again" id="no">Missed <span class="kbd">←</span></button><button class="btn good" id="yes">Got it all <span class="kbd">enter</span></button>${j.multi ? '<span class="small muted keys">Press 1–9 to check parts, then enter.</span>' : ''}</div></div></div>`;
      wireElab(deck, i);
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
      const mark = () => { undo = { r, queue: queue.slice(), got: got.get(r), progress, misses, missed: missedNow.has(r), srs: srs(deck)[i] }; };
      const miss = () => { mark(); document.onkeydown = null; checkElab(); tick(); queue.shift(); misses++; missedNow.add(r); if (!cram) markMissed(deck, i); later(r, 3); leave(-1, next); };
      const hit = () => {
        if (yes.disabled) { nudge(yes); return; }
        mark(); document.onkeydown = null; checkElab(); tick(); queue.shift();
        // With no other card left to put in between, another repeat would be back to back, and massed repeats
        // added nothing over one recall (RESEARCH.md #10). Finish the card here.
        const n = queue.length ? 1 : need.get(r) - got.get(r);
        got.set(r, got.get(r) + n); progress += n;
        if (got.get(r) >= need.get(r)) { if (!cram) finishCard(deck, i); }
        else later(r, 5);
        leave(1, next);
      };
      $('#no').onclick = miss; yes.onclick = hit;
      document.onkeydown = e => {
        if (e.target.closest && e.target.closest('textarea,input[type=text]')) return;
        // Enter reveals, Enter again means got it. Holding the key down doesn't count, and Undo covers a slip.
        if (e.key === 'ArrowRight' || (e.key === 'Enter' && !e.repeat && !(e.target.closest && e.target.closest('button,a,input')))) { e.preventDefault(); hit(); }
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
// touch: drag the revealed card right for Got it, left for Missed
function swipe(card, right, left, canRight) {
  let x0 = null, dx = 0;
  card.onpointerdown = e => {
    if (e.pointerType === 'mouse' || e.target.closest('textarea,input,label,button,a')) return;
    x0 = e.clientX; dx = 0; card.style.transition = 'none';
  };
  card.onpointermove = e => {
    if (x0 === null) return; dx = e.clientX - x0;
    if (dx > 0 && !canRight()) dx = dx * 0.25;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
    card.dataset.lean = dx > 40 ? 'good' : dx < -40 ? 'miss' : '';
  };
  const end = () => {
    if (x0 === null) return; x0 = null; card.style.transition = ''; card.dataset.lean = '';
    if (dx > 90 && canRight()) right(); else if (dx < -90) left(); else card.style.transform = '';
  };
  card.onpointerup = end; card.onpointercancel = end;
}

// ---------- blank-page test ----------
// Predict first, then answer every card cold. Students' predictions don't track how much they've learned
// (Karpicke & Roediger 2008; Kornell & Bjork 2008), so the gap is shown and kept.
function testView(deck, flip) {
  nav('#study'); crumb(deck.title + ' · Test'); setView('test'); coachSee({ view: 'test', deck, topic: deck.topic });
  app.innerHTML = `
    <h1>Blank-page test</h1>
    <p>Before you start: what percent of these ${deck.cards.length} cards will you get fully right? Your guess goes next to your real score.</p>
    <input type="number" id="pred" min="0" max="100" inputmode="numeric" aria-label="Predicted percent right" placeholder="Predicted %">
    <div class="row"><button class="btn primary" id="go">Start</button><button class="btn" id="quit">Back</button></div>`;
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
        app.innerHTML = `
          <h1 class="big mono"><span data-count="${actual}" data-suffix="%">${actual}%</span></h1>
          <p class="stat">Predicted ${predicted}% · actual ${actual}% · gap ${actual - predicted > 0 ? '+' : ''}${actual - predicted}</p>
          <p>${wrong.length ? `${wrong.length} missed. ${wrong.length === 1 ? 'It\'s' : 'They\'re'} due now in Learn.` : 'Every card right. Keep your relearning sessions until the exam.'}</p>
          <div class="row"><button class="btn primary" id="miss">Learn the ${wrong.length} missed</button><button class="btn" id="back">Back</button></div>`;
        $('#back').onclick = () => deckView(deck);
        $('#miss').onclick = () => { store.del(sessionKey(deck.id, false)); learn(refsOf(deck), flip, false, deck.title, () => deckView(deck), deck.id); };
        if (!wrong.length) $('#miss').remove();
        coachSee({ view: 'testdone', deck, topic: deck.topic });
        return;
      }
      const i = order[k]; const { q, a, img, aImg } = sides(deck, i, flip);
      app.innerHTML = `
        <div class="progress" role="progressbar" aria-label="Test progress" aria-valuemin="0" aria-valuemax="${order.length}" aria-valuenow="${k}"><i style="width:${(k / order.length) * 100}%"></i></div>
        <div class="card">${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
          <textarea id="ans" aria-label="Your answer" placeholder="Write the full answer from memory"></textarea>
          <div class="act"><div class="row"><button class="btn primary" id="show">Check</button></div></div></div></div>`;
      app.insertAdjacentHTML('beforeend', `<div class="row"><button class="btn ghost" id="quit">Quit test</button><span class="small muted" style="align-self:center">Card ${k + 1} of ${order.length}. Quitting keeps your misses but saves no score.</span></div>`);
      $('#quit').onclick = () => { wrong.forEach(i => markMissed(deck, i)); deckView(deck); };
      $('#ans').focus();
      $('#show').onclick = () => {
        const typed = $('#ans').value.trim(); const j = judgeHTML(a);
        app.querySelector('.card').innerHTML = `${img}<div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
          <div class="yours">You wrote: ${esc(typed || '(nothing)')}</div>${aImg}${j.html}
          <div class="act"><div class="row"><button class="btn again" id="no">Wrong</button><button class="btn good" id="yes">Right</button></div></div></div>`;
        const yes = $('#yes');
        if (j.multi) { const boxes = [...app.querySelectorAll('[data-part]')]; const sync = () => { yes.disabled = !boxes.every(b => b.checked); yes.style.opacity = yes.disabled ? .4 : 1; }; boxes.forEach(b => b.onchange = sync); sync(); }
        yes.onclick = () => { right++; k++; step(); };
        $('#no').onclick = () => { wrong.push(i); k++; step(); };
      };
    };
    step();
  };
}

// ---------- flip cards ----------
function flipCards(deck, flip) {
  nav('#study'); setView('flip'); ev('flip', { topic: deck.topic && deck.topic.id, deck: deck.id });
  coachSee({ view: 'flip', deck, topic: deck.topic });
  const order = deck.cards.map((_, i) => i); let k = 0, shown = false;
  const draw = () => {
    const { q, a, img, aImg } = sides(deck, order[k], flip);
    crumb(`${deck.title} · ${k + 1}/${order.length}`);
    app.innerHTML = `
      <div class="card${shown ? ' flipped' : ''}" id="c">
        ${img}
        <div class="cbody"><div class="face" role="heading" aria-level="1">${esc(q)}</div>
        ${shown ? `<div class="back">${aImg}${esc(a)}</div>` : ''}</div>
      </div>
      <div class="row"><button class="btn" id="p">Prev</button><button class="btn primary" id="f">Flip <span class="kbd">space</span></button><button class="btn" id="n">Next</button><button class="btn" id="back">Done</button></div>
      <p class="small muted">Flipping is closer to rereading than to recall. In Roediger & Karpicke (2006), restudying won at 5 minutes and lost at 2 days and 1 week. Use Learn or Test before an exam.</p>`;
    $('#f').onclick = () => { shown = !shown; draw(); };
    $('#n').onclick = () => { k = (k + 1) % order.length; shown = false; draw(); };
    $('#p').onclick = () => { k = (k - 1 + order.length) % order.length; shown = false; draw(); };
    $('#back').onclick = () => { document.onkeydown = null; deckView(deck); };
    document.onkeydown = e => { if (e.target.closest && e.target.closest('button,a') && e.key === ' ') return; if (e.key === ' ') { e.preventDefault(); shown = !shown; draw(); } if (e.key === 'ArrowRight') $('#n').click(); if (e.key === 'ArrowLeft') $('#p').click(); };
  };
  draw();
}

// ---------- import ----------
function importView() {
  nav('#study'); crumb('Import'); setView('import'); coachSee({ view: 'import' });
  app.innerHTML = `
    <h1>Import a deck</h1>
    <p class="small">In Quizlet: open the set, click <b>⋯</b> then <b>Export</b>, keep "Tab" between term and definition and "New line" between cards, then copy. Paste below.</p>
    <p class="small muted">Images: start a term with <code>img:URL |</code> to show a picture on the front, e.g. <code>img:https://.../olmec.jpg | Focus work 1</code>.</p>
    <input type="text" id="topic" aria-label="Topic" placeholder="Topic (e.g. Countries, ACCT Exam 3)">
    <p></p>
    <input type="text" id="title" aria-label="Deck name" placeholder="Deck name">
    <p></p>
    <textarea id="raw" aria-label="Cards to import" style="min-height:220px" placeholder="term&#9;definition"></textarea>
    <div class="row"><button class="btn primary" id="save">Save deck</button><button class="btn" id="back">Cancel</button></div>
    <p id="msg" class="small muted" role="status"></p>`;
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
    app.innerHTML = keys.length ? `<h1>Restore this backup?</h1><p>It replaces all Recall progress in this browser with the backup. This can't be undone, so back up this device first if it has progress you want.</p>
      <div class="row"><button class="btn primary" id="yes">Replace progress</button><button class="btn" id="back">Cancel</button></div>`
      : `<h1>That isn't a Recall backup</h1><p>Pick the recall-progress.json file that Back up progress saved. Nothing was changed.</p><div class="row"><button class="btn primary" id="back">Back</button></div>`;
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
