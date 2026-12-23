/* Yedah study app – home tab (overall progress, subject cards, Google Calendar). */
"use strict";

const state = { schedule: null, progress: null };
const $ = (sel, el = document) => el.querySelector(sel);
const SUBJECTS = ["biochem", "molbio", "cell", "phys", "methods"]; // four exam subjects + שיטות מחקר (Alberts 8–9)

/* ---------- dates ---------- */
// ?today=YYYY-MM-DD overrides the date (for checking the logic).
function todayISO() {
  const o = new URLSearchParams(location.search).get("today");
  if (o && /^\d{4}-\d{2}-\d{2}$/.test(o)) return o;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseISO(s) { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); }
function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
function fmt(s) { const d = parseISO(s); return `${d.getDate()}.${d.getMonth() + 1}`; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

/* Hebrew is right-to-left, so an ion charge or a range at the edge of a Latin run gets flipped
   ("⁺Na", "15–10"). Wrap such runs in <bdi dir="ltr">. Input is escaped HTML; tags are left alone. */
const LTR_RUN = (() => {
  const no = "\\u0590-\\u05FF<>";
  const unit = `(?:[A-Za-z0-9À-ÖØ-öø-ÿ\\u0370-\\u03FF\\u00B2\\u00B3\\u00B5\\u00B9\\u2070-\\u209F′’%°∞√∂]|\\((?:[^()${no}]|\\([^()${no}]*\\))+\\)|\\[[^\\[\\]${no}]+\\])`;
  const joint = "(?:[\\u200E^ ,./·×=+*:~@−–→←≈-]|&amp;|&lt;|&gt;)";
  return new RegExp(`(?:\\u200E?[−+±~≈](?=[0-9]))?${unit}(?:(?!${joint}*[.:] )${joint}{0,6}${unit})*`, "g");
})();
function ltrRuns(html) {
  let skip = 0;
  return html.split(/(<[^>]+>)/).map(part => {
    if (part[0] === "<") {
      if (/^<span class="(formula|ltr)/.test(part)) skip = 1;
      else if (part === "</span>") skip = 0;
      return part;
    }
    return skip ? part : part.replace(LTR_RUN, r => /^([A-Za-z0-9]+|[A-Za-z ]+)$/.test(r) ? r : `<bdi dir="ltr">${r}</bdi>`);
  }).join("");
}
const rich = s => ltrRuns(esc(s));   // escaped text, safe to show inside Hebrew

/* ---------- toast + storage ---------- */
let toastTimer;
function toast(text, error = false) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.toggle("error", error);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), error ? 6000 : 1400);
}
let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); }
async function saveNow() {
  try {
    const r = await fetch("/api/progress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(state.progress) });
    if (!r.ok) throw new Error(r.status);
    toast("נשמר");
    if (typeof scheduleSync === "function") scheduleSync();
  } catch {
    toast("השמירה נכשלה – יש לסגור את חלון ה-Terminal ולפתוח מחדש את Start Yedah.command", true);
  }
}
async function loadJSON(path) { const r = await fetch(path, { cache: "no-store" }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); }

/* ---------- progress ---------- */
// Units per subject: each section + its פרק בחינה.
function units(topic) {
  const u = topic.sections.map(s => ({ id: s.id, label: s.name.replace(topic.name, "").trim() || s.name }));
  if (topic.hasExam) u.push({ id: `${topic.id}:exam`, label: "פרק בחינה" });
  return u;
}
const isDone = id => !!state.progress.done[id];
const subjects = () => SUBJECTS.map(id => state.schedule.topics.find(t => t.id === id)).filter(Boolean);

function renderOverall() {
  const all = subjects().flatMap(units);
  const pct = Math.round((100 * all.filter(u => isDone(u.id)).length) / all.length);
  $("#overall-pct").textContent = `${pct}%`;
  $("#overall-fill").style.width = `${pct}%`;
  const d = daysBetween(todayISO(), state.schedule.exam.slice(0, 10));
  $("#days-left").textContent = Math.max(d, 0);
  $(".days").title = `עד מועד א׳ – ${fmt(state.schedule.exam)}.2027`;
}

function renderSubjects() {
  const today = todayISO();
  $("#subjects").innerHTML = subjects().map(t => {
    const u = units(t), n = u.filter(x => isDone(x.id)).length, pct = Math.round((100 * n) / u.length);
    const { from, to } = t.planned;
    let status, late = false;
    if (n === u.length) status = "הושלם";
    else if (today > to) { status = "באיחור"; late = true; }
    else if (today >= from) status = `עוד ${daysBetween(today, to)} ימים`;
    else status = `מתחיל בעוד ${daysBetween(today, from)} ימים`;
    return `<article class="panel subject ${t.color}">
      <div class="subject-head"><span class="subject-name">${esc(t.name)}</span><span class="subject-pct num">${pct}%</span></div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(t.name)}"><span style="width:${pct}%"></span></div>
      <div class="subject-dates"><span class="num">צפי: ${fmt(from)} – ${fmt(to)}</span><span class="status ${late ? "late" : ""}">${status}</span></div>
      <div class="chips">${u.map(x => `<button class="chip" data-unit="${x.id}" aria-pressed="${isDone(x.id)}">${esc(x.label)}</button>`).join("")}</div>
    </article>`;
  }).join("");

  $("#subjects").querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.unit;
    if (isDone(id)) delete state.progress.done[id]; else state.progress.done[id] = true;
    save();
    renderSubjects();
    renderOverall();
  }));
}

