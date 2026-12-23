/* Phone app: unlocking, downloading the private content, offline search, slide viewer, sync with GitHub. */
"use strict";
{
const { owner, repo, api } = window.PHONE;
const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem("yedah." + k)); } catch { return null; } },
  set(k, v) { localStorage.setItem("yedah." + k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem("yedah." + k); },
};
const gate = $("#gate");
const mb = n => `${Math.max(1, Math.round(n / 1e6))}MB`;

/* ---------- GitHub ---------- */
async function gh(path, opts = {}, raw = false) {
  const r = await fetch(`${api}/repos/${owner}/${repo}/contents/${path}`, { cache: "no-store", ...opts,
    headers: { Authorization: `Bearer ${LS.get("key") || ""}`, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" } });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error(r.status), { key: true });
  return r;
}

/* ---------- content packs: 4 bytes header length, JSON header [{k: address, t: type, n: length}], files ---------- */
const have = () => LS.get("packs") || {};
async function manifest() {
  const r = await gh("manifest.json", {}, true);
  if (!r.ok) throw Object.assign(new Error(r.status), { key: r.status === 404 });
  return r.json();
}
async function getPack(p, onbytes) {
  const r = await gh(`packs/${p.name}.pack`, {}, true);
  if (!r.ok) throw new Error(`${p.name}: ${r.status}`);
  const buf = new Uint8Array(p.size), reader = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > p.size) throw new Error(`${p.name}: size`);
    buf.set(value, got); got += value.length; onbytes(value.length);
  }
  if (got !== p.size) throw new Error(`${p.name}: incomplete`);
  const len = new DataView(buf.buffer).getUint32(0, true);
  const files = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + len)));
  const cache = await caches.open(`pack:${p.name}:${p.sha}`);
  let at = 4 + len;
  for (const f of files) {
    await cache.put(f.k, new Response(buf.slice(at, at + f.n), { headers: { "Content-Type": f.t } }));
    at += f.n;
  }
  LS.set("packs", { ...have(), [p.name]: p.sha });      // marked only once it is complete
  for (const k of await caches.keys()) if (k.startsWith(`pack:${p.name}:`) && k !== `pack:${p.name}:${p.sha}`) await caches.delete(k);
}
const missing = (m, test) => m.packs.filter(p => test(p) && have()[p.name] !== p.sha);
const needed = p => p.group !== "slides" || have()[p.name];  // slides already on the phone are kept up to date
async function dropOld(m) {              // packs that are no longer part of the app
  const names = new Set(m.packs.map(p => p.name)), h = have();
  for (const k of await caches.keys()) if (k.startsWith("pack:") && !names.has(k.split(":")[1])) await caches.delete(k);
  for (const n of Object.keys(h)) if (!names.has(n)) delete h[n];
  LS.set("packs", h);
}
async function getPacks(list, onprogress) {
  const total = list.reduce((s, p) => s + p.size, 0);
  let got = 0;
  for (const p of list) await getPack(p, n => { got += n; onprogress(got, total); });
}

/* ---------- unlocking ---------- */
function showGate(html) { document.body.classList.add("locked"); gate.innerHTML = `<div class="gate-card"><img src="icon-192.png" alt="" width="72" height="72">${html}</div>`; }
const problem = e => e.key ? "המפתח לא התקבל. בדקו שהועתק במלואו, שלא פג תוקפו, ושיש לו גישה ל-study-data."
  : navigator.onLine ? `ההורדה נכשלה (${e.message}). אפשר לנסות שוב – מה שכבר ירד נשמר.` : "אין חיבור לאינטרנט.";
function askKey(message = "") {
  showGate(`<h1>ידע 2027</h1><p>האפליקציה פרטית. כדי לפתוח אותה במכשיר הזה, הדביקו את מפתח ה-GitHub. עושים את זה פעם אחת.</p>
    <form id="key-form"><input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" aria-label="מפתח GitHub" dir="ltr">
    <p class="error-text" ${message ? "" : "hidden"}>${rich(message)}</p><button class="btn">פתיחה</button></form>`);
  $("#key-form").addEventListener("submit", e => {
    e.preventDefault();
    const v = $("#key").value.trim();
    if (!v) return;
    LS.set("key", v);
    firstRun();
  });
}
async function firstRun() {
  showGate(`<h1>מוריד את החומר</h1><p id="dl">מתחבר…</p><div class="line"><span id="dl-bar"></span></div><p class="muted">רק בפעם הראשונה. אחר כך הכול עובד גם בלי אינטרנט.</p>`);
  try {
    const m = await manifest();
    LS.set("manifest", m);
    await getPacks(missing(m, needed), (got, total) => { $("#dl").textContent = `${mb(got)} מתוך ${mb(total)}`; $("#dl-bar").style.width = `${(100 * got) / total}%`; });
    navigator.storage?.persist?.();
    LS.set("ready", true);
    start();
  } catch (e) {
    if (e.key) { LS.del("key"); askKey(problem(e)); return; }
    showGate(`<h1>לא הושלם</h1><p>${rich(problem(e))}</p><button class="btn" id="retry">ניסיון נוסף</button>`);
    $("#retry").addEventListener("click", firstRun);
  }
}

