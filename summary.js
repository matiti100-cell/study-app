/* Renders data/summaries/<section>.md – a small Markdown subset plus three directives:
   [[book:<book>:<pdfPage>:<printedPage>]]  → link chip to that book page
   [[slides:<from>-<to>]]                     → link chip to the section's presentation
   [[fig:<book>:<pdfPage>:<x0,y0,x1,y1>|caption]] → figure cropped from the book
   [[slide:<n>[:x0,y0,x1,y1]|caption]]        → image of a slide of the section's presentation
   ::: title  …  :::                          → highlighted box (e.g. key points)
   Uses esc() from app.js. */
"use strict";

const BOOK_NAMES = { lehninger: "Lehninger", alberts: "Alberts", berne: "Berne & Levy" };
const summaryCache = {};

async function loadSummary(sectionId) {
  if (!(sectionId in summaryCache)) {
    const r = await fetch(`/data/summaries/${sectionId}.md`, { cache: "no-store" });
    summaryCache[sectionId] = r.ok ? await r.text() : null;
  }
  return summaryCache[sectionId];
}

function inline(text, ctx) {
  let h = esc(text);
  h = h.replace(/`([^`]+)`/g, '<span class="formula">$1</span>');
  h = h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  h = h.split(/(\[\[[^\]]*\]\])/).map(p => p.startsWith("[[") ? p : ltrRuns(p)).join("");
  h = h.replace(/\[\[book:(\w+):(\d+):(\d+)\]\]/g, (_, b, pdf, pr) =>
    `<a class="ref-chip" href="/api/book?b=${b}&from=${pdf}&to=${Number(pdf) + 1}" target="_blank" rel="noopener">📖 ${BOOK_NAMES[b] || b} ${b === "berne" ? "עמ׳ PDF" : "עמ׳"} ${pr}</a>`);
  h = h.replace(/\[\[slides:(\d+)(?:-(\d+))?\]\]/g, (_, a, b) => ctx.pres
    ? `<a class="ref-chip slide" href="/${encodeURI(ctx.pres)}#page=${a}" target="_blank" rel="noopener">▶︎ שקופיות <span class="ltr">${a}${b ? "–" + b : ""}</span></a>`
    : "");
  return h;
}

function figure(spec) {
  const m = spec.match(/^fig:(\w+):(\d+):([\d.,]+)\|(.*)$/);
  if (!m) return "";
  const src = `/api/figure?b=${m[1]}&p=${m[2]}&clip=${m[3]}`;
  return `<figure class="sum-fig"><a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${esc(m[4])}" loading="lazy"></a><figcaption>${rich(m[4])}</figcaption></figure>`;
}

function slideFig(spec, ctx) {
  const m = spec.match(/^slide:(\d+)(?::([\d.,]+))?\|(.*)$/);
  if (!m || !ctx.section) return "";
  const src = `/api/slide?s=${encodeURIComponent(ctx.section)}&n=${m[1]}${m[2] ? "&clip=" + m[2] : ""}`;
  const link = ctx.pres ? `/${encodeURI(ctx.pres)}#page=${m[1]}` : src;
  return `<figure class="sum-fig slide-fig"><a href="${link}" target="_blank" rel="noopener"><img src="${src}" alt="${esc(m[3])}" loading="lazy"></a><figcaption>${inline(m[3], ctx)} <span class="muted ltr">(שקופית ${m[1]})</span></figcaption></figure>`;
}

function renderSummary(md, ctx) {
  const lines = md.split("\n");
  const out = [], toc = [];
  let i = 0, inList = 0;
  const closeLists = (to = 0) => { while (inList > to) { out.push("</ul>"); inList--; } };
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trimEnd();
    if (!line.trim()) { closeLists(); i++; continue; }
    let m;
    if ((m = line.match(/^\[\[(fig:.+)\]\]$/))) { closeLists(); out.push(figure(m[1])); i++; continue; }
    if ((m = line.match(/^\[\[(slide:.+)\]\]$/))) { closeLists(); out.push(slideFig(m[1], ctx)); i++; continue; }
    if ((m = line.match(/^:::\s*(.*)$/))) {
      closeLists();
      const body = [];
      i++;
      while (i < lines.length && !/^:::\s*$/.test(lines[i].trim())) { body.push(lines[i]); i++; }
      i++;
      const inner = renderSummary(body.join("\n"), ctx).html;
      out.push(`<div class="sum-box">${m[1] ? `<div class="sum-box-title">${inline(m[1], ctx)}</div>` : ""}${inner}</div>`);
      continue;
    }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      closeLists();
      const lvl = m[1].length;
      if (lvl === 1) { i++; continue; } // title is shown in the page header
      const id = `s-${toc.length}`;
      if (lvl === 2) toc.push({ id, text: m[2] });
      out.push(`<h${lvl + 1} id="${id}">${inline(m[2], ctx)}</h${lvl + 1}>`);
      i++; continue;
    }
    if (line.startsWith("|")) {
      closeLists();
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(lines[i].trim()); i++; }
      const cells = r => r.replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const body = rows.filter(r => !/^\|[\s\-:|]+\|$/.test(r));
      const [head, ...rest] = body;
      out.push(`<div class="sum-table"><table><thead><tr>${cells(head).map(c => `<th>${inline(c, ctx)}</th>`).join("")}</tr></thead><tbody>${rest.map(r => `<tr>${cells(r).map(c => `<td>${inline(c, ctx)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if ((m = line.match(/^>\s?(.*)$/))) { closeLists(); out.push(`<div class="callout">${inline(m[1], ctx)}</div>`); i++; continue; }
    if ((m = line.match(/^(\s*)(?:[-•]|\d+\.)\s+(.*)$/))) {
      const depth = Math.floor(m[1].length / 2) + 1;
      while (inList < depth) { out.push(`<ul${inList ? ' class="sub"' : ""}>`); inList++; }
      closeLists(depth);
      out.push(`<li>${inline(m[2], ctx)}</li>`);
      i++; continue;
    }
    closeLists();
    // consecutive text lines form one paragraph
    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !/^(#|\||>|:::|\[\[|\s*(?:[-•]|\d+\.)\s)/.test(lines[i])) { para.push(lines[i].trim()); i++; }
    out.push(`<p>${inline(para.join(" "), ctx)}</p>`);
  }
  closeLists();
  return { html: out.join(""), toc };
}
