/* Questions tab: setup → practice / timed mock / mistakes bank → review.
   Uses globals from app.js: state, $, esc, save, loadJSON, SUBJECT_NAMES, subjects(). */
"use strict";

const LETTERS = ["א", "ב", "ג", "ד", "ה"];
const MODES = { practice: "תרגול", timed: "מבחן מתוזמן", mistakes: "בנק טעויות" };
const SECONDS_PER_Q = 90; // 120 questions in 180 minutes
const quiz = { all: null, setup: null, run: null, timer: null };

/* ---------- data ---------- */
function answersLog() { return (state.progress.answers ||= {}); }
function feedbackLog() { return (state.progress.qfeedback ||= {}); }
function inMistakes(q) { const a = answersLog()[q.id]; return !!(a && a.wrongEver && a.streak < 2); }

function recordAnswer(q, correct) {
  const log = answersLog();
  const a = (log[q.id] ||= { n: 0, correct: 0, streak: 0, wrongEver: false });
  a.n += 1;
  if (correct) { a.correct += 1; a.streak += 1; } else { a.streak = 0; a.wrongEver = true; }
  a.last = correct;
  a.at = new Date().toISOString().slice(0, 16);
}

// accuracy per syllabus subsection id ("A5.3") – used by the Topics tab
function accuracyBySyl() {
  const out = {};
  for (const q of quiz.all || []) {
    const a = answersLog()[q.id];
    if (!a || !a.n || !q.syl) continue;
    const o = (out[q.syl] ||= { n: 0, correct: 0 });
    o.n += a.n; o.correct += a.correct;
  }
  return out;
}

async function loadQuestions() {
  if (!quiz.all) quiz.all = await loadJSON("/api/questions");
  return quiz.all;
}

/* ---------- setup screen ---------- */
async function openQuiz() {
  const root = $("#quiz-root");
  try { await loadQuestions(); }
  catch (e) { root.innerHTML = `<div class="panel empty-quiz">לא הצלחתי לטעון שאלות (${esc(e.message)}).</div>`; return; }
  if (quiz.run && !quiz.run.finished) { renderQuestion(); return; }
  renderSetup();
}

function defaultSetup() {
  const withQ = new Set(quiz.all.map(q => q.subject));
  return { subjects: new Set(subjects().filter(t => withQ.has(t.id)).map(t => t.id)), sections: null, mode: "practice", count: 10 };
}

function poolFor(s) {
  return quiz.all.filter(q => s.subjects.has(q.subject) && (!s.sections || s.sections.has(q.section)) && (s.mode !== "mistakes" || inMistakes(q)));
}

