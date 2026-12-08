#!/usr/bin/env node
/*
  Склеивает короткие выражения с дробями в <span class="nw">, чтобы на телефоне они не рвались по строкам.

    node tools/nw-math.mjs clase/fracciones-suma.html [...]  # переписать файлы
    node tools/nw-math.mjs --dry clase/*.html                # только показать, сколько .nw станет

  Правила:
  - выражение: дробь/число/буква, знак (+ − · × = и « : », « - » с пробелами), снова дробь/число…;
    обрабатываются только выражения, где есть хотя бы одна дробь <span class="frac">;
  - короткое выражение (≈16 знаков) — целиком в один .nw;
  - длинная цепочка — звеньями по «=»: <span class="nw">a + b</span> <span class="nw">= c</span>;
    переносить можно только перед «=»;
  - знак препинания или кавычка вплотную к дроби («, (, ., ,, :, ;, », ?) — в тот же .nw;
  - старые .nw, внутри которых только математика, сначала снимаются и расставляются заново;
  - комментарии <!-- -->, <script>, <style>, <svg>, <pre> не трогаются.
*/
import fs from "node:fs";

const FRAC = String.raw`<span class="frac"><span class="n">(?:[^<]|<var>[^<]*</var>)*</span><span class="d">(?:[^<]|<var>[^<]*</var>)*</span></span>`;
const SP = String.raw`(?:[ \t\n   ]|&nbsp;|&thinsp;|&#8239;)`;
const UNIT = String.raw`(?:${SP}?(?:%|€|g\/cm³|kg\/m³|kg\/dm³|g\/ml|km\/h|kg|g|cm³|dm³|m³|cm²|m²|cm|dm|mm|km|m|l|ml|cl)(?![\p{L}\p{N}\/]))`;
const NUM = String.raw`(?<![\p{L}\p{N}.,])[−-]?\d+(?:[.,]\d+)*[²³]?${UNIT}?(?![\p{L}\p{N}])`;
const LETTER = String.raw`(?<![\p{L}\p{N}&#<\/])[a-zA-Z](?![\p{L}\p{N};])`;
const VAR = String.raw`\d*<var>[^<]*</var>`;
const CORE = String.raw`(?:${FRAC}|${VAR}|${NUM}|${LETTER}|\?|…)`;
const PRE = String.raw`[«(]*`;
const SUF = String.raw`\)*`;
const OPND = String.raw`${PRE}${CORE}${SUF}`;
const OP = String.raw`(?:${SP}*[+−·×=]${SP}*|${SP}+[:\-–]${SP}+)`;
const ENDP = String.raw`[.,;:!?»]*`;
const LEAD = String.raw`(?:(?<![«"\p{L}\p{N}])=${SP}+)?`;
const RUN = new RegExp(String.raw`${LEAD}${OPND}(?:${OP}${OPND})*${ENDP}`, "gu");
const LEAD_S = new RegExp(LEAD, "uy");
const OPND_S = new RegExp(String.raw`(${PRE})(${CORE})(${SUF})`, "uy");
const OP_S = new RegExp(OP, "uy");
const ENDP_S = new RegExp(ENDP, "uy");
const FRAC_RE = new RegExp(FRAC, "u");
const LIMIT = 16;