/* ---------- Google Calendar ---------- */
// Accepts the iframe embed code, an embed URL, or a calendar ID / Gmail address.
function calendarURL(input) {
  input = (input || "").trim();
  if (!input) return null;
  const m = input.match(/src="([^"]+)"/);
  let url;
  if (m) url = m[1].replace(/&amp;/g, "&");
  else if (/^https?:\/\//.test(input)) url = input;
  else if (/^[^\s@]+@[^\s@]+$/.test(input)) url = `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(input)}`;
  else return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname !== "calendar.google.com" || !u.pathname.startsWith("/calendar/embed")) return null;
  const p = u.searchParams;
  p.set("mode", "MONTH"); p.set("hl", "iw"); p.set("ctz", "Asia/Jerusalem"); p.set("wkst", "1");
  p.set("showTitle", "0"); p.set("showPrint", "0"); p.set("showTz", "0");
  return u.toString();
}

function renderCalendar(editing = false) {
  const el = $("#calendar");
  const url = calendarURL(state.progress.calendarSrc);
  if (url && !editing) {
    el.innerHTML = `<div class="cal-head"><h2>הלו״ז שלי</h2><button class="link-btn" id="cal-edit">החלפת לוח שנה</button></div>
      <iframe class="cal-frame" src="${esc(url)}" title="Google Calendar" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`;
    $("#cal-edit").addEventListener("click", () => renderCalendar(true));
    return;
  }
  el.innerHTML = `<div class="cal-head"><h2>הלו״ז שלי</h2>${url ? `<button class="link-btn" id="cal-cancel">ביטול</button>` : ""}</div>
    <div class="cal-setup">
      <ol>
        <li>ב-Google Calendar במחשב: ⚙︎ הגדרות ← בוחרים את לוח השנה בצד ← <b>שילוב לוח השנה</b> (Integrate calendar).</li>
        <li>מעתיקים את <b>קוד ההטמעה</b> (Embed code) ומדביקים כאן. אפשר גם להדביק רק את כתובת ה-Gmail או את מזהה לוח השנה.</li>
        <li>כדי לעבוד מתוך היומן של אפל: ב-Mac ‏הגדרות מערכת ← חשבונות אינטרנט ← Google, ולסמן לוחות שנה. אירועים שתוסיף/י ביומן של אפל לחשבון Google יופיעו כאן.</li>
      </ol>
      <textarea id="cal-input" placeholder='<iframe src="https://calendar.google.com/calendar/embed?src=..." ...>' aria-label="קוד הטמעה של Google Calendar">${esc(state.progress.calendarSrc || "")}</textarea>
      <p class="error-text" id="cal-error" hidden>לא זיהיתי קוד הטמעה של Google Calendar. יש להדביק את הקוד שמתחיל ב-&lt;iframe src="https://calendar.google.com/…</p>
      <button class="btn" id="cal-save">הצגת לוח השנה</button>
    </div>`;
  $("#cal-save").addEventListener("click", () => {
    const v = $("#cal-input").value;
    if (!calendarURL(v)) { $("#cal-error").hidden = false; return; }
    state.progress.calendarSrc = v.trim();
    try { localStorage.setItem("yedah.calendarSrc", v.trim()); } catch {}
    save();
    renderCalendar();
  });
  const cancel = $("#cal-cancel");
  if (cancel) cancel.addEventListener("click", () => renderCalendar());
}