function renderSetup() {
  const s = (quiz.setup ||= defaultSetup());
  const root = $("#quiz-root");
  const countBy = (k, v) => quiz.all.filter(q => q[k] === v).length;
  const pool = poolFor(s);
  const n = s.count === "all" ? pool.length : Math.min(s.count, pool.length);

  const log = answersLog();
  const answered = quiz.all.filter(q => log[q.id]?.n);
  const totalN = answered.reduce((k, q) => k + log[q.id].n, 0), totalC = answered.reduce((k, q) => k + log[q.id].correct, 0);
  const mistakes = quiz.all.filter(inMistakes).length;
  const drafts = quiz.all.filter(q => q.status === "draft").length;
  const rated = quiz.all.filter(q => feedbackLog()[q.id]).length;

  const subjChips = subjects().map(t => {
    const c = countBy("subject", t.id);
    return `<button class="choice ${t.id}" data-subj="${t.id}" aria-pressed="${s.subjects.has(t.id)}" ${c ? "" : "disabled"}>${esc(t.name)}<small>${c}</small></button>`;
  }).join("");
  const secChips = subjects().filter(t => s.subjects.has(t.id)).flatMap(t => t.sections.map(sec => {
    const c = countBy("section", sec.id);
    const on = !s.sections || s.sections.has(sec.id);
    return c ? `<button class="choice ${t.id}" data-sec="${sec.id}" aria-pressed="${on}">${esc(sec.name)}<small>${c}</small></button>` : "";
  })).join("");

  root.innerHTML = `
    <div class="stats">
      <div class="panel stat"><div class="v num">${quiz.all.length}</div><div class="k">שאלות במאגר</div></div>
      <div class="panel stat"><div class="v num">${totalN}</div><div class="k">תשובות שנתת</div></div>
      <div class="panel stat"><div class="v num">${totalN ? Math.round((100 * totalC) / totalN) + "%" : "—"}</div><div class="k">דיוק כולל</div></div>
      <div class="panel stat"><div class="v num">${mistakes}</div><div class="k">בבנק הטעויות</div></div>
    </div>
    <div class="panel setup">
      <h2>תרגול חדש</h2>
      <div class="field"><span class="label">נושאים</span><div class="choice-row">${subjChips}</div></div>
      <div class="field"><span class="label">חלקים</span><div class="choice-row">${secChips || '<span class="muted">בחר/י נושא</span>'}</div></div>
      <div class="field"><span class="label">מצב</span><div class="choice-row">${Object.entries(MODES).map(([k, v]) => `<button class="choice" data-mode="${k}" aria-pressed="${s.mode === k}">${v}</button>`).join("")}</div></div>
      <div class="field"><span class="label">מספר שאלות</span><div class="choice-row">${[10, 20, 30, "all"].map(c => `<button class="choice" data-count="${c}" aria-pressed="${s.count === c}">${c === "all" ? "הכל" : c}</button>`).join("")}</div></div>
      <div class="start-row">
        <span class="muted">${n ? `${n} שאלות${s.mode === "timed" ? ` · ${Math.round((n * SECONDS_PER_Q) / 60)} דקות (קצב המבחן)` : ""}` : s.mode === "mistakes" ? "אין כרגע שאלות בבנק הטעויות לבחירה הזו" : "אין שאלות לבחירה הזו"}</span>
        <button class="btn" id="quiz-start" ${n ? "" : "disabled"}>התחלה</button>
      </div>
    </div>
    ${drafts ? `<p class="hint">${drafts} שאלות ממתינות לאישור שלך (דירגת ${rated}). אחרי כל שאלה יש 👍/👎 והערה – אני קורא אותן לפני שאני כותב את הקבוצה הבאה.</p>` : ""}`;

  root.querySelectorAll("[data-subj]").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.subj;
    s.subjects.has(id) ? s.subjects.delete(id) : s.subjects.add(id);
    s.sections = null; renderSetup();
  }));
  root.querySelectorAll("[data-sec]").forEach(b => b.addEventListener("click", () => {
    const all = quiz.all.filter(q => s.subjects.has(q.subject)).map(q => q.section);
    if (!s.sections) s.sections = new Set(all);
    const id = b.dataset.sec;
    s.sections.has(id) ? s.sections.delete(id) : s.sections.add(id);
    renderSetup();
  }));
  root.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => { s.mode = b.dataset.mode; renderSetup(); }));
  root.querySelectorAll("[data-count]").forEach(b => b.addEventListener("click", () => { s.count = b.dataset.count === "all" ? "all" : Number(b.dataset.count); renderSetup(); }));
  $("#quiz-start").addEventListener("click", () => startRun(pool, n, s.mode));
}

/* ---------- running a set ---------- */
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function startRun(pool, n, mode) {
  // mistakes first by oldest, otherwise random
  const picked = shuffle([...pool]).slice(0, n).map(q => ({ q, order: shuffle(q.options.map((_, i) => i)), chosen: null }));
  quiz.run = { mode, items: picked, i: 0, finished: false, endsAt: mode === "timed" ? Date.now() + n * SECONDS_PER_Q * 1000 : null };
  if (mode === "timed") startTimer();
  renderQuestion();
  window.scrollTo({ top: 0 });
}

function startTimer() {
  clearInterval(quiz.timer);
  quiz.timer = setInterval(() => {
    const el = $("#q-timer");
    const left = Math.max(0, Math.round((quiz.run.endsAt - Date.now()) / 1000));
    if (el) { el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; el.classList.toggle("low", left < 120); }
    if (!left) finishRun();
  }, 500);
}

function figureHTML(f) {
  if (!f) return "";
  const clip = f.clip ? `&clip=${f.clip.join(",")}` : "";
  const src = f.slide ? `/api/slide?s=${encodeURIComponent(f.section)}&n=${f.slide}${clip}` : `/api/figure?b=${f.book}&p=${f.pdf}${clip}`;
  return `<figure class="q-fig"><a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${esc(f.caption || "איור מהספר")}" loading="lazy"></a>${f.caption ? `<figcaption dir="${dirOf(f.caption)}">${rich(f.caption)}</figcaption>` : ""}</figure>`;
}