/* ---------- the phone's versions of the site's functions ---------- */
const siteLoad = loadJSON;
loadJSON = async path => {
  if (path === "/data/progress.json") return LS.get("progress") || {};
  if (path.startsWith("/api/search?")) return phoneSearch(new URLSearchParams(path.split("?")[1]).get("q"));
  return siteLoad(path);
};
saveNow = async () => {
  try { LS.set("progress", state.progress); scheduleSync(); }
  catch { toast("השמירה במכשיר נכשלה – אין מספיק מקום פנוי", true); }
};
addEventListener("pagehide", () => { if (state.progress) LS.set("progress", state.progress); });

const phoneTransport = {
  async pull() {
    const r = await gh("progress.json?ref=progress");
    if (r.status === 404) return { sha: null, progress: null, base: LS.get("base") };
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    return { sha: j.sha, base: LS.get("base"), progress: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\s/g, "")), c => c.charCodeAt(0)))) };
  },
  async push(progress, sha) {
    let bin = "";
    for (const b of new TextEncoder().encode(JSON.stringify(progress))) bin += String.fromCharCode(b);
    const r = await gh("progress.json", { method: "PUT", body: JSON.stringify({ message: "progress", branch: "progress", content: btoa(bin), ...(sha ? { sha } : {}) }) });
    if (!r.ok) throw Object.assign(new Error(r.status), { conflict: r.status === 409 || r.status === 422 });
  },
  async setBase(p) { LS.set("base", p); },
  async keep() { LS.set("progress", state.progress); },
};

/* ---------- search: the site's app/search.py, without the book pages ---------- */
const norm = s => (s || "").replace(/[\u0591-\u05C7]/g, "").toLowerCase().replace(/[״"׳'`’]/g, "").replace(/[-‐–—_/]/g, " ").replace(/\s+/g, " ").trim();
let index = null;
async function phoneSearch(query) {
  const q = norm(query);
  index ||= Promise.all([siteLoad("/data/search/definitions.json"), siteLoad("/data/search/slides.json")]).then(([defs, slides]) => ({
    defs: defs.map(d => ({ d, he: norm(d.he), en: norm(d.en), def: norm(d.def) })), slides: slides.map(s => ({ s, t: norm(s.title) })) }));
  const { defs, slides } = await index;
  const one = t => !t ? 0 : t === q ? 100 : t.startsWith(q) || q.startsWith(t + " ") ? 70 - Math.min(t.length - q.length, 20) : t.includes(" " + q) ? 45 : t.includes(q) ? 30 : 0;
  const scored = [];
  for (const x of defs) {
    let s = Math.max(one(x.he), one(x.en));
    if (!s && q.length >= 3 && x.def.includes(q)) s = 8;
    if (s) scored.push({ s: s + (x.d.source.startsWith("מילון") ? 6 : 0) - (x.d.subject === "other" ? 10 : 0), x });
  }
  scored.sort((a, b) => b.s - a.s);
  const terms = [q];
  for (const { s, x } of scored.slice(0, 4)) if (s >= 45) for (const t of [x.en, x.he]) if (t.length >= 3 && !terms.includes(t)) terms.push(t);
  terms.length = Math.min(terms.length, 4);
  const hits = [];
  for (const { s, t } of slides) { const hit = terms.find(w => t.includes(w)); if (hit) hits.push([t.startsWith(hit) ? 0 : 1, s]); }
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  hits.sort(([a, s], [b, t]) => a - b || cmp(s.subject, t.subject) || cmp(s.section, t.section) || s.slide - t.slide);
  return { query, terms, definitions: scored.slice(0, 10).map(o => o.x.d), slides: hits.slice(0, 14).map(h => h[1]), books: [], bookTotal: 0 };
}

/* ---------- links: slides open in a viewer, book pages stay on the Mac ---------- */
const sections = () => state.schedule.topics.flatMap(t => t.sections);
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin) return;
  if (url.pathname === "/api/book") {
    e.preventDefault();
    toast(`${a.textContent.replace("📖", "").trim()} – הספרים נשארים במחשב`, true);
  } else if (/^\/api\/(slide|figure)$/.test(url.pathname)) {
    e.preventDefault();
    viewImage(url.pathname + url.search);
  } else {
    const path = decodeURI(url.pathname).slice(1), s = sections().find(x => x.pres && x.pres === path);
    if (s) { e.preventDefault(); openSlides(s, Number(url.hash.match(/page=(\d+)/)?.[1] || 1)); }
  }
}, true);