/* ---------- topics tab ---------- */
const topics = { map: null, sel: null }; // sel: {subject, section|null}

async function openTopics() {
  try { await loadQuestions(); } catch {}
  if (!topics.map) {
    try { topics.map = await loadJSON("/data/syllabus_map.json"); }
    catch (e) { $("#topics-main").innerHTML = `<div class="panel empty-note">לא הצלחתי לטעון את מפת הסילבוס (${esc(e.message)}).</div>`; return; }
  }
  if (!topics.sel) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("yedah.topicsSel") || "null"); } catch {}
    try { topics.view = localStorage.getItem("yedah.topicsView") || null; } catch {}
    topics.sel = saved && state.schedule.topics.some(t => t.id === saved.subject) ? saved : { subject: "cell", section: null };
  }
  renderTopicsNav();
  renderTopicsMain();
}

function selectTopic(subject, section) {
  topics.sel = { subject, section };
  try { localStorage.setItem("yedah.topicsSel", JSON.stringify(topics.sel)); } catch {}
  renderTopicsNav();
  renderTopicsMain();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderTopicsNav() {
  const nav = $("#topics-nav"), sel = topics.sel;
  nav.innerHTML = subjects().map(t => {
    const open = sel.subject === t.id;
    const subjCur = open && !sel.section;
    const secs = open ? t.sections.map(s => {
      const label = s.name.replace(t.name, "").trim() || s.name;
      return `<button class="nav-item sub" data-subject="${t.id}" data-section="${s.id}" aria-current="${sel.section === s.id}">${esc(t.name)} ${esc(label)}</button>`;
    }).join("") : "";
    return `<div class="nav-group nav-subject ${t.color}">
      <button class="nav-item subject-row" data-subject="${t.id}" aria-current="${subjCur}" aria-expanded="${open}"><span class="dot"></span>${esc(t.name)}</button>
      ${secs}</div>`;
  }).join("");
  nav.querySelectorAll(".nav-item").forEach(b => b.addEventListener("click", () => selectTopic(b.dataset.subject, b.dataset.section || null)));
}

const bookURL = (book, from, to) => `/api/book?b=${book}&from=${from}&to=${to}`;
function pageLabel(book, item) {
  const p = item.printed;
  if (book === "berne" || !p) return item === null ? "" : "פתיחה";
  return p[0] === p[1] ? `עמ׳ ${p[0]}` : `עמ׳ <span class="ltr">${p[0]}–${p[1]}</span>`;
}

// Which sections cover a chapter / subsection
function coveredBy(subject, chapterId, subId) {
  const t = state.schedule.topics.find(x => x.id === subject);
  return t.sections.filter(s => (topics.map.sections[s.id] || []).some(r => r === chapterId || r === subId)).map(s => s.name);
}

function accCell(a) {
  if (!a || !a.n) return `<span class="metric" title="אחוז התשובות הנכונות שלך בנושא – יתמלא כשתתרגל/י שאלות">עוד אין</span>`;
  const p = Math.round((100 * a.correct) / a.n);
  return `<span class="metric acc ${p >= 80 ? "good" : p >= 60 ? "mid" : "bad"}" title="${a.correct} נכונות מתוך ${a.n} תשובות">${p}%</span>`;
}

function chapterCard(ch, onlySubs, subject, showCoverage) {
  const acc = typeof accuracyBySyl === "function" ? accuracyBySyl() : {};
  const subs = onlySubs ? ch.subs.filter(s => onlySubs.has(s.id)) : ch.subs;
  const rows = subs.map(s => `<tr class="${s.included ? "" : "out"}">
      <td class="sub-title"><span class="en">${esc(s.num ? s.num + " " : "")}${esc(s.title)}</span>${s.included ? "" : `<span class="tag-out">לא במבחן</span>`}</td>
      <td><a class="page-link" href="${bookURL(ch.book, s.pdfFrom, s.pdfTo)}" target="_blank" rel="noopener">${pageLabel(ch.book, s)}</a></td>
      <td>${accCell(acc[s.id])}</td>
      <td><span class="metric" title="מספר השאלות על הנושא במבחני עבר – יתמלא כשיועלו מבחני עבר">עוד אין</span></td>
    </tr>`).join("");
  let coverage = "";
  if (showCoverage) {
    const by = coveredBy(subject, ch.id, null);
    const subBy = ch.subs.filter(s => s.included).some(s => coveredBy(subject, ch.id, s.id).length);
    const elsewhere = topics.map.elsewhere[ch.id];
    if (by.length) coverage = `<p class="covered">במצגת: ${esc(by.join(", "))}</p>`;
    else if (subBy) coverage = `<p class="covered">במצגת: ${esc([...new Set(ch.subs.flatMap(s => coveredBy(subject, ch.id, s.id)))].join(", "))}</p>`;
    else if (elsewhere) coverage = `<p class="covered">נלמד ב${esc(elsewhere)}</p>`;
    else if (["biochem", "molbio", "cell"].includes(subject)) coverage = `<p class="covered missing">לא מופיע באף מצגת – כדאי ללמוד מהספר</p>`;
  }
  return `<article class="panel chapter">
    <div class="chapter-head">
      <span class="chapter-label">${esc(ch.label)}</span>
      <span class="chapter-title">${esc(ch.title)}</span>
      <a class="page-link" href="${bookURL(ch.book, ch.pdfFrom, ch.pdfTo)}" target="_blank" rel="noopener">${ch.book === "berne" ? `עמ׳ <span class="ltr">${ch.printed[0]}–${ch.printed[1]}</span> · פתיחת הפרק` : `פתיחת הפרק · עמ׳ <span class="ltr">${ch.printed[0]}–${ch.printed[1]}</span>`}</a>
    </div>
    ${ch.notes.map(n => `<p class="chapter-notes">${esc(n)}</p>`).join("")}
    ${coverage}
    <table class="subs"><thead><tr><th>נושא בסילבוס</th><th>בספר</th><th>הדיוק שלי</th><th>במבחני עבר</th></tr></thead><tbody>${rows}</tbody></table>
  </article>`;
}

async function renderTopicsMain() {
  const { subject, section } = topics.sel;
  const t = state.schedule.topics.find(x => x.id === subject);
  const chapters = topics.map.subjects[subject] || [];
  const main = $("#topics-main");
  const hint = `<div class="explain">
    <div><b>בספר</b> – לחיצה פותחת רק את העמודים של הנושא מתוך הספר.</div>
    <div><b>הדיוק שלי</b> – כמה מהשאלות שענית בנושא הזה ענית נכון (למשל 7/10 = 70%). ירוק = חזק, אדום = כדאי לחזור. יתמלא כשתתחיל/י לתרגל בלשונית השאלות.</div>
    <div><b>במבחני עבר</b> – כמה שאלות על הנושא הזה הופיעו במבחני הידע הקודמים. מספר גבוה = נושא שאוהבים לשאול עליו. יתמלא אחרי שתעלה/י מבחני עבר.</div>
  </div>`;

  if (!section) {
    main.innerHTML = `<div class="panel topic-hero nav-group ${t.color}"><div><h1>${esc(t.name)} – כל הסילבוס</h1><p>${esc(chapters.length)} פרקים · ${esc(topics.map.books[chapters[0]?.book]?.name || t.book)}</p></div></div>
      ${hint}${chapters.map(ch => chapterCard(ch, null, subject, true)).join("")}`;
    return;
  }
  const s = t.sections.find(x => x.id === section);
  const refs = topics.map.sections[section] || [];
  const md = await loadSummary(section);
  if (topics.sel.section !== section) return; // user moved on while loading
  let view = topics.view || (md ? "summary" : "syllabus");
  if (!md) view = "syllabus";
  const presBtn = s.pres ? `<a class="pill-btn" href="/${encodeURI(s.pres)}" target="_blank" rel="noopener">▶︎ פתיחת המצגת</a>` : "";
  let body;
  if (!refs.length) {
    body = `<div class="panel empty-note">${s.pres ? "" : "המצגת לחלק הזה עוד לא הועלתה. "}המיפוי לפרקי הסילבוס יתווסף כשהמצגת תועלה. בינתיים: <button class="link-btn" id="to-subject">כל הסילבוס של ${esc(t.name)}</button></div>`;
  } else {
    // group refs by chapter, keeping the order of the refs
    const groups = [];
    for (const r of refs) {
      const chId = r.includes(".") ? r.split(".")[0] : r;
      const ch = chapters.find(c => c.id === chId);
      if (!ch) continue;
      let g = groups.find(x => x.ch === ch);
      if (!g) groups.push(g = { ch, subs: r.includes(".") ? new Set() : null });
      if (r.includes(".") && g.subs) g.subs.add(r); else g.subs = null;
    }
    body = hint + groups.map(g => chapterCard(g.ch, g.subs, subject, false)).join("");
  }
  main.innerHTML = `<div class="panel topic-hero nav-group ${t.color}">
      <div><h1>${esc(s.name)}</h1><p>${esc(t.book)}${s.index ? ` · ${refs.length ? "פרקים בסילבוס: " + esc([...new Set(refs.map(r => r.split(".")[0].replace("L", "Lehninger ").replace("A", "Alberts ")))].join(", ")) : ""}` : ""}</p></div>
      <div class="actions">${presBtn}</div>
    </div>
    <nav class="segmented view-switch" aria-label="תצוגה">
      <button data-view="summary" aria-selected="${view === "summary"}" ${md ? "" : "disabled title=\"הסיכום עוד לא נכתב\""}>סיכום</button>
      <button data-view="syllabus" aria-selected="${view === "syllabus"}">סילבוס ועמודים</button>
    </nav>
    ${view === "summary" ? summaryBlock(md, s) : body}`;
  main.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => {
    topics.view = b.dataset.view;
    try { localStorage.setItem("yedah.topicsView", topics.view); } catch {}
    renderTopicsMain();
  }));
  main.querySelectorAll(".sum-toc a").forEach(a => a.addEventListener("click", e => {
    e.preventDefault();
    document.getElementById(a.dataset.target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  const back = $("#to-subject");
  if (back) back.addEventListener("click", () => selectTopic(subject, null));
}

/* ---------- search ---------- */
const SUBJECT_NAMES = { biochem: "ביוכימיה", molbio: "ביולוגיה מולקולרית", cell: "ביולוגיה של התא", phys: "פיזיולוגיה", methods: "שיטות מחקר", other: "מחוץ לסילבוס" };
let searchTimer, searchSeq = 0;

function highlight(text, terms) {
  let html = esc(text);
  for (const t of terms) {
    if (!t || t.length < 2) continue;
    const rx = new RegExp(`(${esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s\\-–]")})`, "gi");
    html = html.replace(rx, "<mark>$1</mark>");
  }
  return ltrRuns(html);
}
const dirOf = s => (/[\u0590-\u05FF]/.test(s) ? "rtl" : "ltr");

async function runSearch(q) {
  const box = $("#search-results");
  if (q.trim().length < 2) { box.hidden = true; return; }
  const seq = ++searchSeq;
  let r;
  try { r = await loadJSON(`/api/search?q=${encodeURIComponent(q.trim())}`); }
  catch { box.hidden = false; box.innerHTML = `<div class="sr-empty">החיפוש לא זמין – יש לפתוח מחדש את Start Yedah.command.</div>`; return; }
  if (seq !== searchSeq) return; // a newer query is on its way
  const terms = r.terms;
  const defs = r.definitions.map(d => `<div class="sr-def">
      <div class="term">${highlight(d.he || d.en, terms)}${d.he && d.en ? `<span class="en">${highlight(d.en, terms)}</span>` : ""}</div>
      <div class="meta"><span class="subj-chip ${d.subject}">${esc(SUBJECT_NAMES[d.subject] || d.subject)}</span>${d.context ? `<span>${esc(d.context)}</span>` : ""}<span>· ${esc(d.source)}</span></div>
      <div class="text" dir="${dirOf(d.def)}">${highlight(d.def, terms)}</div>
    </div>`).join("");
  const slides = r.slides.map(s => `<a class="sr-row" href="/${encodeURI(s.pres)}#page=${s.slide}" target="_blank" rel="noopener">
      <span class="subj-chip ${s.subject}">${esc(SUBJECT_NAMES[s.subject])}</span>
      <span><div class="what">${highlight(s.title, terms)}</div><div class="where">${esc(s.sectionName)} · שקופית ${s.slide}${s.outside ? " · מחוץ לחומר" : ""}</div></span>
      <span class="go">לשקופית ↗</span></a>`).join("");
  const books = r.books.map(b => `<a class="sr-row" href="/api/book?b=${b.book}&from=${b.page}&to=${b.page}" target="_blank" rel="noopener">
      <span class="subj-chip ${b.subject}">${esc(SUBJECT_NAMES[b.subject])}</span>
      <span><div class="what"><span class="ltr">${esc(b.chapter)} · ${esc(b.sub || b.chapterTitle)}</span>${b.included ? "" : ' <span class="tag-out">לא במבחן</span>'}</div><div class="snippet">${highlight(b.snippet, terms)}</div></span>
      <span class="go">${b.printed ? `עמ׳ ${b.printed}` : "לעמוד"} ↗</span></a>`).join("");
  const empty = !defs && !slides && !books;
  box.hidden = false;
  box.innerHTML = empty ? `<div class="sr-empty">לא נמצא דבר עבור „${esc(q)}”. נסה/י מונח באנגלית או בעברית בכתיב אחר.</div>` : `
    ${defs ? `<div class="sr-group"><h3>הגדרה</h3>${defs}</div>` : ""}
    ${slides ? `<div class="sr-group"><h3>במצגות</h3>${slides}</div>` : ""}
    ${books ? `<div class="sr-group"><h3>בספרים (פרקי הסילבוס)</h3>${books}${r.bookTotal > r.books.length ? `<p class="sr-more">מוצגים ${r.books.length} העמודים הרלוונטיים ביותר מתוך ${r.bookTotal}</p>` : ""}</div>` : ""}`;
}

function initSearch() {
  const input = $("#search"), box = $("#search-results");
  input.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => runSearch(input.value), 220); });
  input.addEventListener("focus", () => { if (input.value.trim().length >= 2 && box.innerHTML) box.hidden = false; });
  document.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.focus(); input.select(); }
    if (e.key === "Escape") { box.hidden = true; input.blur(); }
  });
  document.addEventListener("click", e => { if (!box.contains(e.target) && !e.target.closest(".search-field")) box.hidden = true; });
}