function explanationHTML(item) {
  const q = item.q;
  const right = item.chosen === q.answer;
  const presOf = id => { for (const t of state.schedule.topics) { const s = t.sections.find(x => x.id === id); if (s) return s; } return null; };
  const srcs = (q.sources || []).map(s => `<a href="/api/book?b=${s.book}&from=${s.pdf}&to=${s.pdf + 1}" target="_blank" rel="noopener">📖 ${esc(s.label)}</a>`).join("");
  const slides = (q.slides || []).map(s => { const p = presOf(s.section); return p?.pres ? `<a href="/${encodeURI(p.pres)}#page=${s.slide}" target="_blank" rel="noopener">▶︎ ${esc(p.name)} · שקופית ${s.slide}</a>` : ""; }).join("");
  const dist = item.order.map((orig, k) => q.distractors?.[orig] ? `<li><span class="letter">${LETTERS[k]}</span><span>${rich(q.distractors[orig])}</span></li>` : "").join("");
  return `<div class="explain-box">
    ${item.chosen === null ? "" : `<div class="verdict ${right ? "ok" : "bad"}">${right ? "✓ נכון" : `✗ לא נכון – התשובה הנכונה היא ${LETTERS[item.order.indexOf(q.answer)]}`}</div>`}
    <div><h4>למה זו התשובה</h4><p>${rich(q.why)}</p></div>
    ${q.figure?.placement === "explanation" ? figureHTML(q.figure) : ""}
    ${dist ? `<div><h4>למה האחרות לא נכונות</h4><ul class="dist">${dist}</ul></div>` : ""}
    <div class="src-links">${srcs}${slides}</div>
    ${q.verified ? `<p class="verified">✓ התשובה אומתה מול הספר: ${rich(q.verified.note)}</p>` : `<p class="verified warn">⚠︎ התשובה עוד לא אומתה מול הספר</p>`}
  </div>`;
}

