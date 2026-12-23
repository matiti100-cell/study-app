/* Keeps progress the same on the Mac and the phone. Both devices merge with the copy kept in the
   private GitHub repository: three-way, against the version they last agreed on (base).
   A transport supplies pull() → {sha, progress, base} | null, push(progress, sha), setBase(progress), keep(). */
"use strict";

const SYNC_KEYS = ["done", "answers", "qfeedback", "srs", "srsNew"]; // calendarSrc holds an e-mail address: never synced
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
const same = (a, b) => canon(a) === canon(b);
const syncPart = p => JSON.parse(JSON.stringify(Object.fromEntries(SYNC_KEYS.map(k => [k, p?.[k] || {}]))));

function mergeAnswer(b, l, r, noBase) {
  if (noBase) return (l.n - r.n || (l.at > r.at ? 1 : -1)) > 0 ? l : r;
  b ||= { n: 0, correct: 0 };
  if (same(l, b) || l.n < b.n) return r;       // unchanged here, or an old tab
  if (same(r, b) || r.n < b.n) return l;
  const late = l.at >= r.at ? l : r;           // answered on both devices since the last sync
  return { ...late, n: l.n + r.n - b.n, correct: l.correct + r.correct - b.correct, wrongEver: !!(l.wrongEver || r.wrongEver) };
}
function mergeCard(b, l, r) {
  if (b && same(l, b)) return r;
  if (b && same(r, b)) return l;
  return (l.due >= r.due) === !b ? l : r;      // reviewed on both: keep the sooner review; never synced before: the later one is newer
}
function mergeFeedback(b, l, r) {
  if (b && same(l, b)) return r;
  if (b && same(r, b)) return l;
  const note = l.note && r.note && l.note !== r.note ? `${l.note} / ${r.note}` : l.note || r.note;
  return { ...r, ...l, ...(note ? { note } : {}) };
}
function mergeProgress(base, local, remote) {
  const noBase = !base;
  const L = syncPart(local), R = syncPart(remote), B = syncPart(base), out = { done: {} };
  for (const k of new Set([...Object.keys(L.done), ...Object.keys(R.done)])) {
    const l = !!L.done[k], r = !!R.done[k], b = !!B.done[k];
    if (noBase ? l || r : l !== b ? l : r) out.done[k] = true;
  }
  for (const [key, fn] of [["answers", mergeAnswer], ["srs", mergeCard], ["qfeedback", mergeFeedback]]) {
    out[key] = {};
    for (const id of new Set([...Object.keys(R[key]), ...Object.keys(L[key])])) {
      const l = L[key][id], r = R[key][id];   // these are never deleted by the app, so a missing one is just new to this device
      out[key][id] = !l ? r : !r ? l : same(l, r) ? l : fn(B[key][id], l, r, noBase);
    }
  }
  const l = L.srsNew, r = R.srsNew, b = B.srsNew;
  out.srsNew = !l.date ? r : !r.date ? l : l.date !== r.date ? (l.date > r.date ? l : r)
    : { date: l.date, count: noBase ? Math.max(l.count, r.count) : Math.max(l.count, r.count, l.count + r.count - (b.date === l.date ? b.count : 0)) };
  return out;
}

const Sync = { transport: null, busy: null, again: false, timer: null, at: null, error: null, onstatus: () => {} };
function scheduleSync(ms = 8000) { if (!Sync.transport) return; clearTimeout(Sync.timer); Sync.timer = setTimeout(syncNow, ms); }
function syncNow() {
  clearTimeout(Sync.timer);
  if (!Sync.transport) return Promise.resolve();
  if (Sync.busy) { Sync.again = true; return Sync.busy; }
  Sync.busy = runSync().then(() => { Sync.error = null; Sync.at = Date.now(); }, e => { Sync.error = e; })
    .finally(() => { Sync.busy = null; Sync.onstatus(); if (Sync.again) { Sync.again = false; if (!Sync.error) scheduleSync(1000); } });
  Sync.onstatus();
  return Sync.busy;
}
async function runSync() {
  const t = Sync.transport;
  for (let attempt = 0; ; attempt++) {
    const got = await t.pull();
    if (!got) return;
    const local = syncPart(state.progress), merged = mergeProgress(got.base, local, got.progress);
    const changedHere = !same(merged, local);
    if (changedHere) { Object.assign(state.progress, JSON.parse(JSON.stringify(merged))); await t.keep(); }
    if (!got.progress || !same(merged, syncPart(got.progress))) {
      try { await t.push(merged, got.sha); }
      catch (e) { if (e.conflict && attempt < 3) continue; throw e; }
    }
    if (!got.base || !same(syncPart(got.base), merged)) await t.setBase(merged);
    if (changedHere) { renderOverall(); renderSubjects(); }
    return;
  }
}
document.addEventListener("visibilitychange", () => { if (state.progress) syncNow(); });

/* ---------- Mac: through the local server, which holds the key ---------- */
const macTransport = {
  async pull() {
    const r = await fetch("/api/phone/progress", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    if (!j.configured) { Sync.transport = null; return null; }
    return j;
  },
  async send(body) {
    const r = await fetch("/api/phone/progress", { method: "POST", headers: { "Content-Type": "application/json", "X-Yedah": "1" }, body: JSON.stringify(body) });
    if (!r.ok) throw Object.assign(new Error(r.status), { conflict: r.status === 409 });
  },
  push(progress, sha) { return this.send({ progress, sha }); },
  setBase(base) { return this.send({ base }); },
  keep() { return saveNow(); },
};
