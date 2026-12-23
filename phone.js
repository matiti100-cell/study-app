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
function viewImage(src) {
  frame("", `<div class="v-img"><img src="${esc(src)}" alt=""></div>`);
  $(".v-img", viewer).addEventListener("click", e => e.currentTarget.classList.toggle("zoom"));
}
async function openSlides(s, n) {
  const p = (LS.get("manifest")?.packs || []).find(x => x.name === `slides-${s.id}`);
  if (!p) return;
  if (!have()[p.name]) {
    frame(s.name, `<div class="v-msg"><p>המצגת המלאה עוד לא במכשיר (${mb(p.size)}).</p><button class="btn" id="v-get">הורדה ופתיחה</button></div>`);
    $("#v-get").addEventListener("click", async ev => {
      const b = ev.currentTarget; b.disabled = true;
      try { let got = 0; await getPack(p, k => { got += k; b.textContent = `${Math.round((100 * got) / p.size)}%`; }); if (b.isConnected) openSlides(s, n); renderPhonePanel(); }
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

/* ---------- home panel (in place of the calendar) ---------- */
let busyText = "";
renderCalendar = () => renderPhonePanel();
function renderPhonePanel() {
  const el = $("#calendar"), m = LS.get("manifest");
  if (!m) return;
  const slides = missing(m, p => p.group === "slides"), size = slides.reduce((s, p) => s + p.size, 0);
  const sync = Sync.busy ? "מסנכרן…" : Sync.error ? (Sync.error.key ? "המפתח פג או בוטל – ההתקדמות נשמרת רק כאן" : "אין חיבור – ההתקדמות נשמרת כאן ותסונכרן אחר כך")
    : Sync.at ? `סונכרן ב-${new Date(Sync.at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}` : "ממתין לסנכרון";
  el.innerHTML = `<div class="cal-head"><h2>המכשיר הזה</h2><span class="muted" id="sync-text">${sync}</span></div>
    <div class="phone-panel">
      <div class="phone-row"><span>${slides.length ? `מצגות מלאות: ${m.packs.filter(p => p.group === "slides").length - slides.length} מתוך ${m.packs.filter(p => p.group === "slides").length} במכשיר` : "כל המצגות במכשיר"}</span>
        ${slides.length ? `<button class="btn secondary" id="get-all" ${busyText ? "disabled" : ""}>${busyText || `הורדת הכול · ${mb(size)}`}</button>` : ""}</div>
      <div class="phone-row"><span>החומר עודכן ב-${esc(m.built)}</span><button class="btn secondary" id="refresh">בדיקת עדכון</button></div>
      <div class="phone-row"><span>${Sync.error?.key ? "דרוש מפתח חדש" : "הסרת החומר והמפתח מהמכשיר"}</span>${Sync.error?.key ? `<button class="btn" id="new-key">הזנת מפתח</button>` : `<button class="link-btn danger" id="wipe">ניתוק</button>`}</div>
    </div>`;
  $("#get-all")?.addEventListener("click", async () => {
    busyText = "0%"; renderPhonePanel();
    try { await getPacks(slides, (g, t) => { busyText = `${Math.round((100 * g) / t)}%`; const b = $("#get-all"); if (b) b.textContent = busyText; }); }
    catch (e) { toast(problem(e), true); }
    busyText = ""; renderPhonePanel();
  });
  $("#refresh").addEventListener("click", async () => { toast("בודק…"); try { if (!(await update())) toast("הכול מעודכן"); } catch (e) { toast(problem(e), true); } syncNow(); });
  $("#new-key")?.addEventListener("click", () => askKey());
  $("#wipe")?.addEventListener("click", async () => {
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