function rateHTML(q) {
  const f = feedbackLog()[q.id] || {};
  return `<div class="rate"><span>השאלה טובה?</span>
    <button data-rate="up" aria-pressed="${f.ok === true}">👍</button><button data-rate="down" aria-pressed="${f.ok === false}">👎</button>
    <input data-note placeholder="הערה (קשה מדי, לא ברור, טעות…)" value="${esc(f.note || "")}"></div>`;
}
function bindRate(el, q) {
  el.querySelectorAll("[data-rate]").forEach(b => b.addEventListener("click", () => {
    const f = (feedbackLog()[q.id] ||= {});
    f.ok = b.dataset.rate === "up"; save();
    el.querySelectorAll("[data-rate]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  }));
  const inp = el.querySelector("[data-note]");
  inp?.addEventListener("change", () => { (feedbackLog()[q.id] ||= {}).note = inp.value.trim(); save(); });
}

function renderQuestion() {
  const run = quiz.run, item = run.items[run.i], q = item.q, root = $("#quiz-root");
  const practice = run.mode !== "timed";
  const revealed = practice && item.chosen !== null;
  const subj = state.schedule.topics.find(t => t.id === q.subject);
  const sec = subj?.sections.find(s => s.id === q.section);
  const opts = item.order.map((orig, k) => {
    let cls = "";
    if (revealed) cls = orig === q.answer ? "correct" : orig === item.chosen ? "wrong" : "";
    else if (item.chosen === orig) cls = "chosen";
    return `<button class="opt ${cls}" data-opt="${orig}" ${revealed ? "disabled" : ""}><span class="letter">${LETTERS[k]}</span><span>${rich(q.options[orig])}</span></button>`;
  }).join("");
  const last = run.i === run.items.length - 1;
  root.innerHTML = `<div class="panel q-card">
    <div class="q-top">
      <span class="subj-chip ${q.subject}">${esc(SUBJECT_NAMES[q.subject])}</span><span>${esc(sec ? sec.name : "")}</span>${q.type ? `<span>· ${esc(q.type)}</span>` : ""}
      <span class="grow"></span>
      ${run.mode === "timed" ? `<span class="timer num" id="q-timer"></span>` : ""}
      <span class="num">שאלה ${run.i + 1} מתוך ${run.items.length}</span>
    </div>
    <div class="q-progress"><span style="width:${(100 * (run.i + (revealed ? 1 : 0))) / run.items.length}%"></span></div>
    <p class="q-stem">${rich(q.stem)}</p>
    ${q.figure?.placement === "stem" ? figureHTML(q.figure) : ""}
    <div class="opts">${opts}</div>
    ${revealed ? explanationHTML(item) : ""}
    <div class="q-actions">
      ${revealed ? rateHTML(q) : run.mode === "timed" ? `<div class="nav-dots">${run.items.map((it, k) => `<button data-go="${k}" class="${it.chosen !== null ? "answered" : ""} ${k === run.i ? "current" : ""}">${k + 1}</button>`).join("")}</div>` : `<span class="muted" style="font-size:.8rem">מקשים 1–4 לבחירה</span>`}
      <div style="display:flex;gap:.5rem">
        <button class="btn secondary" id="q-quit">יציאה</button>
        ${run.mode === "timed" ? `${run.i ? '<button class="btn secondary" id="q-prev">הקודמת</button>' : ""}<button class="btn" id="q-next">${last ? "הגשה" : "הבאה"}</button>`
          : revealed ? `<button class="btn" id="q-next">${last ? "לסיכום" : "הבאה"}</button>` : ""}
      </div>
    </div>
  </div>`;

  root.querySelectorAll("[data-opt]").forEach(b => b.addEventListener("click", () => choose(Number(b.dataset.opt))));
  root.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => { run.i = Number(b.dataset.go); renderQuestion(); }));
  $("#q-quit").addEventListener("click", () => { if (run.mode !== "timed" || confirm("לצאת מהמבחן? התשובות שלא הוגשו לא יישמרו.")) { clearInterval(quiz.timer); quiz.run = null; renderSetup(); } });
  $("#q-prev")?.addEventListener("click", () => { run.i--; renderQuestion(); });
  $("#q-next")?.addEventListener("click", () => {
    if (last) { if (run.mode !== "timed" || confirm("להגיש את המבחן?")) finishRun(); }
    else { run.i++; renderQuestion(); window.scrollTo({ top: 0 }); }
  });
  if (revealed) bindRate(root, q);
  if (run.mode === "timed") startTimer();
}

function choose(orig) {
  const run = quiz.run, item = run.items[run.i];
  if (run.mode !== "timed" && item.chosen !== null) return;
  item.chosen = orig;
  if (run.mode !== "timed") { recordAnswer(item.q, orig === item.q.answer); save(); }
  renderQuestion();
}

function finishRun() {
  const run = quiz.run;
  clearInterval(quiz.timer);
  if (run.finished) return;
  run.finished = true;
  if (run.mode === "timed") { for (const it of run.items) recordAnswer(it.q, it.chosen === it.q.answer); save(); }
  const right = run.items.filter(it => it.chosen === it.q.answer).length;
  renderResults(run, right, Math.round((100 * right) / run.items.length));
  window.scrollTo({ top: 0 });
}

function renderResults(run, right, pct) { // the phone app has its own version
  const root = $("#quiz-root");
  root.innerHTML = `<div class="panel result-hero"><div class="score num">${pct}%</div>
      <div><div style="font-weight:700">${right} מתוך ${run.items.length} נכונות · ${esc(MODES[run.mode])}</div>
      <div class="muted" style="font-size:.85rem">שאלות שטעית בהן נכנסו לבנק הטעויות ויוצאות ממנו אחרי שתי תשובות נכונות ברצף.</div></div>
      <span style="flex:1"></span><button class="btn" id="q-again">תרגול חדש</button></div>
    ${run.items.map((it, k) => {
      const ok = it.chosen === it.q.answer;
      return `<details class="panel review-item" ${!ok ? "open" : ""}><summary><span class="mark ${ok ? "ok" : "bad"}">${ok ? "✓" : "✗"}</span><span>${k + 1}. ${rich(it.q.stem)}</span></summary>
        <div class="opts" style="margin-top:.8rem">${it.order.map((orig, j) => `<div class="opt ${orig === it.q.answer ? "correct" : orig === it.chosen ? "wrong" : ""}"><span class="letter">${LETTERS[j]}</span><span>${rich(it.q.options[orig])}</span></div>`).join("")}</div>
        ${it.chosen === null ? `<p class="muted" style="margin:.6rem 0 0">לא נענתה</p>` : ""}
        ${explanationHTML(it)}<div class="q-actions" data-rate-for="${it.q.id}">${rateHTML(it.q)}</div></details>`;
    }).join("")}`;
  root.querySelectorAll("[data-rate-for]").forEach(el => bindRate(el, quiz.all.find(q => q.id === el.dataset.rateFor)));
  $("#q-again").addEventListener("click", () => { quiz.run = null; renderSetup(); });
}

document.addEventListener("keydown", e => {
  if (!quiz.run || quiz.run.finished || $("#tab-questions").hidden || e.target.matches?.("input, textarea")) return;
  const k = Number(e.key);
  if (k >= 1 && k <= 5) {
    const item = quiz.run.items[quiz.run.i];
    if (item.order[k - 1] !== undefined) choose(item.order[k - 1]);
  } else if (e.key === "Enter") $("#q-next")?.click();
});
