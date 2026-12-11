#!/usr/bin/env node
/*
  Склеивает короткие выражения с дробями в <span class="nw">, чтобы на телефоне они не рвались по строкам.

    node tools/nw-math.mjs clase/fracciones-suma.html [...]  # переписать файлы
    node tools/nw-math.mjs --dry clase/*.html                # только показать, сколько .nw станет
    node tools/nw-math.mjs --nbsp temas/*.html               # только неразрывные пробелы, без .nw (старые темы)

  Правила:
  - выражение: дробь/число/буква, знак (+ − · × = и « : », « - » с пробелами), снова дробь/число…;
    обрабатываются только выражения, где есть хотя бы одна дробь <span class="frac">;
  - короткое выражение (≈16 знаков) — целиком в один .nw;
  - длинная цепочка — звеньями по «=»: <span class="nw">a + b</span> <span class="nw">= c</span>;
    переносить можно только перед «=»;
  - знак препинания или кавычка вплотную к дроби («, (, ., ,, :, ;, », ?) — в тот же .nw;
  - минус вплотную перед дробью (−3/2) и буквы вплотную после неё (3/4<var>xy</var>², одночлен с дробным
    коэффициентом) — часть операнда: такая дробь попадает в .nw, даже если она одна. Склейка &#8288;
    (U+2060) между минусом, дробью и буквами тоже понимается — так писали до этого правила;
  - старые .nw, внутри которых только математика, сначала снимаются и расставляются заново;
    .nw, вложенный в другой .nw, снимается (остаётся внешний); внутри оставшихся .nw ничего не меняется —
    повторный прогон ничего не добавляет;
  - неразрывные пробелы (&nbsp;) во всём тексте, не только рядом с дробями: между операндами вокруг знака
    («3 · 3», «18 : 3», «10 − 4», «1² · 2», «<var>x</var> − 1», «<var>a</var>² · <var>a</var>», «4 · (−3) + 5»,
    «3<var>x</var> + (2<var>x</var> + 3)»; операнд-слово — не длиннее 3 латинских букв, «BALANZA 1 · BALANZA 2»
    не склеивается) и между числом и единицей («5 cm», «0,92 g», «25 %», «0,07 €»).
    У «=» пробелы остаются обычными: длинная цепочка переносится только перед «=». Те же правила —
    в quiz.js для текста тестов;
  - комментарии <!-- -->, <script>, <style>, <svg>, <pre> не трогаются.
*/
import fs from "node:fs";