const textLen = (html) => html.replace(/<[^>]+>/g, "").replace(/&nbsp;|&thinsp;|&#8239;/g, " ").trim().length;
function width(core) {
  const m = core.match(/<span class="n">((?:[^<]|<var>[^<]*<\/var>)*)<\/span><span class="d">((?:[^<]|<var>[^<]*<\/var>)*)<\/span>/);
  if (m) return Math.max(textLen(m[1]), textLen(m[2])) + 1;
  return textLen(core);
}

function parseRun(s) {
  const items = []; /* {kind:"opnd", pre, core, suf} | {kind:"op", html, sign} */
  let pos = 0;
  LEAD_S.lastIndex = 0;
  const l = LEAD_S.exec(s);
  const lead = l ? l[0] : "";
  OPND_S.lastIndex = lead.length;
  let m = OPND_S.exec(s);
  if (!m) return null;
  items.push({ kind: "opnd", pre: m[1], core: m[2], suf: m[3] });
  pos = OPND_S.lastIndex;
  for (;;) {
    OP_S.lastIndex = pos;
    const o = OP_S.exec(s);
    if (!o) break;
    OPND_S.lastIndex = OP_S.lastIndex;
    const n = OPND_S.exec(s);
    if (!n) break;
    items.push({ kind: "op", html: o[0], sign: o[0].replace(/&[a-z#0-9]+;/g, "").trim() });
    items.push({ kind: "opnd", pre: n[1], core: n[2], suf: n[3] });
    pos = OPND_S.lastIndex;
  }
  ENDP_S.lastIndex = pos;
  const e = ENDP_S.exec(s);
  const endp = e ? e[0] : "";
  pos += endp.length;
  if (pos !== s.length) return null;
  return { items, endp, lead };
}

const opnd = (it) => it.pre + it.core + it.suf;

function rewriteRun(s) {
  const r = parseRun(s);
  if (!r) return s;
  const { items, endp, lead } = r;
  const opnds = items.filter((i) => i.kind === "opnd");
  const ops = items.filter((i) => i.kind === "op");
  if (!opnds.some((i) => FRAC_RE.test(i.core))) return s;
  const glued = opnds.some((i) => FRAC_RE.test(i.core) && i.pre) || (endp && FRAC_RE.test(opnds[opnds.length - 1].core));
  if (!ops.length && !glued && !lead) return s;
  const total = opnds.reduce((a, i) => a + width(i.core) + i.pre.length + i.suf.length, 0) + ops.length * 2;
  const hasEq = ops.some((o) => o.sign === "=");
  if (total <= LIMIT || !hasEq) {
    return '<span class="nw">' + lead + items.map((i) => (i.kind === "op" ? i.html : opnd(i))).join("") + endp + "</span>";
  }
  /* звенья по «=»; соседние короткие звенья склеиваем, пока помещаются в LIMIT */
  const links = [[]];
  items.forEach((i) => {
    if (i.kind === "op" && i.sign === "=") links.push([]);
    links[links.length - 1].push(i);
  });
  const w = (link) => link.reduce((a, i) => a + (i.kind === "op" ? 2 : width(i.core) + i.pre.length + i.suf.length), 0);
  const groups = [];
  links.forEach((link) => {
    const g = groups[groups.length - 1];
    if (g && g.w + w(link) <= LIMIT) { g.items.push(...link); g.w += w(link); }
    else groups.push({ items: link.slice(), w: w(link) });
  });
  return groups.map((g, k) => {
    let h = g.items.map((i, j) => {
      if (i.kind === "op") return j === 0 ? "=" + i.html.slice(i.html.indexOf("=") + 1) : i.html;
      return opnd(i);
    }).join("");
    if (k === 0) h = lead + h;
    if (k === groups.length - 1) h += endp;
    return '<span class="nw">' + h + "</span>";
  }).join(" ");
}

/* Снять .nw, внутри которых только математика (дроби, числа, знаки, пробелы, кавычки). */
function stripPureNw(html) {
  const OPEN = '<span class="nw">';
  for (let guard = 0; guard < 10000; guard++) {
    let changed = false;
    let from = 0;
    for (;;) {
      const a = html.indexOf(OPEN, from);
      if (a < 0) break;
      /* найти парный </span> */
      let depth = 0;
      let i = a;
      let end = -1;
      const tagRe = /<span\b[^>]*>|<\/span>/g;
      tagRe.lastIndex = a;
      for (let t = tagRe.exec(html); t; t = tagRe.exec(html)) {
        if (t[0] === "</span>") { depth--; if (depth === 0) { end = t.index; break; } }
        else depth++;
      }
      if (end < 0) break;
      const inner = html.slice(a + OPEN.length, end);
      const rest = inner.replace(new RegExp(FRAC, "gu"), "").replace(/<var>[^<]*<\/var>/g, "").replace(/&nbsp;|&thinsp;|&#8239;/g, " ");
      if (FRAC_RE.test(inner) && /^[\s   \d+−·×=:\-–.,;!?«»()?…%€]*$/u.test(rest)) {
        html = html.slice(0, a) + inner + html.slice(end + "</span>".length);
        changed = true;
        break;
      }
      from = a + OPEN.length;
      void i;
    }
    if (!changed) return html;
  }
  return html;
}

/* Обрабатывать только текст вне комментариев, script, style, svg, pre. */
function transform(html) {
  const SKIP = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<svg\b[\s\S]*?<\/svg>|<pre\b[\s\S]*?<\/pre>|<title\b[\s\S]*?<\/title>/g;
  const parts = [];
  let last = 0;
  for (const m of html.matchAll(SKIP)) {
    parts.push({ text: html.slice(last, m.index), skip: false });
    parts.push({ text: m[0], skip: true });
    last = m.index + m[0].length;
  }
  parts.push({ text: html.slice(last), skip: false });
  return parts.map((p) => {
    if (p.skip) return p.text;
    let t = stripPureNw(p.text);
    t = t.replace(RUN, (s) => rewriteRun(s));
    return t;
  }).join("");
}

const args = process.argv.slice(2);
const dry = args.includes("--dry");
for (const f of args.filter((a) => !a.startsWith("--"))) {
  const src = fs.readFileSync(f, "utf8");
  const out = transform(src);
  const n = (out.match(/<span class="nw">/g) || []).length - (src.match(/<span class="nw">/g) || []).length;
  console.log(`${f}: .nw ${(src.match(/<span class="nw">/g) || []).length} → ${(out.match(/<span class="nw">/g) || []).length} (${n >= 0 ? "+" : ""}${n})`);
  if (!dry && out !== src) fs.writeFileSync(f, out);
}