const viewer = document.createElement("div");
viewer.className = "viewer"; viewer.hidden = true;
document.body.append(viewer);
const closeViewer = () => { viewer.hidden = true; viewer.innerHTML = ""; document.body.classList.remove("viewing"); };
function frame(title, inner) {
  viewer.innerHTML = `<div class="v-top"><button class="v-close" aria-label="סגירה">✕</button><span class="v-title">${rich(title)}</span><span class="v-count num"></span></div><div class="v-body">${inner}</div>`;
  viewer.hidden = false; document.body.classList.add("viewing");
  $(".v-close", viewer).addEventListener("click", closeViewer);
}
function viewImage(src, title = "") {
  frame(title, `<div class="v-img"><img src="${esc(src)}" alt=""></div>`);
  $(".v-img", viewer).addEventListener("click", e => e.currentTarget.classList.toggle("zoom"));
}
async function openSlides(s, n) {
  const p = (LS.get("manifest")?.packs || []).find(x => x.name === `slides-${s.id}`);
  if (!p) return;
  if (!have()[p.name]) {
    const one = `/api/slide?s=${s.id}&n=${n}`;   // slides that questions point to are always on the phone
    if (await caches.match(one)) { viewImage(one, `${s.name} · שקופית ${n}`); return; }
    frame(s.name, `<div class="v-msg"><p>המצגת המלאה עוד לא במכשיר (${mb(p.size)}).</p><button class="btn" id="v-get">הורדה ופתיחה</button></div>`);
    $("#v-get").addEventListener("click", async ev => {
      const b = ev.currentTarget; b.disabled = true;
      try { let got = 0; await getPack(p, k => { got += k; b.textContent = `${Math.round((100 * got) / p.size)}%`; }); if (b.isConnected) openSlides(s, n); }
      catch (err) { b.disabled = false; b.textContent = "ניסיון נוסף"; toast(problem(err), true); }
    });
    return;
  }
  const show = k => {
    n = Math.min(Math.max(k, 1), p.count);
    $(".v-count", viewer).textContent = `${n} / ${p.count}`;
    const box = $(".v-img", viewer);
    box.classList.remove("zoom");
    box.innerHTML = `<img src="/api/slide?s=${s.id}&n=${n}" alt="שקופית ${n}">`;
  };
  frame(s.name, `<div class="v-img"></div><div class="v-nav"><button class="btn secondary" data-step="-1">הקודמת</button><button class="btn" data-step="1">הבאה</button></div>`);
  const box = $(".v-img", viewer);
  viewer.querySelectorAll("[data-step]").forEach(b => b.addEventListener("click", () => show(n + Number(b.dataset.step))));
  box.addEventListener("click", () => box.classList.toggle("zoom"));
  let x0 = null;
  box.addEventListener("touchstart", e => { x0 = e.touches.length === 1 && !box.classList.contains("zoom") ? e.touches[0].clientX : null; }, { passive: true });
  box.addEventListener("touchend", e => { const dx = x0 === null ? 0 : e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(n + (dx > 0 ? 1 : -1)); });
  show(n);
}

/* ---------- home tab: countdown, timeline, this device ---------- */
const siteShowTab = showTab;
showTab = name => { document.body.classList.remove("study"); siteShowTab(name); document.body.dataset.tab = $(".tabbar [aria-selected=true]")?.dataset.tab || "home"; scrollTo(0, 0); };

const tickIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4 8-9"/></svg>`;
const inDays = n => n === 0 ? "היום" : n === 1 ? "מחר" : n === 2 ? "בעוד יומיים" : `בעוד ${n} ימים`;
const leftDays = n => n === 0 ? "יום אחרון" : n === 1 ? "נשאר יום" : n === 2 ? "נשארו יומיים" : `נשארו ${n} ימים`;
const range = (a, b) => `<span class="num">${a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`}</span>`;

renderOverall = () => {
  const all = subjects().flatMap(units), n = all.filter(u => isDone(u.id)).length, pct = Math.round((100 * n) / all.length);
  const exam = state.schedule.exam.slice(0, 10), d = Math.max(daysBetween(todayISO(), exam), 0), len = 2 * Math.PI * 34;
  $("#hero").innerHTML = `<div class="hero">
    <div><div class="hero-days"><b class="num">${d}</b><span>ימים למבחן</span></div>
      <p>מועד א׳ · ${parseISO(exam).toLocaleDateString("he-IL", { weekday: "long" })}, <span class="num">${fmt(exam)}.${exam.slice(0, 4)}</span></p></div>
    <div class="ring" role="img" aria-label="הושלמו ${pct} אחוז מהחומר"><svg viewBox="0 0 80 80" aria-hidden="true">
      <defs><linearGradient id="ring-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3fc6a6"/><stop offset="1" stop-color="#4f8df5"/></linearGradient></defs>
      <circle cx="40" cy="40" r="34"/><circle class="on" cx="40" cy="40" r="34" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - n / all.length)}"/></svg>
      <div><b class="num">${pct}%</b><small>הושלם</small></div></div>
  </div>`;
};

let openRow; // the subject whose parts are shown; at first, the one to study now
renderSubjects = () => {
  const today = todayISO(), { registration: reg, breakPeriod: brk, exam, examB } = state.schedule;
  const left = t => units(t).filter(u => !isDone(u.id)).length;
  const now = [...subjects()].sort((a, b) => (a.planned.from < b.planned.from ? -1 : 1)).find(left);
  if (openRow === undefined) openRow = now?.id || null;
  const when = (from, to) => today > to ? "" : today >= from ? leftDays(daysBetween(today, to)) : inDays(daysBetween(today, from));
  const event = (name, a, b, cls = "") => ({ from: a.slice(0, 10), html: `<li class="ev ${cls} ${today > b.slice(0, 10) ? "past" : ""}"><span class="dot"></span>
    <div class="t-row"><span class="t-main"><span class="t-name">${name}</span><small>${range(a.slice(0, 10), b.slice(0, 10))}</small></span><span class="t-when">${when(a.slice(0, 10), b.slice(0, 10))}</span></div></li>` });
  const rows = subjects().map(t => {
    const u = units(t), n = u.length - left(t), { from, to } = t.planned, all = n === u.length, late = !all && today > to, open = openRow === t.id;
    const label = i => t.sections.find(s => s.id === i.id)?.name || i.label;
    return { from, html: `<li class="subj ${t.color} ${all ? "all" : ""} ${t === now ? "now" : ""}"><span class="dot">${all ? tickIcon : ""}</span>
      <button class="t-row" data-row="${t.id}" aria-expanded="${open}"><span class="t-main"><span class="t-name">${esc(t.name)}</span><small>${range(from, to)}${all ? "" : ` · ${n} מתוך ${u.length}`}</small></span>
        <span class="t-when ${late ? "late" : ""}">${all ? "הושלם" : late ? "באיחור" : when(from, to)}</span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>
      ${open ? `<div class="parts">${u.map(x => `<button class="part" data-unit="${x.id}" aria-pressed="${isDone(x.id)}"><span class="box">${tickIcon}</span>${esc(label(x))}</button>`).join("")}</div>` : ""}</li>` };
  });
  rows.push(event("הפסקה", brk.from, brk.to), event("הרשמה למבחן", reg.open, reg.close, "key"), event("מבחן · מועד א׳", exam, exam, "key"), event("מבחן · מועד ב׳", examB, examB));
  rows.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  $("#subjects").innerHTML = `<h2 class="home-h">הלו״ז שלי</h2><ul class="panel timeline">${rows.map(r => r.html).join("")}</ul>`;
  $("#subjects").querySelectorAll("[data-row]").forEach(b => b.addEventListener("click", () => { openRow = openRow === b.dataset.row ? null : b.dataset.row; renderSubjects(); }));
  $("#subjects").querySelectorAll("[data-unit]").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.unit;
    if (isDone(id)) delete state.progress.done[id]; else state.progress.done[id] = true;
    save(); renderSubjects(); renderOverall();
  }));
};

renderCalendar = () => renderPhonePanel();
let panelOpen = false;
function renderPhonePanel() {
  const el = $("#calendar"), m = LS.get("manifest");
  if (!m) return;
  const sync = Sync.busy ? "מסנכרן…" : Sync.error ? (Sync.error.key ? "המפתח פג או בוטל" : "אין חיבור – יסונכרן אחר כך")
    : Sync.at ? `סונכרן ב-${new Date(Sync.at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}` : "ממתין לסנכרון";
  el.innerHTML = `<div class="panel phone-panel">
    <a class="phone-row" href="https://calendar.google.com/" target="_blank" rel="noopener"><span>היומן שלי ב-Google</span><span class="muted">פתיחה ↗</span></a>
    ${Sync.error?.key ? `<div class="phone-row"><span>דרוש מפתח חדש. ההתקדמות נשמרת בינתיים כאן.</span><button class="btn" id="new-key">הזנה</button></div>` : ""}
    <details ${panelOpen ? "open" : ""}><summary class="phone-row"><span>המכשיר הזה</span><span class="muted" id="sync-text">${sync}</span></summary>
      <div class="phone-row"><span>החומר עודכן ב-<span class="num">${esc(m.built)}</span></span><button class="link-btn" id="refresh">בדיקת עדכון</button></div>
      <div class="phone-row"><span>הסרת החומר והמפתח</span><button class="link-btn danger" id="wipe">ניתוק</button></div></details>
  </div>`;
  $("details", el).addEventListener("toggle", e => { panelOpen = e.target.open; });
  $("#refresh").addEventListener("click", async () => { toast("בודק…"); try { if (!(await update())) toast("הכול מעודכן"); } catch (e) { toast(problem(e), true); } syncNow(); });
  $("#new-key")?.addEventListener("click", () => askKey());
  $("#wipe").addEventListener("click", async () => {
    if (!confirm("למחוק מהמכשיר את כל החומר ואת המפתח? ההתקדמות שכבר סונכרנה נשמרת ב-GitHub.")) return;
    await syncNow();
    if (Sync.error && !confirm("ההתקדמות האחרונה עוד לא סונכרנה ותאבד. להמשיך?")) return;
    Sync.transport = null; state.progress = null;
    for (const k of Object.keys(localStorage)) if (k.startsWith("yedah.")) localStorage.removeItem(k);
    for (const k of await caches.keys()) if (k.startsWith("pack:")) await caches.delete(k);
    location.reload();
  });
}

/* ---------- start ---------- */
async function update() {
  const m = await manifest(), list = missing(m, needed);
  await dropOld(m);
  if (!list.length) { LS.set("manifest", m); renderPhonePanel(); return false; }
  await getPacks(list, () => {});
  LS.set("manifest", m);
  if ((quiz.run && !quiz.run.finished) || (tm.session && !tm.session.done) || !viewer.hidden) toast("חומר חדש הורד – יופיע בפתיחה הבאה");
  else { LS.set("progress", state.progress); location.reload(); }
  return true;
}
async function start() {
  if (!LS.get("progress")) {             // a new phone: take the progress made elsewhere first
    state.progress = { version: 3 };
    Sync.transport = phoneTransport;
    await syncNow();
    LS.set("progress", state.progress);
  }
  Sync.transport = phoneTransport;
  Sync.onstatus = renderPhonePanel;
  document.body.classList.remove("locked"); gate.innerHTML = "";
  await boot();
  syncNow();
  update().catch(e => { if (e.key) { Sync.error = e; renderPhonePanel(); } });
}
addEventListener("online", () => syncNow());

(async () => {
  if (!("serviceWorker" in navigator)) { showGate("<h1>ידע 2027</h1><p>הדפדפן הזה לא יכול לשמור את האפליקציה. פתחו אותה ב-Safari או ב-Chrome, בלי מצב פרטי.</p>"); return; }
  await navigator.serviceWorker.register("sw.js");
  if (!navigator.serviceWorker.controller) await Promise.race([
    new Promise(r => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true })), new Promise(r => setTimeout(r, 8000))]);
  if (!navigator.serviceWorker.controller) { await navigator.serviceWorker.ready; if (!sessionStorage.getItem("again")) { sessionStorage.setItem("again", "1"); location.reload(); return; } }
  if (LS.get("ready")) start(); else if (LS.get("key")) firstRun(); else askKey();
})().catch(e => showGate(`<h1>ידע 2027</h1><p>הפתיחה נכשלה (${esc(e.message)}). סגרו ופתחו שוב.</p>`));
}