const FRAC = String.raw`<span class="frac"><span class="n">(?:[^<]|<var>[^<]*</var>)*</span><span class="d">(?:[^<]|<var>[^<]*</var>)*</span></span>`;
const SP = String.raw`(?:[ \t\n   ]|&nbsp;|&thinsp;|&#8239;)`;
const UNIT = String.raw`(?:${SP}?(?:%|€|g\/cm³|kg\/m³|kg\/dm³|g\/ml|km\/h|kg|g|cm³|dm³|m³|cm²|m²|cm|dm|mm|km|m|l|ml|cl)(?![\p{L}\p{N}\/]))`;
const NUM = String.raw`(?<![\p{L}\p{N}.,])[−-]?\d+(?:[.,]\d+)*[²³]?${UNIT}?(?![\p{L}\p{N}])`;
const LETTER = String.raw`(?<![\p{L}\p{N}&#<\/])[a-zA-Z](?![\p{L}\p{N};])`;
const WJ = String.raw`(?:&#8288;|\u2060)?`;
const VARS = String.raw`(?:<var>[^<]*</var>[²³⁴]*)+`;
const VAR = String.raw`\d*${VARS}`;
/* дробь: минус вплотную слева (−3/2) и буквы вплотную справа (3/4<var>xy</var>²) — часть операнда */
const FRAC_OPND = String.raw`(?:(?<![\p{L}\p{N}])−${WJ})?${FRAC}(?:${WJ}${VARS})?`;
const CORE = String.raw`(?:${FRAC_OPND}|${VAR}|${NUM}|${LETTER}|\?|…)`;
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
  if (m) return Math.max(textLen(m[1]), textLen(m[2])) + 1 + textLen(core.replace(FRAC_RE, "").replace(/&#8288;|\u2060/g, ""));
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
  /* дробь с минусом или буквами вплотную — уже выражение: в .nw, даже если она одна */
  const signed = opnds.some((i) => FRAC_RE.test(i.core) && i.core.replace(FRAC_RE, "") !== "");
  const glued = signed || opnds.some((i) => FRAC_RE.test(i.core) && i.pre) || (endp && FRAC_RE.test(opnds[opnds.length - 1].core));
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

/* .nw внутри другого .nw — лишняя обёртка (так бывало после повторного прогона): снимаем, внешний остаётся. */
function unwrapNestedNw(html) {
  const out = [];
  const stack = [];
  let last = 0;
  const tagRe = /<span\b[^>]*>|<\/span>/g;
  for (let t = tagRe.exec(html); t; t = tagRe.exec(html)) {
    if (t[0] === "</span>") {
      const top = stack.pop();
      if (top && top.drop) { out.push(html.slice(last, t.index)); last = t.index + t[0].length; }
      continue;
    }
    const isNw = t[0] === '<span class="nw">';
    const drop = isNw && stack.some((x) => x.nw);
    if (drop) { out.push(html.slice(last, t.index)); last = t.index + t[0].length; }
    stack.push({ nw: isNw || /\bclass="(?:[^"]*\s)?nw(?:\s[^"]*)?"/.test(t[0]), drop });
  }
  out.push(html.slice(last));
  return out.join("");
}

/* Где в html элементы с классом nw: [[начало, конец), …] (вложенные — внутри внешнего). */
function nwRanges(html) {
  const OPEN = /<(span|b|i|em|strong)\b[^>]*\bclass="(?:[^"]*\s)?nw(?:\s[^"]*)?"[^>]*>/g;
  const out = [];
  for (let m = OPEN.exec(html); m; m = OPEN.exec(html)) {
    const tag = m[1];
    const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, "g");
    re.lastIndex = m.index;
    let depth = 0;
    let end = -1;
    for (let t = re.exec(html); t; t = re.exec(html)) {
      if (t[0] === `</${tag}>`) { depth--; if (depth === 0) { end = t.index + t[0].length; break; } }
      else depth++;
    }
    if (end < 0) break;
    out.push([m.index, end]);
    OPEN.lastIndex = end;
  }
  return out;
}

/* Применить fn только к кускам вне элементов с классом nw (их содержимое — как есть). */
function outsideNw(html, fn) {
  let res = "";
  let last = 0;
  nwRanges(html).forEach(([a, z]) => {
    res += fn(html.slice(last, a)) + html.slice(a, z);
    last = z;
  });
  return res + fn(html.slice(last));
}

/* Неразрывные пробелы в тексте (не внутри тегов): операнд — знак — операнд, число — единица. */
const GLUE_UNIT = /(\d) (?=(?:cm|dm|mm|km|kg|ml|m|g|l)[²³]?(?![A-Za-zÀ-ɏЀ-ӿ])|%|€)/g;
/* Знак между операндами — те же правила, что в quiz.js: слева цифра, степень ²³⁴…, «)», π или короткое
   латинское слово (до 3 букв: x, ab, cm), справа цифра, «(», «−», π или такое же слово. Операнды ищем
   в видимом тексте, сквозь строчные теги: «<var>x</var> − 1», «<var>a</var>² · <var>a</var>»,
   «4 · (−3) + 5», «3<var>x</var> + (2<var>x</var> + 3)». Блочные теги (p, li, td, br…) разделяют текст. */
const GLUE_SIGNS = "·:×+−";
const GLUE_SUP = "¹²³⁰⁴⁵⁶⁷⁸⁹";
const LAT = /[A-Za-z]/;
const ANY_LETTER = /[A-Za-zÀ-ÖØ-öø-ɏЀ-ӿ]/;
const INLINE_TAG = /^<\/?(?:var|sup|sub|b|i|em|strong|span|a|code|small|abbr|mark|u|s|q)\b/i;
function shortWord(v, j, dir) {
  let k = j;
  while (k >= 0 && k < v.length && LAT.test(v[k])) k += dir;
  return Math.abs(k - j) <= 3 && !ANY_LETTER.test(v[k] || "");
}
function opndLeft(v, j) {
  const c = v[j] || "";
  if (!c) return false;
  if (/[0-9)π]/.test(c) || GLUE_SUP.includes(c)) return true;
  return LAT.test(c) && shortWord(v, j, -1);
}
function opndRight(v, j) {
  const c = v[j] || "";
  if (!c) return false;
  if (/[0-9(−π]/.test(c)) return true;
  return LAT.test(c) && shortWord(v, j, 1);
}
function glueOps(html) {
  if (!/[·:×+−]/.test(html)) return html;
  /* видимый текст: v[k] — символ, at[k] — где он в html (кусок html и его начало) */
  const v = [];
  const at = [];
  const re = /<[^>]*>|&[a-zA-Z#0-9]+;|[\s\S]/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const t = m[0];
    if (t.length > 1 && t[0] === "<") {
      if (!INLINE_TAG.test(t)) { v.push("\u0001"); at.push(null); }
      continue;
    }
    if (t === "&#8288;" || t === "\u2060") continue; /* склейка нулевой ширины — прозрачна */
    let ch = t;
    if (t.length > 1) ch = t === "&nbsp;" ? "\u00a0" : t === "&minus;" ? "−" : "\u0002";
    v.push(ch);
    at.push({ i: m.index, s: t });
  }
  let fix = [];
  for (let k = 2; k < v.length - 2; k++) {
    if (!GLUE_SIGNS.includes(v[k])) continue;
    if (!/[ \u00a0]/.test(v[k - 1]) || !/[ \u00a0]/.test(v[k + 1])) continue;
    if (!opndLeft(v, k - 2) || !opndRight(v, k + 2)) continue;
    fix.push({ op: at[k].i, sp: [k - 1, k + 1].filter((j) => at[j].s === " ").map((j) => at[j].i) });
  }
  if (!fix.length) return html;
  /* внутри готовых .nw ничего не меняем: там и так не переносится. Знак внутри .nw — тоже: там звенья
     расставлены нарочно («<span class="nw">a + b</span> <span class="nw">+ c</span>» — перенос перед «+») */
  const inNw = nwRanges(html);
  const free = (i) => !inNw.some((r) => i >= r[0] && i < r[1]);
  fix = fix.filter((f) => free(f.op)).flatMap((f) => f.sp.filter(free));
  fix.sort((a, b) => a - b);
  let out = "";
  let last = 0;
  fix.forEach((i) => { out += html.slice(last, i) + "&nbsp;"; last = i + 1; });
  return out + html.slice(last);
}
function glue(html) {
  return glueOps(html).split(/(<[^>]*>)/).map((p, i) => (i % 2 ? p : p.replace(GLUE_UNIT, "$1&nbsp;"))).join("");
}

/* Обрабатывать только текст вне комментариев, script, style, svg, pre. nbspOnly — без .nw, только &nbsp;. */
function transform(html, nbspOnly) {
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
    if (nbspOnly) return glue(p.text);
    let t = stripPureNw(unwrapNestedNw(p.text));
    t = outsideNw(t, (x) => x.replace(RUN, (s) => rewriteRun(s)));
    return glue(t);
  }).join("");
}

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const nbspOnly = args.includes("--nbsp");
for (const f of args.filter((a) => !a.startsWith("--"))) {
  const src = fs.readFileSync(f, "utf8");
  const out = transform(src, nbspOnly);
  const n = (out.match(/<span class="nw">/g) || []).length - (src.match(/<span class="nw">/g) || []).length;
  const dn = (out.match(/&nbsp;/g) || []).length - (src.match(/&nbsp;/g) || []).length;
  console.log(`${f}: .nw ${(src.match(/<span class="nw">/g) || []).length} → ${(out.match(/<span class="nw">/g) || []).length} (${n >= 0 ? "+" : ""}${n}), &nbsp; ${dn >= 0 ? "+" : ""}${dn}`);
  if (!dry && out !== src) fs.writeFileSync(f, out);
}
