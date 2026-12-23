/* The phone's own screens for the questions and terms tabs. The study logic (choosing, scoring, repetition) stays in
   quiz.js and terms.js; this file replaces only the functions that draw. Loaded after them and before phone.js. */
"use strict";
{
const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const I = { x: svg('<path d="M6 6l12 12M18 6L6 18"/>'), tick: svg('<path d="M6 12.5l4 4 8-9"/>'), dash: svg('<path d="M7 12h10"/>'), down: svg('<path d="M7 10l5 5 5-5"/>'),
  go: svg('<path d="M14 6l-6 6 6 6"/>'), back: svg('<path d="M10 6l6 6-6 6"/>') };
const study = on => document.body.classList.toggle("study", on);   // hides the tab bar while answering
const topicOf = id => state.schedule.topics.find(t => t.id === id);
const seg = (attr, opts, cur) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button data-${attr}="${v}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join("")}</div>`;
const topBar = (id, done, total, end) => `<div class="s-top"><button class="s-x" id="${id}" aria-label="יציאה">${I.x}</button><div class="q-progress"><span style="width:${(100 * done) / Math.max(1, total)}%"></span></div><span class="s-n num">${end}</span></div>`;
const ask = (n, one, many) => n === 1 ? one : `${n} ${many}`;
const all = (root, sel, fn) => root.querySelectorAll(sel).forEach(b => b.addEventListener("click", () => fn(b)));

// On a narrow screen a term broken at its hyphen ("5-|methylcytosine") reads scrambled inside Hebrew: use hyphens that do not break.
const siteRuns = ltrRuns;
ltrRuns = html => siteRuns(html).split(/(<[^>]+>)/).map((x, i) => i % 2 ? x : x.replace(/([^\s-])-(?=[^\s-])/g, "$1\u2011").replace(/([\u05D0-\u05EA])-$/, "$1\u2011")).join("");
const clock = () => { const s = Math.max(0, Math.round((quiz.run.endsAt - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/* ---------- choosing subjects and parts: one list, tap to select, arrow for the parts ---------- */
const opened = {};
function picker(kind, items, chosen, sub) {
  const count = {};
  for (const x of items) count[x.section] = (count[x.section] || 0) + 1;
  return `<ul class="panel picks">${subjects().map(t => {
    const secs = t.sections.filter(s => count[s.id]), on = secs.filter(s => chosen.has(s.id)).length;
    if (!secs.length) return "";
    const st = !on ? "false" : on === secs.length ? "true" : "mixed", open = opened[kind] === t.id;
    return `<li class="tone ${t.color}"><div class="pick-row"><button class="pick" data-pick="${t.id}" aria-pressed="${st}"><span class="box">${st === "mixed" ? I.dash : I.tick}</span>
        <span class="t-main"><span class="t-name">${esc(t.name)}</span><small>${st === "mixed" ? `${on} מתוך ${secs.length} חלקים` : sub(t)}</small></span></button>
        <button class="more" data-more="${t.id}" aria-expanded="${open}" aria-label="החלקים של ${esc(t.name)}">${I.down}</button></div>
      ${open ? `<div class="sub-parts">${secs.map(s => `<button data-part="${s.id}" aria-pressed="${chosen.has(s.id)}">${esc(s.name.replace(t.name, "").trim() ? s.name.replace(t.name, "חלק").trim() : s.name)}<small>${count[s.id]}</small></button>`).join("")}</div>` : ""}</li>`;
  }).join("")}</ul>`;
}
function bindPicker(root, kind, items, chosen, done) { // done(chosen sections, their subjects, everything in those subjects?)
  const has = new Set(items.map(x => x.section)), secs = id => topicOf(id).sections.map(s => s.id).filter(s => has.has(s));
  const finish = () => { const sub = subjects().map(t => t.id).filter(id => secs(id).some(s => chosen.has(s))); done(chosen, sub, sub.every(id => secs(id).every(s => chosen.has(s)))); };
  all(root, "[data-pick]", b => { const ids = secs(b.dataset.pick), on = ids.every(s => chosen.has(s)); ids.forEach(s => on ? chosen.delete(s) : chosen.add(s)); finish(); });
  all(root, "[data-part]", b => { const s = b.dataset.part; chosen.has(s) ? chosen.delete(s) : chosen.add(s); finish(); });
  all(root, "[data-more]", b => { opened[kind] = opened[kind] === b.dataset.more ? null : b.dataset.more; finish(); });
}

/* ---------- questions: start ---------- */
renderSetup = () => {
  study(false);
  const s = (quiz.setup ||= defaultSetup()), root = $("#quiz-root"), log = answersLog();
  const pool = poolFor(s), n = s.count === "all" ? pool.length : Math.min(s.count, pool.length);
  const acc = list => { let k = 0, c = 0; for (const q of list) if (log[q.id]) { k += log[q.id].n; c += log[q.id].correct; } return { k, pct: k ? Math.round((100 * c) / k) : 0 }; };
  const total = acc(quiz.all), wrong = quiz.all.filter(inMistakes).length, drafts = quiz.all.filter(q => q.status === "draft").length;
  const chosen = new Set(quiz.all.filter(q => s.subjects.has(q.subject) && (!s.sections || s.sections.has(q.section))).map(q => q.section));
  const minutes = Math.round((n * SECONDS_PER_Q) / 60);
  root.innerHTML = `<header class="big"><h1>שאלות</h1><p>${total.k ? `${ask(total.k, "תשובה אחת", "תשובות")} · דיוק <span class="num">${total.pct}%</span>` : `<span class="num">${quiz.all.length}</span> שאלות במאגר`}</p></header>
    ${seg("mode", [["practice", "תרגול"], ["timed", "מבחן"], ["mistakes", `טעויות${wrong ? ` · ${wrong}` : ""}`]], s.mode)}
    <p class="note">${{ practice: "הסבר מיד אחרי כל שאלה.", timed: "דקה וחצי לשאלה, כמו במבחן. ההסברים בסוף.", mistakes: "שאלה יוצאת מכאן אחרי שתי תשובות נכונות ברצף." }[s.mode]}</p>
    ${picker("quiz", quiz.all, chosen, t => { const list = quiz.all.filter(q => q.subject === t.id), a = acc(list); return `${ask(list.length, "שאלה אחת", "שאלות")}${a.k ? ` · דיוק ${a.pct}%` : ""}`; })}
    <div class="lined"><span>כמה שאלות</span>${seg("count", [[10, "10"], [20, "20"], [30, "30"], ["all", "הכול"]], s.count)}</div>
    ${drafts ? `<p class="note">${drafts} שאלות ממתינות לאישור שלך. אפשר לדרג 👍/👎 אחרי כל אחת.</p>` : ""}
    <div class="cta"><button class="go" id="quiz-start" ${n ? "" : "disabled"}>${n ? `התחלה <small>${ask(n, "שאלה אחת", "שאלות")}${s.mode === "timed" ? ` · ${minutes} דק׳` : ""}</small>` : !chosen.size ? "בחרו נושא" : s.mode === "mistakes" ? "אין כאן טעויות לתרגול" : "אין שאלות"}</button></div>`;
  bindPicker(root, "quiz", quiz.all, chosen, (sec, sub, full) => { s.subjects = new Set(sub); s.sections = full ? null : sec; renderSetup(); });
  all(root, "[data-mode]", b => { s.mode = b.dataset.mode; renderSetup(); });
  all(root, "[data-count]", b => { s.count = b.dataset.count === "all" ? "all" : Number(b.dataset.count); renderSetup(); });
  $("#quiz-start").addEventListener("click", () => startRun(pool, n, s.mode));
};

/* ---------- questions: one question; after answering, each reason sits inside its own option ---------- */
function answersHTML(item, shown) {
  const q = item.q;
  return `<div class="answers">${item.order.map((orig, k) => {
    const right = orig === q.answer, mine = orig === item.chosen, text = `<span>${rich(q.options[orig])}</span>`;
    if (!shown) return `<button class="ans ${mine ? "chosen" : ""}" data-opt="${orig}"><span class="letter">${LETTERS[k]}</span>${text}</button>`;
    const why = right ? q.why : q.distractors?.[orig], mark = right ? I.tick : mine ? I.x : LETTERS[k];
    if (right || mine) return `<div class="ans ${right ? "correct" : "wrong"}"><span class="letter">${mark}</span><div>${text}${why ? `<p class="why">${rich(why)}</p>` : ""}</div></div>`;
    return why ? `<details class="ans rest"><summary><span class="letter">${mark}</span>${text}${I.down}</summary><p class="why">${rich(why)}</p></details>` : `<div class="ans rest"><span class="letter">${mark}</span>${text}</div>`;
  }).join("")}</div>`;
}
function afterHTML(q) {
  const links = (q.slides || []).map(s => { const p = topicOf(q.subject)?.sections.find(x => x.id === s.section) || state.schedule.topics.flatMap(t => t.sections).find(x => x.id === s.section);
    return p?.pres ? `<a class="src-row" href="/${encodeURI(p.pres)}#page=${s.slide}"><span>${esc(p.name)} · שקופית <span class="num">${s.slide}</span></span>${I.go}</a>` : ""; }).join("");
  return `${q.figure?.placement === "explanation" ? figureHTML(q.figure) : ""}
    <details class="panel sources"><summary><span>${q.verified ? "מקורות · התשובה אומתה מול הספר" : "מקורות · התשובה עוד לא אומתה"}</span>${I.down}</summary>
      ${links}${(q.sources || []).map(s => `<p>📖 ${rich(s.label)}</p>`).join("")}${q.verified?.note ? `<p class="muted">${rich(q.verified.note)}</p>` : ""}</details>
    <div data-rate-for="${q.id}">${rateHTML(q)}</div>`;
}

renderQuestion = () => {
  study(true);
  const run = quiz.run, item = run.items[run.i], q = item.q, root = $("#quiz-root"), timed = run.mode === "timed", total = run.items.length;
  const shown = !timed && item.chosen !== null, last = run.i === total - 1, right = item.chosen === q.answer, t = topicOf(q.subject);
  root.innerHTML = `${topBar("q-quit", timed ? run.items.filter(x => x.chosen !== null).length : run.i + (shown ? 1 : 0), total, timed ? `<span class="timer" id="q-timer">${clock()}</span>` : `${run.i + 1}/${total}`)}
    ${timed ? `<div class="strip">${run.items.map((it, k) => `<button data-go="${k}" class="num ${it.chosen !== null ? "answered" : ""} ${k === run.i ? "current" : ""}" aria-label="שאלה ${k + 1}">${k + 1}</button>`).join("")}</div>` : ""}
    <p class="from tone ${t.color}"><i></i>${esc(t.sections.find(s => s.id === q.section)?.name || t.name)}</p>
    <h1 class="stem">${rich(q.stem)}</h1>
    ${q.figure?.placement === "stem" ? figureHTML(q.figure) : ""}
    ${answersHTML(item, shown)}
    ${shown ? afterHTML(q) : ""}
    ${shown ? `<div class="s-bottom ${right ? "ok" : "bad"}"><b>${right ? "נכון!" : "לא נכון"}</b><button class="go" id="q-next">${last ? "לסיכום" : "הבאה"}</button></div>`
      : timed ? `<div class="s-bottom">${run.i ? `<button class="go plain" id="q-prev">הקודמת</button>` : ""}<button class="go" id="q-next">${last ? "הגשה" : "הבאה"}</button></div>` : ""}`;
  root.classList.toggle("padded", shown || timed);
  const at = k => { run.i = k; renderQuestion(); scrollTo(0, 0); };
  all(root, "[data-opt]", b => { const y = scrollY; choose(Number(b.dataset.opt)); scrollTo(0, y); });
  all(root, "[data-go]", b => at(Number(b.dataset.go)));
  $("#q-quit").addEventListener("click", () => { if (!timed || confirm("לצאת מהמבחן? התשובות שלא הוגשו לא יישמרו.")) { clearInterval(quiz.timer); quiz.run = null; renderSetup(); scrollTo(0, 0); } });
  $("#q-prev")?.addEventListener("click", () => at(run.i - 1));
  $("#q-next")?.addEventListener("click", () => { if (!last) at(run.i + 1); else if (!timed || confirm("להגיש את המבחן?")) finishRun(); });
  if (shown) bindRate(root, q);
  if (timed) { startTimer(); const c = $(".strip .current", root), s = $(".strip", root); s.scrollLeft = c.offsetLeft - s.clientWidth / 2 + 20; }
};

/* ---------- questions: results ---------- */
renderResults = (run, right, pct) => {
  study(true);
  const root = $("#quiz-root"), len = 2 * Math.PI * 34, bad = run.items.length - right;
  root.innerHTML = `<div class="hero result"><div class="ring"><svg viewBox="0 0 80 80" aria-hidden="true"><defs><linearGradient id="res-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3fc6a6"/><stop offset="1" stop-color="#4f8df5"/></linearGradient></defs>
      <circle cx="40" cy="40" r="34"/>${pct ? `<circle class="on" style="stroke:url(#res-g)" cx="40" cy="40" r="34" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - pct / 100)}"/>` : ""}</svg><b class="num">${pct}%</b></div>
      <div><h1>${right} מתוך ${run.items.length} נכונות</h1><p>${bad ? "הטעויות נשמרו לתרגול חוזר." : "בלי אף טעות!"}</p></div></div>
    <ul class="panel results">${run.items.map(it => { const ok = it.chosen === it.q.answer;
      return `<li><details><summary><span class="mark ${ok ? "ok" : "bad"}">${ok ? I.tick : I.x}</span><span class="r-stem">${rich(it.q.stem)}</span>${I.down}</summary>
        ${it.q.figure?.placement === "stem" ? figureHTML(it.q.figure) : ""}${it.chosen === null ? `<p class="note">לא נענתה</p>` : ""}${answersHTML(it, true)}${afterHTML(it.q)}</details></li>`; }).join("")}</ul>
    <div class="s-bottom"><button class="go" id="q-again">סיום</button></div>`;
  root.classList.add("padded");
  root.querySelectorAll("[data-rate-for]").forEach(el => bindRate(el, quiz.all.find(q => q.id === el.dataset.rateFor)));
  $("#q-again").addEventListener("click", () => { quiz.run = null; renderSetup(); scrollTo(0, 0); });
};

/* ---------- terms: start ---------- */
renderTermsHome = () => {
  study(false);
  const o = tm.opts, root = $("#terms-root"), pool = filtered(), due = pool.filter(t => isDue(t.id)), fresh = pool.filter(t => isNew(t.id));
  const known = pool.length - due.length - fresh.length, left = Math.max(0, NEW_PER_DAY - newToday().count), add = Math.min(left, fresh.length), size = due.length + add;
  const base = tm.all.filter(t => !o.onlyNew || !t.inCourse);
  const chosen = new Set(base.filter(t => o.subjects.includes(t.subject) && (!o.sections || o.sections.includes(t.section))).map(t => t.section));
  root.classList.remove("padded");
  root.innerHTML = `<div class="hero today"><div><div class="hero-days"><b class="num">${size}</b><span>כרטיסים להיום</span></div>
      <p>${size ? `${ask(due.length, "אחד", "")} לחזרה · ${ask(add, "אחד חדש", "חדשים")}` : !chosen.size ? "בחרו נושא כדי להתחיל" : fresh.length ? "סיימת את המונחים החדשים להיום" : "אין מה לחזור עליו כרגע"}</p></div>
      <div class="known"><b class="num">${known}</b><small>בזיכרון</small></div></div>
    ${picker("terms", base, chosen, t => ask(base.filter(x => x.subject === t.id).length, "מונח אחד", "מונחים"))}
    <div class="lined"><span>רואים קודם</span>${seg("dir", [["he", "עברית"], ["en", "אנגלית"], ["def", "הגדרה"]], o.dir)}</div>
    <div class="panel rows"><button class="row" id="only" role="switch" aria-checked="${o.onlyNew}"><span>בלי מונחים שכבר בכרטיסיות הקורס</span><i class="switch"></i></button>
      <button class="row" id="all-terms"><span>כל המונחים</span><span class="muted num">${pool.length}</span>${I.go}</button></div>
    <div class="cta"><button class="go" id="terms-start" ${size ? "" : "disabled"}>${size ? `התחלה <small>${ask(size, "כרטיס אחד", "כרטיסים")}</small>` : "אין כרטיסים כרגע"}</button></div>`;
  bindPicker(root, "terms", base, chosen, (sec, sub, full) => { o.subjects = sub; o.sections = full ? null : [...sec]; saveOpts(); renderTermsHome(); });
  all(root, "[data-dir]", b => { o.dir = b.dataset.dir; saveOpts(); renderTermsHome(); });
  $("#only").addEventListener("click", () => { o.onlyNew = !o.onlyNew; saveOpts(); renderTermsHome(); });
  $("#all-terms").addEventListener("click", () => { renderTermList(); scrollTo(0, 0); });
  $("#terms-start").addEventListener("click", () => {
    const queue = [...shuffle([...due]), ...shuffle([...fresh]).slice(0, left)].map(t => t.id);
    tm.session = { queue, flipped: false, done: false, seen: 0, right: 0, total: queue.length };
    renderCard(); scrollTo(0, 0);
  });
};

/* ---------- terms: the whole list ---------- */
function renderTermList() {
  study(true);
  const root = $("#terms-root"), pool = filtered();
  root.innerHTML = `<div class="s-top"><button class="s-x" id="t-list-back" aria-label="חזרה">${I.back}</button><input type="search" id="t-filter" placeholder="סינון ברשימה…" autocomplete="off" aria-label="סינון ברשימה"></div><div class="t-list"></div>`;
  const draw = () => {
    const q = $("#t-filter").value.trim().toLowerCase(), list = pool.filter(t => !q || `${t.he} ${t.en} ${t.def}`.toLowerCase().includes(q));
    $(".t-list", root).innerHTML = list.map(t => `<article class="panel tone ${topicOf(t.subject).color}"><h2>${rich(t.he)}</h2><div class="en">${rich(t.en)}</div><p>${rich(t.def)}</p>
      <small>${esc(t.sectionName)} · ${isNew(t.id) ? "חדש" : isDue(t.id) ? "לחזרה היום" : `חוזר ב-<span class="num">${fmt(srsOf(t.id).due)}</span>`}</small></article>`).join("") || `<p class="note">לא נמצאו מונחים.</p>`;
  };
  draw();
  $("#t-filter").addEventListener("input", draw);
  $("#t-list-back").addEventListener("click", () => { renderTermsHome(); scrollTo(0, 0); });
}

/* ---------- terms: one card ---------- */
renderCard = () => {
  study(true);
  const s = tm.session, root = $("#terms-root");
  root.classList.remove("padded");
  if (!s.queue.length) {
    s.done = true;
    root.innerHTML = `<div class="finish"><span class="mark ok">${I.tick}</span><h1>סיימת להיום</h1><p>${ask(s.total, "כרטיס אחד", "כרטיסים")}, ${s.right === s.total ? "את כולם ידעת בפעם הראשונה" : `${s.right} ידעת בפעם הראשונה`}. כל כרטיס יחזור בזמן הנכון.</p></div>
      <div class="s-bottom"><button class="go" id="t-back">סיום</button></div>`;
    $("#t-back").addEventListener("click", () => { tm.session = null; renderTermsHome(); scrollTo(0, 0); });
    return;
  }
  const t = tm.all.find(x => x.id === s.queue[0]), f = cardFaces(t, tm.opts.dir), topic = topicOf(t.subject);
  root.innerHTML = `${topBar("t-quit", s.total - s.queue.length, s.total, `${s.queue.length}`)}
    <button class="fcard tone ${topic.color}" id="t-card" ${s.flipped ? "disabled" : ""}><span class="from tone ${topic.color}"><i></i>${esc(t.sectionName)}</span>
      <span class="f-mid"><span class="f-front">${f.front}</span>${s.flipped ? `<span class="f-back">${f.back}</span>` : ""}</span></button>
    <div class="s-bottom">${s.flipped ? RATINGS.map(r => `<button class="grade ${r.key}" data-r="${r.key}"><b>${r.label}</b><small>${ivlLabel(preview(t.id, r.key))}</small></button>`).join("") : `<button class="go" id="t-flip">הצגת התשובה</button>`}</div>`;
  const flip = () => { if (!s.flipped) { s.flipped = true; renderCard(); } };
  $("#t-card").addEventListener("click", flip);
  $("#t-flip")?.addEventListener("click", flip);
  $("#t-quit").addEventListener("click", () => { tm.session = null; renderTermsHome(); scrollTo(0, 0); });
  all(root, "[data-r]", b => { answer(b.dataset.r); scrollTo(0, 0); });
};
}