function summaryBlock(md, section) {
  const { html, toc } = renderSummary(md, { pres: section.pres, section: section.id });
  return `<div class="summary-layout">
    <article class="panel summary">${html}</article>
    <aside class="panel sum-toc"><div class="toc-title">בסיכום</div>${toc.map(x => `<a href="#${x.id}" data-target="${x.id}">${esc(x.text)}</a>`).join("")}</aside>
  </div>`;
}

/* ---------- tabs ---------- */
function showTab(name) {
  if (!document.getElementById(`tab-${name}`)) name = "home";
  document.querySelectorAll(".segmented button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  document.querySelectorAll(".tab-panel").forEach(p => (p.hidden = p.id !== `tab-${name}`));
  if (location.hash !== `#${name}`) history.replaceState(null, "", `${location.search}#${name}`);
  if (name === "topics" && state.schedule) openTopics();
  if (name === "questions" && state.schedule) openQuiz();
  if (name === "terms" && state.schedule) openTerms();
}

/* ---------- boot ---------- */
async function boot() {
  document.querySelectorAll(".segmented button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
  showTab((location.hash || "#home").slice(1));
  initSearch();
  try {
    const [schedule, progress] = await Promise.all([loadJSON("/data/schedule.json"), loadJSON("/data/progress.json")]);
    state.schedule = schedule;
    state.progress = Object.assign({ version: 3, done: {}, calendarSrc: "" }, progress);
    state.progress.done ||= {};
    // backup copy of the calendar code in this browser, in case a save to the folder failed
    let localCal = "";
    try { localCal = localStorage.getItem("yedah.calendarSrc") || ""; } catch {}
    if (!state.progress.calendarSrc && localCal) { state.progress.calendarSrc = localCal; save(); }
    else if (state.progress.calendarSrc) { try { localStorage.setItem("yedah.calendarSrc", state.progress.calendarSrc); } catch {} }
    renderOverall();
    renderSubjects();
    renderCalendar();
    if (location.hash === "#topics") openTopics();
    if (location.hash === "#questions") openQuiz();
    if (location.hash === "#terms") openTerms();
    if (!window.PHONE && typeof macTransport === "object") { Sync.transport = macTransport; syncNow(); setInterval(() => { if (!document.hidden) syncNow(); }, 300000); }
  } catch (e) {
    $("#subjects").innerHTML = `<div class="panel empty"><p>לא הצלחתי לטעון את הנתונים (${esc(e.message)}). יש לפתוח את האפליקציה דרך Start Yedah.command.</p></div>`;
  }
}
if (!window.PHONE) addEventListener("DOMContentLoaded", boot); // the phone app calls boot() once its content is ready
