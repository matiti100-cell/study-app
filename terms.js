/* Terms tab: Hebrew/English flashcards with spaced repetition (simplified SM-2).
   Uses globals from app.js: state, $, esc, save, loadJSON, todayISO, subjects(). */
"use strict";

const NEW_PER_DAY = 20;
const DIRS = { he: "עברית → אנגלית + הגדרה", en: "אנגלית → עברית + הגדרה", def: "הגדרה → מונח" };
const RATINGS = [
  { key: "again", label: "שוב", hint: "לא ידעתי" },
  { key: "hard", label: "קשה", hint: "בקושי" },
  { key: "good", label: "טוב", hint: "ידעתי" },
  { key: "easy", label: "קל", hint: "בקלות" },
];
const tm = { all: null, opts: null, session: null };

function addDaysISO(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
const srsAll = () => (state.progress.srs ||= {});
const srsOf = id => srsAll()[id];
const isDue = id => { const s = srsOf(id); return !!s && s.due <= todayISO(); };
const isNew = id => !srsOf(id);

function newToday() {
  const n = (state.progress.srsNew ||= { date: "", count: 0 });
  if (n.date !== todayISO()) { n.date = todayISO(); n.count = 0; }
  return n;
}

// next interval (days) for a rating, without mutating
function preview(id, rating) {
  const s = srsOf(id) || { reps: 0, ef: 2.5, ivl: 0 };
  if (rating === "again") return 0;
  if (rating === "hard") return Math.max(1, Math.round((s.ivl || 1) * 1.2));
  let ivl = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.round(s.ivl * s.ef);
  if (rating === "easy") ivl = Math.round(ivl * 1.3) + 1;
  return Math.max(1, ivl);
}
function rate(id, rating) {
  const s = srsOf(id) || { reps: 0, ef: 2.5, ivl: 0 };
  const ivl = preview(id, rating);
  if (rating === "again") { s.reps = 0; s.ef = Math.max(1.3, s.ef - 0.2); s.lapses = (s.lapses || 0) + 1; }
  else if (rating === "hard") { s.reps += 1; s.ef = Math.max(1.3, s.ef - 0.15); }
  else if (rating === "good") { s.reps += 1; }
  else { s.reps += 1; s.ef = Math.min(3, s.ef + 0.15); }
  s.ivl = ivl;
  s.due = addDaysISO(todayISO(), ivl);
  srsAll()[id] = s;
  save();
}
const ivlLabel = d => (d === 0 ? "עכשיו" : d === 1 ? "מחר" : d < 30 ? `${d} ימים` : `${Math.round(d / 30)} חודשים`);

/* ---------- data + filters ---------- */
async function openTerms() {
  const root = $("#terms-root");
  if (!tm.all) {
    try { tm.all = await loadJSON("/data/terms/terms.json"); }
    catch (e) { root.innerHTML = `<div class="panel empty-quiz">לא הצלחתי לטעון מונחים (${esc(e.message)}).</div>`; return; }
  }
  if (!tm.opts) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("yedah.termsOpts") || "null"); } catch {}
    tm.opts = Object.assign({ subjects: subjects().map(t => t.id), sections: null, onlyNew: true, dir: "he", q: "" }, saved || {});
  }
  if (tm.session && !tm.session.done) renderCard(); else renderTermsHome();
}
function saveOpts() { try { localStorage.setItem("yedah.termsOpts", JSON.stringify({ ...tm.opts, q: "" })); } catch {} }

function filtered() {
  const o = tm.opts;
  return tm.all.filter(t => o.subjects.includes(t.subject) && (!o.sections || o.sections.includes(t.section)) && (!o.onlyNew || !t.inCourse));
}

/* ---------- home ---------- */
function renderTermsHome() {
  const o = tm.opts, root = $("#terms-root");
  const pool = filtered();
  const due = pool.filter(t => isDue(t.id));
  const fresh = pool.filter(t => isNew(t.id));
  const learned = pool.filter(t => !isNew(t.id) && !isDue(t.id));
  const newLeft = Math.max(0, NEW_PER_DAY - newToday().count);
  const sessionSize = due.length + Math.min(newLeft, fresh.length);
  const withTerms = new Set(tm.all.map(t => t.subject));

  const subjChips = subjects().filter(t => withTerms.has(t.id)).map(t =>
    `<button class="choice ${t.id}" data-subj="${t.id}" aria-pressed="${o.subjects.includes(t.id)}">${esc(t.name)}</button>`).join("");
  const secChips = subjects().filter(t => o.subjects.includes(t.id)).flatMap(t => t.sections.map(s => {
    const n = tm.all.filter(x => x.section === s.id).length;
    return n ? `<button class="choice ${t.id}" data-sec="${s.id}" aria-pressed="${!o.sections || o.sections.includes(s.id)}">${esc(s.name)}<small>${n}</small></button>` : "";
  })).join("");

  const q = o.q.trim().toLowerCase();
  const list = pool.filter(t => !q || `${t.he} ${t.en} ${t.def}`.toLowerCase().includes(q));
  const status = t => isNew(t.id) ? `<span class="tstat new">חדש</span>` : isDue(t.id) ? `<span class="tstat due">לחזרה</span>` : `<span class="tstat ok">עד ${fmt(srsOf(t.id).due)}</span>`;

  root.innerHTML = `
    <div class="stats">
      <div class="panel stat"><div class="v num">${due.length}</div><div class="k">לחזרה היום</div></div>
      <div class="panel stat"><div class="v num">${fresh.length}</div><div class="k">חדשים (עד ${NEW_PER_DAY} ביום)</div></div>
      <div class="panel stat"><div class="v num">${learned.length}</div><div class="k">בזיכרון</div></div>
      <div class="panel stat"><div class="v num">${pool.length}</div><div class="k">מונחים בבחירה</div></div>
    </div>
    <div class="panel setup">
      <h2>כרטיסיות</h2>
      <div class="field"><span class="label">נושאים</span><div class="choice-row">${subjChips}</div></div>
      <div class="field"><span class="label">חלקים</span><div class="choice-row">${secChips || '<span class="muted">בחר/י נושא</span>'}</div></div>
      <div class="field"><span class="label">אילו מונחים</span><div class="choice-row">
        <button class="choice" data-only="1" aria-pressed="${o.onlyNew}">רק מה שאין בכרטיסיות הקורס</button>
        <button class="choice" data-only="0" aria-pressed="${!o.onlyNew}">כל המונחים</button></div></div>
      <div class="field"><span class="label">כיוון</span><div class="choice-row">${Object.entries(DIRS).map(([k, v]) => `<button class="choice" data-dir="${k}" aria-pressed="${o.dir === k}">${v}</button>`).join("")}</div></div>
      <div class="start-row">
        <span class="muted">${sessionSize ? `${due.length} לחזרה + ${Math.min(newLeft, fresh.length)} חדשים` : fresh.length ? "סיימת את המכסה של מונחים חדשים להיום" : "אין כרטיסים לחזרה כרגע 🎉"}</span>
        <button class="btn" id="terms-start" ${sessionSize ? "" : "disabled"}>התחלה</button>
      </div>
    </div>
    <div class="panel term-list">
      <div class="term-list-head"><h2>כל המונחים</h2><input id="terms-q" type="search" placeholder="סינון…" value="${esc(o.q)}" aria-label="סינון מונחים"></div>
      <table class="tl"><thead><tr><th>עברית</th><th>English</th><th>הגדרה</th><th>חלק</th><th></th></tr></thead>
      <tbody>${list.map(t => `<tr><td><b>${rich(t.he)}</b></td><td class="en">${rich(t.en)}</td><td>${rich(t.def)}</td><td class="muted">${esc(t.sectionName)}${t.inCourse ? ' <span class="tstat course" title="מופיע גם במילון המונחים של הקורס">בקורס</span>' : ""}</td><td>${status(t)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">אין מונחים</td></tr>`}</tbody></table>
    </div>`;

  root.querySelectorAll("[data-subj]").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.subj;
    o.subjects = o.subjects.includes(id) ? o.subjects.filter(x => x !== id) : [...o.subjects, id];
    o.sections = null; saveOpts(); renderTermsHome();
  }));
  root.querySelectorAll("[data-sec]").forEach(b => b.addEventListener("click", () => {
    const all = tm.all.filter(t => o.subjects.includes(t.subject)).map(t => t.section);
    const cur = new Set(o.sections || all);
    cur.has(b.dataset.sec) ? cur.delete(b.dataset.sec) : cur.add(b.dataset.sec);
    o.sections = [...cur]; saveOpts(); renderTermsHome();
  }));
  root.querySelectorAll("[data-only]").forEach(b => b.addEventListener("click", () => { o.onlyNew = b.dataset.only === "1"; saveOpts(); renderTermsHome(); }));
  root.querySelectorAll("[data-dir]").forEach(b => b.addEventListener("click", () => { o.dir = b.dataset.dir; saveOpts(); renderTermsHome(); }));
  const qi = $("#terms-q");
  qi.addEventListener("input", () => { o.q = qi.value; const pos = qi.selectionStart; renderTermsHome(); const n = $("#terms-q"); n.focus(); n.setSelectionRange(pos, pos); });
  $("#terms-start")?.addEventListener("click", () => {
    const shuffleArr = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const queue = [...shuffleArr(due), ...shuffleArr(fresh).slice(0, newLeft)].map(t => t.id);
    tm.session = { queue, flipped: false, done: false, seen: 0, right: 0, total: queue.length };
    renderCard();
  });
}

/* ---------- study ---------- */
function cardFaces(t, dir) {
  const he = `<div class="cf-he">${rich(t.he)}</div>`, en = `<div class="cf-en">${rich(t.en)}</div>`, def = `<div class="cf-def">${rich(t.def)}</div>`;
  if (dir === "he") return { front: he, back: en + def };
  if (dir === "en") return { front: en, back: he + def };
  return { front: def, back: he + en };
}

function renderCard() {
  const s = tm.session, root = $("#terms-root");
  if (!s.queue.length) {
    s.done = true;
    root.innerHTML = `<div class="panel result-hero"><div class="score">✓</div><div><div style="font-weight:700">סיימת את הכרטיסים להיום</div>
      <div class="muted" style="font-size:.85rem">${s.seen} תשובות · ${s.right} "ידעתי" בפעם הראשונה. הכרטיסים יחזרו לפי הלו״ז של החזרה המרווחת.</div></div>
      <span style="flex:1"></span><button class="btn" id="t-back">חזרה</button></div>`;
    $("#t-back").addEventListener("click", () => { tm.session = null; renderTermsHome(); });
    return;
  }
  const t = tm.all.find(x => x.id === s.queue[0]);
  const f = cardFaces(t, tm.opts.dir);
  const subj = state.schedule.topics.find(x => x.id === t.subject);
  root.innerHTML = `
    <div class="flash-top"><span class="subj-chip ${t.subject}">${esc(subj.name)}</span><span class="muted">${esc(t.sectionName)}</span>
      <span style="flex:1"></span><span class="muted num">נותרו ${s.queue.length}</span><button class="btn secondary" id="t-quit">יציאה</button></div>
    <div class="q-progress"><span style="width:${(100 * (s.total - s.queue.length)) / Math.max(1, s.total)}%"></span></div>
    <button class="panel flashcard ${s.flipped ? "flipped" : ""}" id="t-card" aria-label="${s.flipped ? "צד אחורי" : "לחיצה להפיכה"}">
      <div class="cf-front">${f.front}</div>
      ${s.flipped ? `<div class="cf-sep"></div><div class="cf-back">${f.back}</div>` : `<div class="cf-hint">לחיצה או רווח להפיכה</div>`}
    </button>
    ${s.flipped ? `<div class="rate-row">${RATINGS.map((r, k) => `<button class="rate-btn ${r.key}" data-r="${r.key}"><b>${r.label}</b><small>${ivlLabel(preview(t.id, r.key))}</small><kbd>${k + 1}</kbd></button>`).join("")}</div>` : ""}`;
  $("#t-card").addEventListener("click", () => { if (!s.flipped) { s.flipped = true; renderCard(); } });
  $("#t-quit").addEventListener("click", () => { tm.session = null; renderTermsHome(); });
  root.querySelectorAll("[data-r]").forEach(b => b.addEventListener("click", () => answer(b.dataset.r)));
}

function answer(r) {
  const s = tm.session, id = s.queue.shift();
  const wasNew = isNew(id);
  if (wasNew) newToday().count += 1;
  if (!s.retry?.includes(id) && r !== "again") s.right += 1;
  rate(id, r);
  s.seen += 1;
  if (r === "again") { (s.retry ||= []).push(id); s.queue.splice(Math.min(3, s.queue.length), 0, id); }
  s.flipped = false;
  renderCard();
}

document.addEventListener("keydown", e => {
  if ($("#tab-terms").hidden || !tm.session || tm.session.done || e.target.matches?.("input, textarea")) return;
  if ((e.key === " " || e.key === "Enter") && !tm.session.flipped) { e.preventDefault(); tm.session.flipped = true; renderCard(); }
  else if (tm.session.flipped && ["1", "2", "3", "4"].includes(e.key)) answer(RATINGS[Number(e.key) - 1].key);
});
