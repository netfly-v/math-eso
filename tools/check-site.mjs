#!/usr/bin/env node
/*
  Проверка сайта на телефонах и планшетах (Playwright).

    node tools/check-site.mjs                      # главная, словарь, Пифагор, раздел «Из тетради» и все clase/*.html
    node tools/check-site.mjs --pages clase/fracciones-suma.html
    node tools/check-site.mjs --all                # все HTML-страницы сайта
    node tools/check-site.mjs --base https://netfly-v.github.io/math-eso/   # живой сайт

  Один раз на машине: (cd tools && npm install && npx playwright install chromium) — npm install браузер не скачивает.

  Другие ключи: --devices phone-360,tablet-768  --themes light|dark  --no-shots  --jobs 4
                --chrome (системный Google Chrome)  --no-oembed (не спрашивать YouTube о видео)  --dpr 1

  Кроме пяти устройств в двух темах:
  - phone-390 в светлой теме идёт с плавной прокруткой и анимациями (reducedMotion: no-preference), как на
    большинстве телефонов; остальные — с reduce;
  - phone-360-sans (светлая тема) — только раскладка, шрифт подменён на Arial/Helvetica (как Roboto на Android):
    проверяет, что подписи и строки не налезают с другим шрифтом;
  - phone-landscape 844×390 — только раскладка страниц clase/ (телефон боком: липкие панели не съели экран);
  - tablet-820-temas (светлая тема) — только раскладка всех temas/*.html, которых нет в основном прогоне
    (защита старых тем от регрессий CSS; только в прогоне по умолчанию, без --all и --pages).
  После нажатий (все шаги открыты, тесты пройдены, в первом вопросе каждого теста — а на phone-360 во всех
  вопросах — открыты «Подсказка» и «Показать решение», «Для родителей» раскрыт) раскладка проверяется ещё раз,
  скриншот в раскрытом виде — <страница>--open.png.

  Результат: сводка в stdout, tools/report.json, скриншоты tools/shots/<устройство>-<тема>/<страница>.png.
  Код выхода 1, если есть ошибки.

  Тесты .check проверяются как МЕХАНИКА: ответ из поля answer принимается, неверный даёт «Пока не то».
  Правильность самих ответов (математику) скрипт не доказывает — только эвристика «эвристика ответа»
  в предупреждениях (в solution нет верного варианта или числа). Математику проверяет содержательное ревью.
*/
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, "..");
const require = createRequire(import.meta.url);

/* ---------- Аргументы ---------- */

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const eq = a.indexOf("=");
    const key = (eq > 0 ? a.slice(2, eq) : a.slice(2));
    if (eq > 0) out[key] = a.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out[key] = argv[++i];
    else out[key] = true;
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
if (args.help || args.h) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^#!.*\n\/\*/, ""));
  process.exit(0);
}

const DEVICES = [
  { id: "phone-360", width: 360, height: 800, kind: "phone" },
  { id: "phone-390", width: 390, height: 844, kind: "phone", motion: true },
  { id: "tablet-768", width: 768, height: 1024, kind: "tablet" },
  { id: "tablet-820", width: 820, height: 1180, kind: "tablet" },
  { id: "tablet-1180", width: 1180, height: 820, kind: "tablet" }
];
/* Дополнительные прогоны «только раскладка» (без нажатий), в первой теме из --themes. */
const EXTRA = [
  { id: "phone-360-sans", width: 360, height: 800, kind: "phone", layoutOnly: true, font: "Arial, Helvetica, sans-serif" },
  { id: "phone-landscape", width: 844, height: 390, kind: "phone", layoutOnly: true, claseOnly: true },
  /* старые темы на одном планшете: только в прогоне по умолчанию (в --all они и так идут на всех устройствах) */
  { id: "tablet-820-temas", width: 820, height: 1180, kind: "tablet", layoutOnly: true, temasOnly: true }
];
const wanted = args.devices ? String(args.devices).split(",").map((s) => s.trim()) : null;
const devices = wanted ? DEVICES.filter((d) => wanted.includes(d.id)) : DEVICES;
const extraDevices = wanted ? EXTRA.filter((d) => wanted.includes(d.id)) : EXTRA;
const themes = args.themes ? String(args.themes).split(",").map((s) => s.trim()) : ["light", "dark"];
const JOBS = Math.max(1, parseInt(args.jobs || "4", 10));
const DPR = Math.max(1, parseFloat(args.dpr || "1"));
const SHOTS = !args["no-shots"];
const SHOTS_DIR = path.join(TOOLS, "shots");
const REPORT = path.join(TOOLS, "report.json");
if (!devices.length && !extraDevices.length) { console.error("Нет таких устройств. Есть: " + DEVICES.concat(EXTRA).map((d) => d.id).join(", ")); process.exit(2); }

/* ---------- Реестр «Из тетради» и список страниц ---------- */

const globalIssues = { errors: [], warnings: [] };

function loadScriptGlobal(file, name) {
  const sandbox = { window: {} };
  try {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), "utf8"), sandbox, { filename: file });
  } catch (e) {
    globalIssues.errors.push(`${file}: не выполняется (${e.message})`);
    return null;
  }
  return sandbox.window[name] || null;
}
const ESO = loadScriptGlobal("assets/js/topics.js", "ESO") || { topics: [] };
const NOTEBOOK = loadScriptGlobal("assets/js/notebook.js", "ESO_NOTEBOOK") || { temas: [], pages: [] };
const topicSlugs = new Set((ESO.topics || []).map((t) => t.slug));

function checkRegistry() {
  const E = globalIssues.errors;
  const W = globalIssues.warnings;
  const temas = Array.isArray(NOTEBOOK.temas) ? NOTEBOOK.temas : (E.push("notebook.js: temas должен быть массивом"), []);
  const pages = Array.isArray(NOTEBOOK.pages) ? NOTEBOOK.pages : (E.push("notebook.js: pages должен быть массивом"), []);
  const temaIds = new Set();
  temas.forEach((t, i) => {
    if (!t || !t.id) { E.push(`notebook.js: temas[${i}] без id`); return; }
    if (temaIds.has(t.id)) E.push(`notebook.js: тема ${t.id} повторяется`);
    temaIds.add(t.id);
    if (!(t.n === null || Number.isInteger(t.n))) E.push(`notebook.js: тема ${t.id}: n — целое число или null`);
    ["title", "es", "val"].forEach((k) => { if (!t[k]) W.push(`notebook.js: тема ${t.id}: нет поля ${k}`); });
  });
  const seen = new Set();
  const kickers = new Map();
  pages.forEach((p, i) => {
    if (!p || !p.slug) { E.push(`notebook.js: pages[${i}] без slug`); return; }
    const where = `notebook.js: страница ${p.slug}`;
    if (!/^[a-z0-9-]+$/.test(p.slug)) E.push(`${where}: slug только из латиницы, цифр и дефисов`);
    if (seen.has(p.slug)) E.push(`${where}: slug повторяется`);
    seen.add(p.slug);
    if (!temaIds.has(p.tema)) E.push(`${where}: tema "${p.tema}" нет в temas`);
    if (typeof p.order !== "number") E.push(`${where}: order должен быть числом`);
    /* dates: [] — осознанно: даты в тетради не видно. Предупреждаем, только если поля нет совсем. */
    if (!Array.isArray(p.dates)) W.push(`${where}: нет dates (если даты в тетради не видно, пишем dates: [])`);
    else p.dates.forEach((d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d))) E.push(`${where}: дата "${d}" не в формате ГГГГ-ММ-ДД`); });
    ["title", "es", "val", "blurb"].forEach((k) => { if (!p[k]) W.push(`${where}: нет поля ${k}`); });
    if (p.minutes != null && typeof p.minutes !== "number") E.push(`${where}: minutes должен быть числом`);
    (p.related || []).forEach((r) => { if (!topicSlugs.has(r)) E.push(`${where}: related "${r}" — нет такой темы в temas/`); });
    if (!fs.existsSync(path.join(ROOT, "clase", p.slug + ".html"))) E.push(`${where}: нет файла clase/${p.slug}.html`);
    else {
      const k = checkRegistryPage(p, temas.find((t) => t && t.id === p.tema), where, E, W);
      if (k) kickers.set(p.slug, k);
    }
  });
  /* kicker у всех страниц одной школьной темы одинаковый */
  const byTema = new Map();
  pages.forEach((p) => {
    const k = p && kickers.get(p.slug);
    if (!k) return;
    if (!byTema.has(p.tema)) byTema.set(p.tema, new Map());
    const m = byTema.get(p.tema);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p.slug);
  });
  byTema.forEach((m, tema) => {
    if (m.size < 2) return;
    E.push(`notebook.js: у страниц темы ${tema} разные kicker: ` + [...m].map(([k, slugs]) => `«${k}» (${slugs.join(", ")})`).join("; "));
  });
  return pages;
}

/* Реестр и шапка страницы говорят одно и то же: минуты (minutes ↔ «20 мин»), даты (dates ↔ «30 октября»;
   dates: [] ↔ чип «в тетради без даты»), «≈» ↔ approx: true; kicker «Из тетради · …», с «Tema n ·», если у темы есть n.
   Возвращает текст kicker (его сверяем между страницами одной темы). */
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
function checkRegistryPage(p, tema, where, E, W) {
  const html = fs.readFileSync(path.join(ROOT, "clase", p.slug + ".html"), "utf8");
  const plain = (h) => h.replace(/<[^>]+>/g, " ").replace(/&nbsp;|\u00a0/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const headM = html.match(/<header class="clase-head">([\s\S]*?)<\/header>/);
  if (!headM) return ""; /* шапку проверяет контракт страницы */
  const head = headM[1];
  const metaM = head.match(/<p class="clase-meta">([\s\S]*?)<\/p>/);
  const kickerM = head.match(/<p class="kicker">([\s\S]*?)<\/p>/);
  let kicker = "";
  if (kickerM) {
    kicker = plain(kickerM[1]);
    const k = kicker;
    if (!/^Из тетради · /.test(k)) W.push(`${where}: kicker «${k}» — должен начинаться с «Из тетради · »`);
    if (tema && Number.isInteger(tema.n) && !k.includes(`Tema ${tema.n} · `)) E.push(`${where}: kicker «${k}» — у темы ${tema.id} есть номер, нужно «Из тетради · Tema ${tema.n} · …»`);
  }
  if (!metaM) return kicker;
  const meta = plain(metaM[1]);
  const mm = meta.match(/(\d+)\s*мин/);
  if (typeof p.minutes === "number") {
    if (!mm) E.push(`${where}: minutes: ${p.minutes}, а в .clase-meta нет «${p.minutes} мин» (видно: «${meta}»)`);
    else if (Number(mm[1]) !== p.minutes) E.push(`${where}: minutes: ${p.minutes}, а в .clase-meta «${mm[0]}»`);
  }
  const dates = Array.isArray(p.dates) ? p.dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
  if (!dates.length) {
    if (!/в тетради без даты/.test(meta)) E.push(`${where}: dates: [], а в .clase-meta нет чипа «в тетради без даты» (видно: «${meta}»)`);
    return kicker;
  }
  dates.forEach((d) => {
    const day = String(Number(d.slice(8, 10)));
    const month = MONTHS_GEN[Number(d.slice(5, 7)) - 1];
    if (!new RegExp(`(^|\\D)${day}(\\D|$)`).test(meta) || !meta.includes(month)) E.push(`${where}: дата ${d} из реестра не видна в .clase-meta (нужно «${day} ${month}», видно: «${meta}»)`);
  });
  const approx = meta.includes("≈");
  if (!!p.approx !== approx) W.push(`${where}: approx: ${!!p.approx}, а в .clase-meta ${approx ? "есть" : "нет"} «≈» (видно: «${meta}»)`);
  return kicker;
}
const registryPages = checkRegistry();

function listHtml(dir) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs).filter((f) => f.endsWith(".html")).sort().map((f) => (dir ? dir + "/" : "") + f);
}
function defaultPages() {
  const fromDisk = listHtml("clase").filter((p) => p !== "clase/index.html");
  const fromRegistry = registryPages.filter((p) => p && p.slug).map((p) => `clase/${p.slug}.html`);
  fromDisk.forEach((p) => {
    const slug = path.basename(p, ".html");
    if (!slug.startsWith("_") && !registryPages.some((r) => r && r.slug === slug)) {
      globalIssues.warnings.push(`clase/${slug}.html: нет записи в assets/js/notebook.js (появится на этапе сборки?)`);
    }
  });
  const clase = [...new Set([...fromRegistry, ...fromDisk])].filter((p) => fs.existsSync(path.join(ROOT, p)));
  /* temas/fracciones.html — тема основного курса, к которой относится больше всего страниц раздела (регрессия старых тем) */
  return ["index.html", "glosario.html", "temas/pitagoras.html", "temas/fracciones.html", "clase/index.html", ...clase];
}
let pages;
if (args.pages) pages = String(args.pages).split(",").map((s) => s.trim().replace(/^\//, "")).filter(Boolean);
else if (args.all) pages = [...listHtml(""), ...listHtml("temas"), ...listHtml("clase")];
else pages = defaultPages();
pages = [...new Set(pages)];

/* Фото тетради не должны попадать в страницы. */
for (const p of pages) {
  const abs = path.join(ROOT, p);
  if (!fs.existsSync(abs)) continue;
  const html = fs.readFileSync(abs, "utf8");
  if (/fotos\//i.test(html)) globalIssues.errors.push(`${p}: есть ссылка на папку fotos/ — фото тетради не публикуются`);
}

/* ---------- Статический сервер ---------- */

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".woff2": "font/woff2"
};
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let rel;
      try { rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
      catch (e) { res.writeHead(400); res.end(); return; }
      let file = path.normalize(path.join(ROOT, rel));
      const inside = file === ROOT || file.startsWith(ROOT + path.sep);
      const relPath = path.relative(ROOT, file).split(path.sep).join("/");
      /* как на GitHub Pages: fotos/ и служебного там нет */
      if (!inside || /^(fotos|\.git|tools\/node_modules)(\/|$)/.test(relPath)) { res.writeHead(404); res.end("not found"); return; }
      try {
        if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
        const body = fs.readFileSync(file);
        res.writeHead(200, { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
        res.end(body);
      } catch (e) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("not found");
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/* ---------- Утилиты ---------- */

const short = (s, n = 60) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
/* Короткое объяснение ошибки Playwright: первая строка + кто перекрыл элемент. */
const pwErr = (e) => {
  const lines = String((e && e.message) || e).split("\n").map((l) => l.trim()).filter(Boolean);
  const cause = lines.slice().reverse().find((l) => /intercepts pointer events|not visible|not enabled|detached|outside of the viewport/.test(l));
  return short(lines[0] + (cause ? " — " + cause.replace(/^- /, "") : ""), 220);
};
const pageName = (p) => p.replace(/\.html$/, "").replace(/\//g, "__");
const linkCache = new Map();
async function fetchCached(url) {
  if (!linkCache.has(url)) {
    linkCache.set(url, (async () => {
      try {
        const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(10000) });
        return { ok: r.ok, status: r.status, text: r.ok && /html/.test(r.headers.get("content-type") || "") ? await r.text() : "" };
      } catch (e) {
        return { ok: false, status: 0, text: "", error: e.message };
      }
    })());
  }
  return linkCache.get(url);
}
async function waitText(locator, re, timeout = 2000) {
  const end = Date.now() + timeout;
  let last = "";
  while (Date.now() < end) {
    try { last = (await locator.first().textContent({ timeout: 300 })) || ""; } catch (e) { last = ""; }
    if (re.test(last)) return { ok: true, text: last };
    await new Promise((r) => setTimeout(r, 80));
  }
  return { ok: false, text: last };
}

/* ---------- Проверки внутри страницы (выполняются в браузере) ---------- */

function layoutProbe(opts) {
  const deviceWidth = opts && opts.w;
  /* подписи в SVG мельче 16px и разорванные выражения с дробями — ошибка на страницах clase/ (правила шаблона),
     на старых страницах — предупреждение */
  const strictSvg = !!(opts && opts.strictSvg);
  const dark = !!(opts && opts.dark);
  /* root — проверить только этот кусок (например, открытое меню): мелкий текст и цели для пальца */
  const scope = (opts && opts.root && document.querySelector(opts.root)) || null;
  const out = { errors: [], warnings: [] };
  const desc = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    if (typeof el.className === "string" && el.className.trim()) s += "." + el.className.trim().split(/\s+/).slice(0, 2).join(".");
    const t = (el.textContent || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
    return t ? s + " «" + (t.length > 40 ? t.slice(0, 39) + "…" : t) + "»" : s;
  };
  const visible = (el) => {
    if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  /* На телефоне лишняя ширина раздувает «окно» страницы (innerWidth), поэтому сравниваем с шириной устройства. */
  const vw = deviceWidth || window.innerWidth;
  const sw = Math.max(document.documentElement.scrollWidth, window.innerWidth);
  if (!scope && sw > vw + 1) {
    const culprits = [];
    document.querySelectorAll("body *").forEach((el) => {
      if (culprits.length >= 4 || !visible(el)) return;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1) {
        let p = el.parentElement;
        let clipped = false;
        while (p && p !== document.body) {
          const ox = getComputedStyle(p).overflowX;
          if (ox !== "visible") { clipped = true; break; }
          p = p.parentElement;
        }
        if (!clipped) culprits.push(desc(el) + " → " + Math.round(r.right) + "px");
      }
    });
    out.errors.push("горизонтальная прокрутка: ширина " + sw + " > " + vw + (culprits.length ? " (вылезает: " + culprits.join("; ") + ")" : ""));
  }
  /* Мелкий текст: каждый видимый элемент со своим непустым текстом, включая подписи в SVG
     (их размер пересчитываем в пиксели экрана по масштабу рисунка).
     Метки из белого списка могут быть мельче 16px, но не мельче своей нижней границы;
     они не ошибка, но и не пропускаются молча: попадают в out.labels и печатаются отдельно. */
  const LABELS = [
    [".kicker", 12, "надзаголовок"],
    [".tag", 13, "метка шага / записи"],
    [".lbl", 13, "метка ловушки"],
    [".q-k", 13, "«Вопрос N из M»"],
    [".badge", 12, "значок"],
    [".block-label", 12, "заголовок группы в меню"],
    [".brand span", 13, "подзаголовок в верхней панели"],
    [".banner span", 13, "метка баннера"],
    [".path .n", 13, "номер в списке тем"],
    [".stars", 13, "звёзды"],
    [".frac", 15, "цифры дроби (0,86 от текста вокруг)"],
    ["sup, sub", 12, "степень / индекс"]
  ];
  out.labels = {};
  let small = 0;
  let smallSvg = 0;
  const seenText = new Set();
  const walker = document.createTreeWalker(scope || document.body, NodeFilter.SHOW_TEXT);
  /* контраст текста с фоном: цвет и фон из computed style, полупрозрачные слои смешиваются;
     градиент без сплошного цвета под ним, картинка или opacity у предка — «не знаем», пропускаем */
  const parseColor = (str) => {
    let m = String(str).match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
    if (m) return [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
    m = String(str).match(/^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.e]+))?\)$/);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : +m[4]];
    return null;
  };
  const mixC = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1);
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgCache = new Map();
  const bgOf = (el) => {
    if (bgCache.has(el)) return bgCache.get(el);
    const layers = [];
    let res = null;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (parseFloat(cs.opacity) < 1) { res = "skip"; break; }
      const c = parseColor(cs.backgroundColor);
      if (!c) { res = "skip"; break; }
      const img = cs.backgroundImage && cs.backgroundImage !== "none";
      if (img && c[3] < 1 && e !== document.body && e !== document.documentElement) { res = "skip"; break; }
      if (/url\(/.test(cs.backgroundImage || "")) { res = "skip"; break; }
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    if (res !== "skip") {
      let base = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i--) base = mixC(layers[i], base);
      res = base;
    }
    bgCache.set(el, res);
    return res;
  };
  let lowContrast = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue.trim()) continue;
    const el = t.parentElement;
    if (!el || seenText.has(el)) continue;
    seenText.add(el);
    if (el.closest("script, style, noscript, template, title, desc") || !visible(el)) continue;
    let px = parseFloat(getComputedStyle(el).fontSize);
    const inSvg = el instanceof SVGElement;
    if (inSvg && el.getScreenCTM) {
      const m = el.getScreenCTM();
      if (m) px *= Math.hypot(m.a, m.b);
    }
    px = Math.round(px * 10) / 10;
    if (!inSvg && !el.closest(".yt-frame")) {
      const cs = getComputedStyle(el);
      const fg = parseColor(cs.color);
      const bg = bgOf(el);
      if (fg && bg !== "skip" && bg) {
        const cr = ratio(fg[3] < 1 ? mixC(fg, bg) : fg, bg);
        const large = px >= 24 || (px >= 18.6 && parseInt(cs.fontWeight, 10) >= 700);
        const need = large ? 3 : 4.5;
        if (cr < need - 0.05) {
          lowContrast += 1;
          if (lowContrast <= 4) out.warnings.push("контраст " + cr.toFixed(2).replace(".", ",") + ":1 < " + String(need).replace(".", ",") + " (" + cs.color + " на " + "rgb(" + bg.slice(0, 3).map(Math.round).join(", ") + ")): " + desc(el));
        }
      }
    }
    if (px >= 15.5) continue;
    const lab = inSvg ? null : LABELS.find((l) => el.closest(l[0]));
    if (lab && px >= lab[1]) {
      const key = lab[0] + " — " + lab[2];
      out.labels[key] = Math.min(out.labels[key] || 99, px);
      continue;
    }
    if (inSvg) {
      smallSvg += 1;
      if (smallSvg <= 5) (strictSvg ? out.errors : out.warnings).push("подпись в SVG мельче 16px на экране (" + px + "px): " + desc(el) + " — увеличь font-size в рисунке");
      continue;
    }
    small += 1;
    if (small > 5) continue;
    if (lab) out.errors.push("метка мельче " + lab[1] + "px (" + px + "px): " + desc(el));
    else out.errors.push("текст мельче 16px (" + px + "px): " + desc(el));
  }
  if (small > 5) out.errors.push("…и ещё " + (small - 5) + " мест с текстом мельче 16px");
  if (lowContrast > 4) out.warnings.push("…и ещё " + (lowContrast - 4) + " мест с низким контрастом");
  if (smallSvg > 5) (strictSvg ? out.errors : out.warnings).push("…и ещё " + (smallSvg - 5) + " подписей в SVG мельче 16px");
  /* цели для пальца: ниже 44px — ошибка; уже 44px или ближе 8px к соседней цели — предупреждение */
  let tiny = 0;
  let narrowT = 0;
  let closeT = 0;
  const tgs = [];
  const targets = "button, .navbtn, .opt, .sheet a.row, .toc a, .yt-play, .yt-open, .card, .nb-card, .related a, .nb-pager a, a.primary, a.ghost, .parents summary, .path a, .banner";
  (scope || document).querySelectorAll(targets).forEach((el) => {
    if (!visible(el)) return;
    const r = el.getBoundingClientRect();
    if (r.height < 43.5) {
      tiny += 1;
      if (tiny <= 6) out.errors.push("цель меньше 44px по высоте (" + Math.round(r.height) + "px): " + desc(el));
    }
    if (r.width < 43.5) {
      narrowT += 1;
      if (narrowT <= 4) out.warnings.push("цель уже 44px (" + Math.round(r.width) + "px): " + desc(el));
    }
    /* слой: липкая или фиксированная панель над текстом при прокрутке — с целями под ней не сравниваем */
    let layer = null;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const pos = getComputedStyle(e).position;
      if (pos === "fixed" || pos === "sticky") { layer = e; break; }
    }
    tgs.push({ el, r, layer });
  });
  if (tiny > 6) out.errors.push("…и ещё " + (tiny - 6) + " маленьких целей");
  if (narrowT > 4) out.warnings.push("…и ещё " + (narrowT - 4) + " целей уже 44px");
  /* Соседи: в одном ряду (перекрываются по высоте) или в одном столбце (перекрываются по ширине).
     Широкие строки списка одна под другой (меню, ≥ 200px каждая) — обычный список, их не считаем.
     Пары собираем по общему контейнеру: одна строка на ряд чипов или кнопок. */
  const closeGroups = new Map();
  const shortDesc = (el) => desc(el).split(" «")[0];
  /* в примере — без классов: .on / .done у кнопок-точек меняются от урока к уроку */
  const plainDesc = (el) => el.tagName.toLowerCase() + desc(el).slice(shortDesc(el).length);
  for (let i = 0; i < tgs.length; i++) {
    for (let j = i + 1; j < tgs.length; j++) {
      const a = tgs[i];
      const b = tgs[j];
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const gx = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right);
      const gy = Math.max(a.r.top, b.r.top) - Math.min(a.r.bottom, b.r.bottom);
      const gap = gy < -4 && gx < 7.5 ? gx : gx < -4 && gy < 7.5 ? gy : null;
      if (gap == null) continue;
      if (gx < -4 && Math.min(a.r.width, b.r.width) >= 200) continue;
      const up = new Set();
      for (let e = a.el.parentElement; e; e = e.parentElement) up.add(e);
      let lca = b.el.parentElement;
      while (lca && !up.has(lca)) lca = lca.parentElement;
      const key = lca ? shortDesc(lca) : "body";
      const g = closeGroups.get(key) || { n: 0, min: Infinity, first: plainDesc(a.el) + " и " + plainDesc(b.el) };
      g.n += 1;
      g.min = Math.min(g.min, gap);
      closeGroups.set(key, g);
    }
  }
  closeGroups.forEach((g, key) => {
    closeT += 1;
    if (closeT > 4) return;
    out.warnings.push((g.min < -0.5 ? "цели для пальца налезают друг на друга" : "цели для пальца ближе 8px друг к другу (зазор " + Math.max(0, Math.round(g.min)) + "px)") + " в " + key + ": " + (g.n > 1 ? g.n + " пар, например " : "") + g.first);
  });
  if (closeT > 4) out.warnings.push("…и ещё " + (closeT - 4) + " групп целей ближе 8px");
  if (scope) return out;
  document.querySelectorAll(".yt-icon").forEach((el) => {
    if (!visible(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width < 63.5 || r.height < 63.5) out.errors.push("кнопка ▶ видео меньше 64px: " + Math.round(r.width) + "×" + Math.round(r.height));
  });
  /* SVG и таблицы в пределах колонки */
  const main = document.querySelector("main") || document.body;
  const mr = main.getBoundingClientRect();
  const mcs = getComputedStyle(main);
  const left = mr.left + parseFloat(mcs.paddingLeft) - 1;
  const right = mr.right - parseFloat(mcs.paddingRight) + 1;
  main.querySelectorAll("svg, table, img, iframe, pre, .formula").forEach((el) => {
    if (!visible(el)) return;
    const r = el.getBoundingClientRect();
    if (r.right <= right && r.left >= left && r.right <= vw) return;
    let p = el.parentElement;
    let scroller = null;
    while (p && p !== main) {
      const ox = getComputedStyle(p).overflowX;
      if (ox === "auto" || ox === "scroll" || ox === "hidden") { scroller = p; break; }
      p = p.parentElement;
    }
    if (el.matches("pre, .formula") && /auto|scroll/.test(getComputedStyle(el).overflowX) && r.right <= right) return;
    if (scroller && scroller.getBoundingClientRect().right <= Math.min(right, vw) + 1) {
      out.warnings.push(el.tagName.toLowerCase() + " шире колонки (" + Math.round(r.width) + "px), листается вбок внутри " + desc(scroller).split(" «")[0]);
    } else {
      out.errors.push(el.tagName.toLowerCase() + " вылезает за колонку: " + Math.round(r.left) + "…" + Math.round(r.right) + "px при колонке " + Math.round(left) + "…" + Math.round(right) + "px: " + desc(el));
    }
  });
  /* Термин <b class="term"> (и любой <b> заметки, кроме заголовка) не должен вставать отдельной строкой. */
  let termBlocks = 0;
  main.querySelectorAll("b.term, .note > b:not(:first-child)").forEach((b) => {
    if (!visible(b) || getComputedStyle(b).display !== "block") return;
    termBlocks += 1;
    if (termBlocks <= 3) out.errors.push("<b> посреди текста встал отдельной строкой (display: block), предложение рвётся: " + desc(b));
  });

  /* Карточка (p или li со своим фоном или рамкой) уже родителя больше чем на 20px: рядом с соседними блоками
     выглядит обрезанной (так было с p.remind на планшете, когда абзацам ограничили ширину).
     Рамка — это обводка слева и справа; одна полоса сбоку (p.yt-why) — оформление абзаца, не карточка. */
  const colorOn = (s) => { const c = parseColor(s); return !!c && c[3] > 0.05; };
  let cutCards = 0;
  main.querySelectorAll("p, li").forEach((el) => {
    if (!visible(el) || el.closest("svg, table, .sheet, .toc")) return;
    const cs = getComputedStyle(el);
    if (!/^(block|list-item|flow-root)$/.test(cs.display) || cs.float !== "none" || /absolute|fixed/.test(cs.position)) return;
    const framed = ["Right", "Left"].every((s) => parseFloat(cs["border" + s + "Width"]) > 0 && cs["border" + s + "Style"] !== "none" && colorOn(cs["border" + s + "Color"]));
    if (!framed && !colorOn(cs.backgroundColor) && cs.backgroundImage === "none") return;
    const par = el.parentElement;
    const pcs = getComputedStyle(par);
    if (/flex/.test(pcs.display) && !/column/.test(pcs.flexDirection)) return;
    if (/grid/.test(pcs.display) && pcs.gridTemplateColumns.trim().split(/\s+/).length > 1) return;
    const inner = par.clientWidth - parseFloat(pcs.paddingLeft) - parseFloat(pcs.paddingRight);
    const w = el.getBoundingClientRect().width;
    if (inner - w <= 20) return;
    cutCards += 1;
    if (cutCards <= 3) out.warnings.push("карточка со своим фоном или рамкой уже колонки на " + Math.round(inner - w) + "px (" + Math.round(w) + " из " + Math.round(inner) + "px) — рядом с соседними блоками выглядит обрезанной: " + desc(el));
  });
  if (cutCards > 3) out.warnings.push("…и ещё " + (cutCards - 3) + " карточек уже колонки");

  /* Число строк текста в блоке: центры прямоугольников строк, сгруппированные по высоте (дробь — та же строка). */
  const rg0 = document.createRange();
  const lineCount = (nodes, lh) => {
    const ys = [];
    nodes.forEach((n) => {
      rg0.selectNodeContents(n);
      for (const b of rg0.getClientRects()) if (b.width > 0.5 && b.height > 0.5) ys.push((b.top + b.bottom) / 2);
    });
    ys.sort((x, y) => x - y);
    let lines = ys.length ? 1 : 0;
    for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > lh * 0.6) lines += 1;
    return lines;
  };
  const lhOf = (cs) => parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;

  /* Тесная таблица: столбец уже 110px, а в ячейке больше трёх строк. */
  let cramped = 0;
  main.querySelectorAll("td, th").forEach((cell) => {
    if (!visible(cell)) return;
    const w = cell.getBoundingClientRect().width;
    if (w >= 110 || !cell.textContent.trim()) return;
    const n = lineCount([cell], lhOf(getComputedStyle(cell)));
    if (n <= 3) return;
    cramped += 1;
    if (cramped <= 3) out.warnings.push("тесная таблица: столбец " + Math.round(w) + "px, в ячейке " + n + " строк(и) — " + desc(cell));
  });
  if (cramped > 3) out.warnings.push("…и ещё " + (cramped - 3) + " тесных ячеек в таблицах");

  /* «Воздух»: у текста в несколько строк межстрочный интервал не меньше 1,4 (заголовки и крупный текст не в счёт). */
  let tightLh = 0;
  main.querySelectorAll("p, li, td, th, dd, figcaption, blockquote, .note, .step, .q-text, .feedback, .yt-why, .clase-learn, .opt").forEach((el) => {
    if (!visible(el) || el.closest("svg, .formula, pre, .frac")) return;
    const cs = getComputedStyle(el);
    const fz = parseFloat(cs.fontSize);
    const lh = lhOf(cs);
    if (fz >= 20 || lh / fz >= 1.395) return;
    const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!own.length || lineCount(own, lh) < 2) return;
    tightLh += 1;
    if (tightLh <= 3) out.warnings.push("тесные строки: межстрочный интервал " + (lh / fz).toFixed(2).replace(".", ",") + " (нужно не меньше 1,4) у текста в несколько строк: " + desc(el));
  });
  if (tightLh > 3) out.warnings.push("…и ещё " + (tightLh - 3) + " блоков с тесными строками");

  /* Выражение с дробью разорвано по строкам: дробь в конце строки, а знак («+», «=», «:», «.») — на следующей,
     или знак действия в конце строки, а дробь — на следующей. Перенос перед «=» в начале своего .nw — нормально. */
  const AFTER = "+−–-·:=×<>≈,.;!?)»";
  const blockOf = (el) => el.closest("p, li, td, th, h1, h2, h3, h4, figcaption, .formula, .yt-why, .step, .note, .tetrad") || el.parentElement;
  function* chars(root, startEl, dir) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    if (dir > 0) { let last = startEl; while (last.lastChild) last = last.lastChild; tw.currentNode = last; }
    else tw.currentNode = startEl;
    for (let t = dir > 0 ? tw.nextNode() : tw.previousNode(); t; t = dir > 0 ? tw.nextNode() : tw.previousNode()) {
      const s = t.nodeValue;
      for (let k = 0; k < s.length; k++) { const i = dir > 0 ? k : s.length - 1 - k; yield { node: t, i, ch: s[i] }; }
    }
  }
  const fracTxt = (fr) => Array.from(fr.children).map((c) => c.textContent.trim()).join("/");
  let fracBreaks = 0;
  const fracReport = (fr, what) => {
    fracBreaks += 1;
    if (fracBreaks > 5) return;
    const t = blockOf(fr).textContent.replace(/\s+/g, " ").trim();
    (strictSvg ? out.errors : out.warnings).push("дробь и знак на разных строках (" + what + ") — оберни выражение в <span class=\"nw\">: «" + (t.length > 70 ? t.slice(0, 69) + "…" : t) + "»");
  };
  main.querySelectorAll(".frac").forEach((fr) => {
    if ((fr.parentElement && fr.parentElement.closest(".frac")) || !visible(fr)) return;
    const root = blockOf(fr);
    const r = fr.getBoundingClientRect();
    const sameLine = (c) => {
      const rg = document.createRange();
      rg.setStart(c.node, c.i);
      rg.setEnd(c.node, c.i + 1);
      const b = rg.getBoundingClientRect();
      const cy = (b.top + b.bottom) / 2;
      return cy > r.top - 1 && cy < r.bottom + 1;
    };
    for (const c of chars(root, fr, 1)) {
      if (c.node.parentElement.closest(".frac")) break;
      if (/\s/.test(c.ch)) continue;
      if (AFTER.includes(c.ch) && !sameLine(c)) {
        const nw = c.node.parentElement.closest(".nw");
        const intended = c.ch === "=" && nw && !nw.contains(fr) && nw.textContent.trim().startsWith("=");
        if (!intended) fracReport(fr, fracTxt(fr) + " ⏎ " + c.ch);
      }
      break;
    }
    let op = null;
    let spaces = 0;
    for (const c of chars(root, fr, -1)) {
      if (!op) {
        if (c.node.parentElement.closest(".frac")) break;
        if (/\s/.test(c.ch)) { spaces += 1; continue; }
        op = c;
        if ("+−·×(«".includes(c.ch)) { if (!sameLine(c)) fracReport(fr, c.ch + " ⏎ " + fracTxt(fr)); break; }
        if (!(":-–".includes(c.ch) && spaces > 0)) break;
        continue;
      }
      /* «: » — знак деления, только если перед ним пробел; «делим:» — это двоеточие в предложении */
      if (/\s/.test(c.ch) && !sameLine(op)) fracReport(fr, op.ch + " ⏎ " + fracTxt(fr));
      break;
    }
  });
  if (fracBreaks > 5) (strictSvg ? out.errors : out.warnings).push("…и ещё " + (fracBreaks - 5) + " разорванных выражений с дробями");

  /* Операнд — знак — операнд разорваны по строкам: «3 + ⏎ 5», «a − ⏎ 7», «4 · ⏎ (−3)», «x ⏎ − 1», «x⁴ + ⏎ 2».
     Операнд — цифра, степень ²³⁴…, скобка, π, дробь или короткое латинское слово (x, ab, cm — до 3 букв;
     «BALANZA 1 · BALANZA 2», «ancho · largo» — не выражение). Те же правила, что у неразрывных пробелов
     в tools/nw-math.mjs и quiz.js. Символы собираем через все текстовые узлы блока (<var> разбивает текст),
     дробь — один операнд. Разрыв у «=» разрешён: так переносим длинную цепочку; перенос перед знаком в начале
     своего .nw («<span class="nw">a + b</span> <span class="nw">+ c</span>») — тоже: звенья расставлены нарочно.
     Разрыв вплотную к дроби ищет проверка выше. В тестах страниц clase/ — ошибка, в остальном тексте — предупреждение.
     Лечится неразрывным пробелом: node tools/nw-math.mjs (в тестах его ставит quiz.js). */
  const MBLK = ".q-text, .opt, .feedback, p, li, td, th, h1, h2, h3, h4, figcaption, .formula, .yt-why, .step, .note, .tetrad, dd, label";
  const SIGNS = "·:×+−";
  const SUPS = "¹²³⁰⁴⁵⁶⁷⁸⁹";
  const LAT = /[A-Za-z]/;
  const ANY_LETTER = /[A-Za-zÀ-ÖØ-öø-ɏЀ-ӿ]/;
  const isSpace = (c) => !!c && !c.frac && /[\s   ]/.test(c.ch);
  const shortWord = (a, j, dir) => {
    let k = j;
    while (a[k] && !a[k].frac && LAT.test(a[k].ch)) k += dir;
    return Math.abs(k - j) <= 3 && !(a[k] && !a[k].frac && ANY_LETTER.test(a[k].ch));
  };
  const opndL = (a, j) => {
    const c = a[j];
    if (!c) return false;
    if (c.frac) return true;
    return /[0-9)π]/.test(c.ch) || SUPS.includes(c.ch) || (LAT.test(c.ch) && shortWord(a, j, -1));
  };
  const opndR = (a, j) => {
    const c = a[j];
    if (!c) return false;
    if (c.frac) return true;
    return /[0-9(−π]/.test(c.ch) || (LAT.test(c.ch) && shortWord(a, j, 1));
  };
  const rgO = document.createRange();
  const boxOf = (c) => {
    if (c.frac) return c.frac.getBoundingClientRect();
    rgO.setStart(c.node, c.i);
    rgO.setEnd(c.node, c.i + 1);
    const rs = rgO.getClientRects();
    return rs.length ? rs[0] : null;
  };
  const apart = (x, y) => {
    const a = boxOf(x);
    const b = boxOf(y);
    if (!a || !b) return false;
    return Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) > Math.max(a.height, b.height) * 0.6;
  };
  const blocksM = new Map();
  const twM = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let t = twM.nextNode(); t; t = twM.nextNode()) {
    const pe = t.parentElement;
    if (!pe || pe.closest("code, pre, svg, script, style, template")) continue;
    const blk = pe.closest(MBLK) || pe;
    let arr = blocksM.get(blk);
    if (!arr) { arr = []; blocksM.set(blk, arr); }
    let fr = pe.closest(".frac");
    while (fr && fr.parentElement && fr.parentElement.closest(".frac")) fr = fr.parentElement.closest(".frac");
    if (fr) { if (!arr.length || arr[arr.length - 1].frac !== fr) arr.push({ frac: fr }); continue; }
    for (let i = 0; i < t.nodeValue.length; i++) arr.push({ node: t, i, ch: t.nodeValue[i] });
  }
  let opBreaksErr = 0;
  const strTxt = (a, x, y) => a.slice(Math.max(0, x), Math.min(a.length, y)).map((c) => (c.frac ? fracTxt(c.frac) : c.ch)).join("").replace(/\s+/g, " ").trim();
  let numBreaks = 0;
  blocksM.forEach((a, blk) => {
    if (!a.some((c) => !c.frac && SIGNS.includes(c.ch)) || !visible(blk)) return;
    const inQuiz = !!blk.closest(".check");
    for (let k = 1; k < a.length - 1; k++) {
      const c = a[k];
      if (c.frac || !SIGNS.includes(c.ch) || !isSpace(a[k - 1]) || !isSpace(a[k + 1])) continue;
      let l = k - 1;
      while (isSpace(a[l])) l--;
      let r = k + 1;
      while (isSpace(a[r])) r++;
      if (!opndL(a, l) || !opndR(a, r)) continue;
      let what = "";
      if (!a[l].frac && apart(a[l], c)) {
        const nw = c.node.parentElement.closest(".nw");
        const intended = nw && !nw.contains(a[l].node) && nw.textContent.trim().startsWith(c.ch);
        if (!intended) what = strTxt(a, l, l + 1) + " ⏎ " + c.ch + " " + strTxt(a, r, r + 1);
      } else if (!a[r].frac && apart(c, a[r])) {
        what = strTxt(a, l, l + 1) + " " + c.ch + " ⏎ " + strTxt(a, r, r + 1);
      }
      if (!what) continue;
      const strict = inQuiz && strictSvg;
      const n = strict ? ++opBreaksErr : ++numBreaks;
      if (n > 5) continue;
      const ctx = strTxt(a, l - 24, r + 14);
      (strict ? out.errors : out.warnings).push("знак и операнд на разных строках («" + what + "») — нужен &nbsp; (" + (inQuiz ? "в тестах его ставит quiz.js" : "node tools/nw-math.mjs") + "): «…" + ctx + "…» в " + (inQuiz ? "тесте: " : "") + desc(blk).split(" «")[0]);
    }
  });
  if (opBreaksErr > 5) out.errors.push("…и ещё " + (opBreaksErr - 5) + " разрывов «операнд — знак — операнд» в тестах");

  /* Число — единица («5 cm», «0,92 g», «25 %») разорваны по строкам. Внутри .nw, code, pre, svg и дробей не ищем.
     Лечится неразрывным пробелом: node tools/nw-math.mjs (в тестах его ставит quiz.js). */
  const NUM_UNIT = /\d[\s ]+(?:(?:cm|dm|mm|km|kg|ml|m|g|l)[²³]?(?![A-Za-zÀ-ɏЀ-ӿ])|%|€)/g;
  const rgN = document.createRange();
  const charBox = (node, i) => {
    rgN.setStart(node, i);
    rgN.setEnd(node, i + 1);
    const rs = rgN.getClientRects();
    return rs.length ? rs[0] : null;
  };
  const twN = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let t = twN.nextNode(); t; t = twN.nextNode()) {
    const s = t.nodeValue;
    if (!/\d/.test(s)) continue;
    const pe = t.parentElement;
    if (!pe || pe.closest(".nw, code, pre, svg, script, style, .frac") || !visible(pe)) continue;
    const re = NUM_UNIT;
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const a = charBox(t, m.index);
      const z = charBox(t, m.index + m[0].length - 1);
      if (!a || !z) continue;
      if (Math.abs((a.top + a.bottom) / 2 - (z.top + z.bottom) / 2) <= Math.max(a.height, z.height) * 0.6) continue;
      numBreaks += 1;
      if (numBreaks > 5) continue;
      const ctx = s.slice(Math.max(0, m.index - 25), m.index + m[0].length + 15).replace(/\s+/g, " ").trim();
      out.warnings.push("число и единица на разных строках («" + m[0].replace(/[\s ]+/g, " ") + "») — нужен &nbsp; (node tools/nw-math.mjs): «…" + ctx + "…» в " + desc(blockOf(pe)).split(" «")[0]);
    }
  }
  if (numBreaks > 5) out.warnings.push("…и ещё " + (numBreaks - 5) + " разрывов «операнд — знак / число — единица»");

  /* Длина строки на планшете: не больше ~75 знаков (дальше глаз теряет начало следующей).
     Мерим первую строку абзаца (p, li), а у блоков с текстом прямо внутри (.note, .step, .clase-learn) —
     строку, где начинается этот текст (заголовок-<b> заметки бывает отдельной короткой строкой).
     Глаз теряется, когда строк много: 76–80 знаков считаем длинной строкой, только если в блоке от трёх
     строк текста (без заголовка-<b>); больше 80 — в любом блоке, и в одну строку тоже. */
  if (vw >= 700) {
    let worst = null;
    main.querySelectorAll("p, li, .note, .step, .clase-learn").forEach((el) => {
      if (!visible(el) || el.closest("table, .formula, pre, .tetrad, .q, .yt-card, .sheet")) return;
      if (el.textContent.trim().length < 76) return;
      const isPara = el.matches("p, li");
      if (!isPara && !Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.nodeValue.trim())) return;
      const pos = [];
      const textNodes = [];
      const headB = isPara ? null : el.querySelector(":scope > b:first-child");
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) {
        if (t.parentElement.closest(".frac, svg")) continue;
        if (!(headB && headB.contains(t))) textNodes.push(t);
        for (let i = 0; i < t.nodeValue.length; i++) pos.push([t, i]);
      }
      if (pos.length < 2 || pos.length > 4000) return;
      const rg = document.createRange();
      const topAt = (k) => { rg.setStart(pos[k][0], pos[k][1]); rg.setEnd(pos[k][0], pos[k][1] + 1); const rs = rg.getClientRects(); return rs.length ? rs[0].top : null; };
      const blank = (k) => /\s/.test(pos[k][0].nodeValue[pos[k][1]]);
      let k0 = 0;
      while (k0 < pos.length && (blank(k0) || (!isPara && pos[k0][0].parentNode !== el))) k0 += 1;
      const t0 = k0 < pos.length ? topAt(k0) : null;
      if (t0 == null) return;
      const lh = parseFloat(getComputedStyle(el).lineHeight) || 28;
      /* начало строки: первый знак не выше строки k0; конец: первый знак ниже неё */
      const before = (k) => { const t = topAt(k); return t != null && t < t0 - lh / 2; };
      const past = (k) => { const t = topAt(k); return t != null && t > t0 + lh / 2; };
      let lo = 0;
      let hi = k0;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (before(mid)) lo = mid + 1; else hi = mid; }
      let start = lo;
      while (start < k0 && blank(start)) start += 1;
      lo = k0;
      hi = pos.length - 1;
      while (hi > k0 && blank(hi)) hi -= 1; /* у пробелов в конце (перевод строки в разметке) нет прямоугольника */
      let end;
      if (!past(hi)) {
        end = hi + 1;
      } else {
        while (lo < hi) { const mid = (lo + hi) >> 1; if (past(mid)) hi = mid; else lo = mid + 1; }
        end = lo;
      }
      const n = end - start;
      if (n <= 75 || (n <= 80 && lineCount(textNodes, lh) < 3)) return;
      if (!worst || n > worst.n) worst = { n, el };
    });
    if (worst) out.warnings.push("длинная строка: " + worst.n + " знаков в строке (удобно ≤ 75): " + desc(worst.el));
  }

  /* Подписи в SVG: налезают друг на друга, пересекают рамку (rect с обводкой) или упираются в неё боком,
     лежат на линии или контуре; контраст подписи с тем, что под ней. */
  let svgOverlap = 0;
  const svgWarn = (m) => { svgOverlap += 1; if (svgOverlap <= 4) out.warnings.push(m); };
  let svgOnLine = 0;
  let svgLowContrast = 0;
  const SHAPE_SKIP = "defs, marker, pattern, clipPath, mask, symbol";
  main.querySelectorAll("svg").forEach((svg) => {
    if (!visible(svg) || svg.classList.contains("arc-digit") || svg.closest(".yt")) return;
    /* одиночная запятая или точка между цифрами (запись «3,3» столбиком) налезает на цифры нарочно — её не считаем */
    const texts = Array.from(svg.querySelectorAll("text")).filter((t) => t.textContent.trim() && !/^[,.·:]$/.test(t.textContent.trim()) && visible(t)).map((t) => ({ t, r: t.getBoundingClientRect(), s: t.textContent.replace(/\s+/g, " ").trim() }));
    const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    /* у текста bbox по высоте с запасом (межстрочное): берём середину по высоте */
    const core = (r) => ({ left: r.left, right: r.right, top: r.top + r.height * 0.2, bottom: r.bottom - r.height * 0.2 });
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = core(texts[i].r);
        const b = core(texts[j].r);
        const area = inter(a, b);
        const minA = Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top));
        if (area > 6 && area > 0.15 * minA) svgWarn("подписи в рисунке налезают друг на друга: «" + texts[i].s + "» и «" + texts[j].s + "»");
      }
    }
    const frames = Array.from(svg.querySelectorAll("rect")).filter((el) => {
      const cs = getComputedStyle(el);
      return cs.stroke && cs.stroke !== "none" && parseFloat(cs.strokeWidth) > 0 && parseFloat(cs.strokeOpacity || "1") > 0.3 && visible(el);
    }).map((el) => el.getBoundingClientRect());
    texts.forEach(({ r, s }) => {
      const c = core(r);
      frames.forEach((f) => {
        const ix = Math.min(c.right, f.right) - Math.max(c.left, f.left);
        const iy = Math.min(c.bottom, f.bottom) - Math.max(c.top, f.top);
        if (ix <= 0 || iy <= 0) return;
        const inside = c.left >= f.left && c.right <= f.right && c.top >= f.top && c.bottom <= f.bottom;
        if (!inside) {
          /* текст целиком больше рамки (рамка — маленькая клетка под цифрой) — не про это */
          if (ix > 2 && iy > 2 && !(c.left <= f.left && c.right >= f.right)) svgWarn("подпись «" + s + "» пересекает рамку в рисунке");
        } else {
          const gap = Math.min(c.left - f.left, f.right - c.right);
          if (gap < 2 && f.width - (c.right - c.left) < 8) svgWarn("подпись «" + s + "» упирается в рамку (зазор " + Math.max(0, Math.round(gap)) + "px)");
        }
      });
    });
    /* Подпись лежит на линии: осевая линия обводки (line, path, polyline, polygon, circle, ellipse) проходит
       через середину подписи. Точки берём вдоль линии через ~2px экрана. Подпись с «ореолом»
       (paint-order: stroke — обводка цветом фона под буквами) читается и на линии — её не считаем.
       Бледные линии (сетка, контраст с фоном меньше 1,6:1) тоже не считаем. */
    const base = bgOf(svg);
    const strokeShapes = Array.from(svg.querySelectorAll("line, path, polyline, polygon, circle, ellipse")).filter((el) => {
      if (el.closest(SHAPE_SKIP) || typeof el.getTotalLength !== "function") return false;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      const b = el.getBoundingClientRect();
      if (b.width + b.height <= 0) return false;
      const cs = getComputedStyle(el);
      const sc = parseColor(cs.stroke);
      if (!sc || !(parseFloat(cs.strokeWidth) > 0)) return false;
      let a = sc[3] * parseFloat(cs.strokeOpacity || "1");
      for (let e = el; e && e !== svg; e = e.parentElement) a *= parseFloat(getComputedStyle(e).opacity);
      if (a < 0.3) return false;
      return !base || base === "skip" || ratio(mixC([sc[0], sc[1], sc[2], a], base), base) >= 1.6;
    });
    /* залитые фигуры: под подписью (для контраста) и над линией (непрозрачная подложка прячет линию) */
    const fills = Array.from(svg.querySelectorAll("rect, path, polygon, circle, ellipse")).filter((el) => !el.closest(SHAPE_SKIP) && visible(el)).map((el) => {
      const cs = getComputedStyle(el);
      const f = parseColor(cs.fill);
      let a = f ? f[3] * parseFloat(cs.fillOpacity) : 0;
      for (let e = el; e && e !== svg; e = e.parentElement) a *= parseFloat(getComputedStyle(e).opacity);
      return f && a > 0.02 ? { el, f, a, r: el.getBoundingClientRect() } : null;
    }).filter(Boolean);
    const inFill = (sh, x, y) => {
      if (x < sh.r.left || x > sh.r.right || y < sh.r.top || y > sh.r.bottom) return false;
      const m = sh.el.getScreenCTM();
      return !!m && sh.el.isPointInFill(new DOMPoint(x, y).matrixTransform(m.inverse()));
    };
    const hidden = (line, x, y) => fills.some((sh) => sh.a >= 0.9 && sh.el !== line && (line.compareDocumentPosition(sh.el) & Node.DOCUMENT_POSITION_FOLLOWING) && inFill(sh, x, y));
    let linePts = null;
    const pointsOf = () => {
      if (linePts) return linePts;
      linePts = strokeShapes.map((el) => {
        const m = el.getScreenCTM();
        const len = el.getTotalLength();
        if (!m || !(len > 0)) return { el, pts: [] };
        const scale = Math.hypot(m.a, m.b) || 1;
        const n = Math.min(3000, Math.ceil((len * scale) / 2));
        const pts = [];
        for (let i = 0; i <= n; i++) { const p = el.getPointAtLength((len * i) / n).matrixTransform(m); pts.push(p.x, p.y); }
        const k = pts.length - 2;
        const closed = /^(polygon|circle|ellipse)$/i.test(el.tagName) || Math.hypot(pts[0] - pts[k], pts[1] - pts[k + 1]) < 2;
        return { el, pts, closed, step: (len * scale) / n, r: el.getBoundingClientRect() };
      });
      return linePts;
    };
    /* Линия проходит сквозь подпись, если от точки внутри уходит за пределы подписи в обе стороны.
       Короткий штрих поверх цифры (сокращение дроби) и стрелка-указатель, которая заканчивается у подписи, —
       нарочно, их не считаем. Разрыв между точками больше 3 шагов — новый кусок пути (M). */
    const leaves = (sh, i, dir, big) => {
      const n = sh.pts.length / 2;
      const jump = Math.max(6, sh.step * 3);
      let k = i;
      for (let s = 0; s < n; s++) {
        let nk = k + dir;
        if (nk < 0 || nk >= n) { if (!sh.closed) return false; nk = (nk + n) % n; }
        if (Math.hypot(sh.pts[nk * 2] - sh.pts[k * 2], sh.pts[nk * 2 + 1] - sh.pts[k * 2 + 1]) > jump) return false;
        k = nk;
        const x = sh.pts[k * 2];
        const y = sh.pts[k * 2 + 1];
        if (x < big.left || x > big.right || y < big.top || y > big.bottom) return true;
      }
      return false;
    };
    if (strokeShapes.length) {
      texts.forEach(({ t, r, s }) => {
        const tcs = getComputedStyle(t);
        if (/^stroke/.test(tcs.paintOrder) && colorOn(tcs.stroke) && parseFloat(tcs.strokeWidth) >= 1.5) return;
        /* середина букв: 30% сверху и снизу рамки текста — запас на межстрочное, линия по краю строки не в счёт */
        const pad = Math.min(3, r.width * 0.08);
        const box = { left: r.left + pad, right: r.right - pad, top: r.top + r.height * 0.3, bottom: r.bottom - r.height * 0.3 };
        const grow = Math.max(6, r.height * 0.5);
        const big = { left: r.left - grow, right: r.right + grow, top: r.top - grow, bottom: r.bottom + grow };
        const hit = pointsOf().find((sh) => {
          const { el, pts, r: b } = sh;
          if (!b || b.right < box.left - 4 || b.left > box.right + 4 || b.bottom < box.top - 4 || b.top > box.bottom + 4) return false;
          for (let i = 0; i < pts.length; i += 2) {
            if (!(pts[i] > box.left && pts[i] < box.right && pts[i + 1] > box.top && pts[i + 1] < box.bottom)) continue;
            if (!hidden(el, pts[i], pts[i + 1]) && leaves(sh, i / 2, -1, big) && leaves(sh, i / 2, 1, big)) return true;
          }
          return false;
        });
        if (!hit) return;
        svgOnLine += 1;
        if (svgOnLine <= 4) out.warnings.push("подпись «" + s + "» лежит на линии рисунка (<" + hit.el.tagName.toLowerCase() + ">) — сдвинь подпись: " + desc(svg).split(" «")[0]);
      });
    }
    /* Контраст подписи: цвет fill с учётом прозрачности — с фоном рисунка и залитыми фигурами под серединой подписи. */
    if (base && base !== "skip") {
      texts.forEach(({ t, r, s }) => {
        const tcs = getComputedStyle(t);
        const f = parseColor(tcs.fill);
        if (!f) return;
        let a = f[3] * parseFloat(tcs.fillOpacity);
        for (let e = t; e && e !== svg; e = e.parentElement) a *= parseFloat(getComputedStyle(e).opacity);
        const x = (r.left + r.right) / 2;
        const y = (r.top + r.bottom) / 2;
        let under = base;
        fills.forEach((sh) => {
          if (!(t.compareDocumentPosition(sh.el) & Node.DOCUMENT_POSITION_PRECEDING) || sh.el.contains(t) || !inFill(sh, x, y)) return;
          under = mixC([sh.f[0], sh.f[1], sh.f[2], sh.a], under);
        });
        /* ореол под буквами (paint-order: stroke) — фон для букв его цвет */
        const halo = /^stroke/.test(tcs.paintOrder) && parseFloat(tcs.strokeWidth) >= 1.5 ? parseColor(tcs.stroke) : null;
        if (halo && halo[3] > 0) under = mixC(halo, under);
        const cr = ratio(mixC([f[0], f[1], f[2], a], under), under);
        let px = parseFloat(tcs.fontSize);
        const sm = t.getScreenCTM();
        if (sm) px *= Math.hypot(sm.a, sm.b);
        const need = px >= 24 || (px >= 18.6 && parseInt(tcs.fontWeight, 10) >= 700) ? 3 : 4.5;
        if (cr >= need - 0.05) return;
        svgLowContrast += 1;
        if (svgLowContrast <= 4) out.warnings.push((dark ? "тёмная тема: " : "") + "контраст подписи в рисунке " + cr.toFixed(2).replace(".", ",") + ":1 < " + String(need).replace(".", ",") + " (" + tcs.fill + " на rgb(" + under.slice(0, 3).map(Math.round).join(", ") + ")): «" + s + "»");
      });
    }
    /* Тёмная тема: если в рисунке есть светлая и яркая заливки одного цвета, светлая должна отличаться от фона. */
    if (dark) {
      const fig = svg.closest(".figure") || main;
      const bg = bgOf(fig);
      if (!bg || bg === "skip") return;
      const levels = new Map();
      svg.querySelectorAll("rect, path, polygon, circle, ellipse").forEach((el) => {
        const cs = getComputedStyle(el);
        const fill = parseColor(cs.fill);
        const fo = parseFloat(cs.fillOpacity);
        if (!fill || !(fo > 0) || fo >= 1 || el.closest("pattern, marker, defs")) return;
        const b = el.getBoundingClientRect();
        if (b.width * b.height < 400) return;
        const key = fill.slice(0, 3).map(Math.round).join(",");
        if (!levels.has(key)) levels.set(key, new Map());
        levels.get(key).set(fo, ratio(mixC([fill[0], fill[1], fill[2], fo], bg), bg));
      });
      levels.forEach((byOp) => {
        if (byOp.size < 2) return;
        const lightest = Math.min(...byOp.keys());
        const cr = byOp.get(lightest);
        if (cr < 1.5) svgWarn("тёмная тема: светлая заливка (fill-opacity " + lightest + ") почти сливается с фоном (" + cr.toFixed(2).replace(".", ",") + ":1) — используй class=\"fill-light\": " + desc(svg));
      });
    }
  });
  if (svgOverlap > 4) out.warnings.push("…и ещё " + (svgOverlap - 4) + " замечаний к подписям и заливкам в рисунках");
  if (svgOnLine > 4) out.warnings.push("…и ещё " + (svgOnLine - 4) + " подписей на линиях рисунков");
  if (svgLowContrast > 4) out.warnings.push("…и ещё " + (svgLowContrast - 4) + " подписей в рисунках с низким контрастом");
  return out;
}

function claseContractProbe() {
  const out = { errors: [], warnings: [] };
  const body = document.body;
  const main = document.querySelector("main#content");
  const slug = body.dataset.notebook || "";
  const file = location.pathname.split("/").pop().replace(/\.html$/, "");
  if (!main || !main.classList.contains("wrap") || !main.classList.contains("clase")) out.errors.push('контракт: нужен <main id="content" class="wrap clase">');
  if (!slug) out.errors.push("контракт: нет data-notebook у <body>");
  else if (file && !file.startsWith("_") && slug !== file) out.errors.push(`контракт: data-notebook="${slug}", а файл ${file}.html`);
  /* Шапка: первый элемент main; kicker, h1, ES / VAL, дата урока, «Что ты узнаешь». */
  const first = main ? main.firstElementChild : null;
  if (first && !first.matches("header.clase-head")) {
    const what = first.tagName.toLowerCase() + (typeof first.className === "string" && first.className.trim() ? "." + first.className.trim().split(/\s+/).join(".") : "");
    out.errors.push(`контракт: первым в <main> должен идти <header class="clase-head">, сейчас <${what}>`);
  }
  const head = main ? main.querySelector("header.clase-head") : null;
  if (!head) out.errors.push('контракт: нет шапки <header class="clase-head">');
  else {
    const txt = (sel) => { const e = head.querySelector(sel); return e ? e.textContent.replace(/\s+/g, " ").trim() : ""; };
    if (!txt(".kicker")) out.errors.push('контракт: в шапке нет <p class="kicker"> со школьной темой');
    if (!txt("h1")) out.errors.push("контракт: в шапке нет h1");
    const es = txt(".clase-es");
    if (!es) out.errors.push('контракт: в шапке нет <p class="clase-es"> — название по-испански / по-валенсийски');
    else if (!es.includes("/")) out.warnings.push(`контракт: в .clase-es одно название («${es}»), нужно «español / valencià»`);
    const meta = txt(".clase-meta");
    const months = "января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря";
    const dateRe = new RegExp(`\\d{1,2}\\s*(${months})|\\b\\d{1,2}[./]\\d{1,2}\\b|\\d{4}-\\d{2}-\\d{2}`, "i");
    if (!meta) out.errors.push('контракт: в шапке нет <p class="clase-meta"> с датой урока');
    else if (!dateRe.test(meta)) out.errors.push(`контракт: в .clase-meta нет даты урока (видно: «${meta.slice(0, 60)}»)`);
    const learn = Array.from(head.querySelectorAll(".clase-learn li")).filter((li) => li.textContent.trim());
    if (!learn.length) out.errors.push('контракт: в шапке нет <div class="clase-learn"> со списком «Что ты узнаешь»');
  }
  const order =["urok", "obyasnyaem", "zadaniya", "video", "slovar", "lovushki", "proverka", "svyaz"];
  const ids = Array.from(document.querySelectorAll("main section[id]")).map((s) => s.id).filter((id) => order.includes(id));
  order.forEach((id) => {
    const s = document.getElementById(id);
    if (!s || s.tagName !== "SECTION") out.errors.push(`контракт: нет секции <section id="${id}">`);
    else if (!s.querySelector(":scope > h2")) out.errors.push(`контракт: в секции #${id} нет h2`);
  });
  const expected = order.filter((id) => ids.includes(id));
  if (ids.join(",") !== expected.join(",")) out.errors.push("контракт: порядок секций должен быть " + order.join(" → ") + ", сейчас " + ids.join(" → "));
  const parents = document.querySelector("main details.parents");
  const svyaz = document.getElementById("svyaz");
  if (!parents) out.errors.push("контракт: нет <details class=\"parents\"> «Для родителей»");
  else if (svyaz && (svyaz.contains(parents) || !(svyaz.compareDocumentPosition(parents) & Node.DOCUMENT_POSITION_FOLLOWING))) {
    out.errors.push("контракт: <details class=\"parents\"> должен идти после секции #svyaz (не внутри неё)");
  }
  if (!document.querySelector('#proverka .check[data-save="final"]')) out.errors.push('контракт: в #proverka нужен <div class="check" data-save="final">');
  const scripts = Array.from(document.scripts).map((s) => s.getAttribute("src") || "").filter(Boolean);
  const need = ["topics.js", "notebook.js", "app.js", "quiz.js", "notebook-page.js"];
  const got = scripts.map((s) => s.split("/").pop());
  if (need.join(",") !== got.filter((s) => need.includes(s)).join(",")) out.errors.push("контракт: скрипты внизу должны идти так: " + need.join(", ") + "; сейчас " + got.join(", "));
  document.querySelectorAll("main img").forEach((img) => {
    if (img.closest(".yt")) return;
    out.errors.push("контракт: картинка " + (img.getAttribute("src") || "") + " — на страницах раздела только SVG и набранный текст");
  });
  document.querySelectorAll(".yt").forEach((y) => {
    const id = y.dataset.yt || "";
    if (/^X{11}$/.test(id)) out.errors.push(`видео: data-yt="${id}" — заглушка из шаблона, нужен настоящий ID`);
    else if (!/^[A-Za-z0-9_-]{11}$/.test(id)) out.errors.push(`видео: data-yt="${id}" не похож на ID YouTube (11 символов)`);
    ["title", "channel", "dur"].forEach((k) => {
      if (!(y.dataset[k] || "").trim()) out.errors.push(`видео ${id}: пустой data-${k}`);
    });
    const dur = (y.dataset.dur || "").trim();
    if (dur && !/^\d{1,2}(:\d{2}){1,2}$/.test(dur)) out.errors.push(`видео ${id}: data-dur="${dur}" — длительность пишется как м:сс`);
    /* data-start / data-end: секунды (или м:сс), как их читает notebook-page.js */
    const toSec = (v) => {
      const s = String(v == null ? "" : v).trim();
      if (!s) return null;
      if (/^\d+$/.test(s)) return parseInt(s, 10);
      const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
      return m ? parseInt(m[1] || "0", 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) : NaN;
    };
    const st = toSec(y.dataset.start);
    const en = toSec(y.dataset.end);
    const du = toSec(dur);
    if (Number.isNaN(st)) out.errors.push(`видео ${id}: data-start="${y.dataset.start}" не читается — пишем секунды`);
    if (Number.isNaN(en)) out.errors.push(`видео ${id}: data-end="${y.dataset.end}" не читается — пишем секунды или пусто`);
    if (st != null && en != null && !Number.isNaN(st) && !Number.isNaN(en) && en <= st) out.errors.push(`видео ${id}: data-end (${en} с) не позже data-start (${st} с)`);
    if (du && !Number.isNaN(du)) {
      if (en != null && en > du + 1) out.warnings.push(`видео ${id}: data-end (${en} с) дальше конца видео (data-dur ${dur})`);
      if (st != null && st >= du) out.warnings.push(`видео ${id}: data-start (${st} с) не раньше конца видео (data-dur ${dur})`);
    }
    const next = y.nextElementSibling;
    if (!next || !next.matches("p.yt-why")) out.warnings.push(`видео ${id}: сразу за .yt нет <p class="yt-why">`);
  });
  return out;
}

/* ---------- Поведение ---------- */

/* Показать урок темы и сразу закончить анимации появления (иначе элементы ещё прозрачные). */
async function showLesson(page, i) {
  await page.evaluate((k) => {
    window.ESOLessons.show(k, false);
    if (document.getAnimations) document.getAnimations().forEach((a) => { try { a.finish(); } catch (e) { /* бесконечные анимации */ } });
  }, i);
}

async function testSteps(page, scope, R) {
  const boxes = page.locator(scope + " .steps");
  const n = await boxes.count();
  for (let k = 0; k < n; k++) {
    const box = boxes.nth(k);
    if (!(await box.isVisible())) continue;
    const total = await box.locator(".step").count();
    if (total < 2) continue;
    const btns = box.locator(":scope > .step-next");
    const nb = await btns.count();
    if (nb !== 1) { R.error(`пошаговый пример ${k + 1}: кнопок «Следующий шаг» ${nb} (нужна одна)`); continue; }
    const hiddenBefore = await box.locator(".step.hidden").count();
    if (hiddenBefore !== total - 1) R.error(`пошаговый пример ${k + 1}: сразу видно ${total - hiddenBefore} шагов из ${total} (должен быть один)`);
    for (let j = 1; j < total; j++) {
      try { await btns.click({ timeout: 4000 }); }
      catch (e) { R.error(`пошаговый пример ${k + 1}: не нажимается «Следующий шаг»: ${pwErr(e)}`); break; }
    }
    const hiddenAfter = await box.locator(".step.hidden").count();
    if (hiddenAfter) R.error(`пошаговый пример ${k + 1}: после всех нажатий скрыто ${hiddenAfter} шагов`);
    if (!(await btns.isDisabled())) R.error(`пошаговый пример ${k + 1}: кнопка не выключилась после последнего шага`);
  }
}

function validateItem(item, label, R) {
  if (!item || typeof item !== "object") { R.error(`${label}: элемент теста не объект`); return false; }
  if (!item.q) R.error(`${label}: нет текста вопроса q`);
  if (item.type === "choice") {
    if (!Array.isArray(item.options) || item.options.length < 2) { R.error(`${label}: у choice нужно options из 2+ вариантов`); return false; }
    if (!Number.isInteger(item.answer) || item.answer < 0 || item.answer >= item.options.length) { R.error(`${label}: answer у choice — индекс варианта с нуля (0…${item.options.length - 1})`); return false; }
  } else if (item.type === "tf") {
    if (typeof item.answer !== "boolean") { R.error(`${label}: answer у tf — true или false`); return false; }
  } else if (item.type === "number") {
    const a = Array.isArray(item.answer) ? item.answer : [item.answer];
    if (!a.length || a.some((x) => x == null || String(x).trim() === "")) { R.error(`${label}: пустой answer у number`); return false; }
  } else {
    R.error(`${label}: неизвестный type "${item.type}" (choice | number | tf)`);
    return false;
  }
  if (!item.hint) R.warn(`${label}: нет hint`);
  if (!item.solution) R.warn(`${label}: нет solution`);
  else {
    const off = answerHeuristic(item);
    if (off) R.warn(`${label}: эвристика ответа: ${off}`);
  }
  return true;
}

/* Эвристика (не доказательство!): верный ответ должен встречаться в solution.
   Ловит перепутанный индекс answer у choice, true/false у tf и опечатку в числе у number. */
function numVal(s) {
  s = String(s).trim().toLowerCase().replace(/\s+/g, "").replace(/[−–—]/g, "-").replace(/,/g, ".").replace(/:/g, "/");
  const f = s.match(/^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
  if (f) return parseFloat(f[2]) ? parseFloat(f[1]) / parseFloat(f[2]) : null;
  const m = s.match(/^-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}
const NUM_WORDS = { ноль: 0, один: 1, одна: 1, одно: 1, два: 2, две: 2, двух: 2, три: 3, трёх: 3, трех: 3, четыре: 4, четырёх: 4, четырех: 4, пять: 5, пяти: 5, шесть: 6, шести: 6, семь: 7, семи: 7, восемь: 8, восьми: 8, девять: 9, девяти: 9, десять: 10, десяти: 10 };
function numbersIn(text) {
  const vals = [];
  const t = String(text).replace(/[−–—]/g, "-");
  const re = /-?\d+(?:[.,]\d+)*(?:\s*[/:]\s*-?\d+(?:[.,]\d+)?)?/g;
  for (const m of t.matchAll(re)) {
    const parts = m[0].split(/\s*[/:]\s*/);
    if (parts.length === 2) vals.push(numVal(parts[0] + "/" + parts[1]));
    parts.forEach((p) => {
      vals.push(numVal(p));
      if (/^-?\d{1,3}(\.\d{3})+$/.test(p)) vals.push(parseFloat(p.replace(/\./g, ""))); /* 42.875 = 42875 */
    });
  }
  /* 10 000 — тысячи через пробел */
  for (const m of t.matchAll(/\d{1,3}(?:[   ]\d{3})+(?!\d)/g)) vals.push(parseFloat(m[0].replace(/\D/g, "")));
  /* «три множителя» */
  for (const m of t.toLowerCase().matchAll(/[а-яё]+/g)) if (m[0] in NUM_WORDS) vals.push(NUM_WORDS[m[0]]);
  return vals.filter((v) => v != null && isFinite(v));
}
function answerHeuristic(item) {
  const sol = String(item.solution);
  const norm = (s) => String(s).toLowerCase().replace(/[−–—]/g, "-").replace(/[«»"“”]/g, "").replace(/\s+/g, " ").trim().replace(/[.;:!?]+$/, "");
  const near = (vals, v, tol) => vals.some((x) => Math.abs(x - v) <= tol + 1e-9);
  if (item.type === "choice") {
    /* Сколько «улик» за вариант в solution. Число — есть ли оно. Формула (x + 1, 2x, a² …) — есть ли она
       целиком (без пробелов). Текст — сколько его слов (по основе из 5 букв) и чисел есть в solution.
       Предупреждаем, только если за другой вариант улик явно больше, чем за answer: так ловится
       сдвинутый индекс, а пересказ своими словами — нет. */
    const solNums = numbersIn(sol);
    const solNorm = norm(sol);
    const compact = (x) => norm(x).replace(/\s+/g, "");
    const solStems = new Set(solNorm.split(/[^a-zа-яё0-9áéíóúñçàèòïü]+/i).filter((w) => w.length >= 3).map((w) => w.slice(0, 5)));
    const kind = (opt) => {
      opt = String(opt).trim();
      if (/^[-−–]?\d[\d\s.,/:]*(\s*[a-zа-яё€%°º²³]+)?$/i.test(opt)) return "num";
      if (/[=+·×*^²³√<>]|\d\s*[-−–]\s*\d|\d[a-z]|(^|[^a-zа-яё])[a-z]($|[^a-zа-яё])/i.test(opt)) return "math";
      return "text";
    };
    const score = (opt) => {
      const k = kind(opt);
      if (k === "num") { const v = numVal(opt); return v != null && near(solNums, v, 1e-6) ? 1 : 0; }
      if (k === "math") return compact(sol).includes(compact(opt)) ? 1 : 0;
      const words = norm(opt).split(/[^a-zа-яё0-9áéíóúñçàèòïü]+/i).filter((w) => w.length >= 3 || /^\d+$/.test(w));
      if (solNorm.includes(norm(opt))) return Math.max(1, words.length);
      const hit = (w) => (/^\d+$/.test(w) ? near(solNums, parseFloat(w), 1e-9) : solStems.has(w.slice(0, 5)));
      return words.filter(hit).length;
    };
    const scores = item.options.map(score);
    const mine = scores[item.answer];
    const bestOther = Math.max(...scores.filter((_, i) => i !== item.answer));
    const need = kind(item.options[item.answer]) === "text" ? 2 : 1;
    if (bestOther >= mine + need) {
      const other = scores.indexOf(bestOther);
      return `solution больше похож на вариант ${other} «${short(item.options[other], 30)}», чем на answer = ${item.answer} «${short(item.options[item.answer], 30)}» — проверь индекс`;
    }
    return null;
  }
  if (item.type === "tf") {
    const s = norm(sol);
    if (item.answer && /^(неверно|нет\b|ложь)/.test(s)) return "answer = true, а solution начинается с «Неверно»";
    if (!item.answer && /^(верно|да\b|правда)/.test(s)) return "answer = false, а solution начинается с «Верно»";
    return null;
  }
  if (item.type === "number") {
    const answers = Array.isArray(item.answer) ? item.answer : [item.answer];
    const tol = item.tolerance == null ? 1e-6 : item.tolerance;
    const vals = numbersIn(sol);
    const ok = answers.some((a) => { const v = numVal(a); return v != null && near(vals, v, tol); });
    return ok ? null : `в solution не встречается число из answer ${JSON.stringify(item.answer)} — проверь ответ`;
  }
  return null;
}

async function answer(art, item, correct) {
  if (item.type === "choice" || item.type === "tf") {
    const right = item.type === "tf" ? (item.answer ? 0 : 1) : item.answer;
    const count = item.type === "tf" ? 2 : item.options.length;
    const idx = correct ? right : (right + 1) % count;
    await art.locator(".options > .opt").nth(idx).click({ timeout: 4000 });
  } else {
    const a = Array.isArray(item.answer) ? item.answer : [item.answer];
    let value = String(a[0]);
    if (!correct) value = a.some((x) => String(x).replace(/\s/g, "") === "987654") ? "-987654" : "987654";
    await art.locator(".num-row input").fill(value, { timeout: 4000 });
    await art.locator(".num-row button").click({ timeout: 4000 });
  }
}

/* Нажать «Подсказка» или «Показать решение» и дождаться текста под вопросом. */
async function revealExtra(art, btnSel, boxSel, what, ql, R) {
  const btn = art.locator(":scope > .q-actions > " + btnSel);
  if (!(await btn.count())) { R.error(`${ql}: после ошибки нет кнопки «${what}»`); return false; }
  await btn.click({ timeout: 4000 });
  try { await art.locator(":scope > " + boxSel).first().waitFor({ state: "visible", timeout: 2000 }); }
  catch (e) { R.error(`${ql}: по кнопке «${what}» текст не появился`); return false; }
  return true;
}

/* Тесты. Первый вопрос каждого теста проходим «как ученик, который застрял»: неверно → «Подсказка» →
   ещё раз неверно → «Показать решение». Тексты подсказки и решения остаются на странице и попадают
   в повторную проверку раскладки. opts.realSolution — решение открываем вместо верного ответа (как ученик);
   иначе сначала верный ответ (механика answer), потом «Показать решение». В обоих случаях звёзд — одна.
   opts.allStuck — так проходим все вопросы (на phone-360): раскладку подсказок и решений видно во всех. */
async function testCheck(page, check, label, R, ctxInfo, opts) {
  const realSolution = !!(opts && opts.realSolution);
  const allStuck = !!(opts && opts.allStuck);
  let usedSolution = false;
  const info = await check.evaluate((el) => {
    const s = el.querySelector('script[type="application/json"]');
    if (!s) return { error: "нет <script type=\"application/json\">" };
    try { return { items: JSON.parse(s.textContent), mode: el.dataset.mode || "", save: el.dataset.save || "" }; }
    catch (e) { return { error: "JSON не читается: " + e.message }; }
  });
  if (info.error) { R.error(`${label}: ${info.error}`); return; }
  if (!Array.isArray(info.items) || !info.items.length) { R.error(`${label}: в тесте нет вопросов`); return; }
  const step = info.mode === "step" || info.mode === "diag";
  for (let i = 0; i < info.items.length; i++) {
    const item = info.items[i];
    const ql = `${label}, вопрос ${i + 1} «${short(item && item.q, 50)}»`;
    if (!validateItem(item, ql, R)) return;
    const arts = check.locator(":scope > .q-list > article.q");
    const art = step ? arts.first() : arts.nth(i);
    if (!(await art.count())) { R.error(`${ql}: вопрос не появился на странице`); return; }
    const fb = art.locator(":scope > .feedback");
    try {
      let solved = false;
      const stuck = i === 0 || allStuck;
      if (stuck) {
        await answer(art, item, false);
        const bad = await waitText(fb, /Пока не то/);
        if (!bad.ok) R.error(`${ql}: на неверный ответ нет «Пока не то» (видно: «${short(bad.text, 50)}»)`);
        if (item.hint) await revealExtra(art, ".hint-btn", ".hintbox", "Подсказка", ql, R);
        await answer(art, item, false);
        if (realSolution && item.solution) {
          solved = await revealExtra(art, ".sol-btn", ".solution", "Показать решение", ql, R);
          if (!solved) return;
          usedSolution = true;
        }
      }
      if (!solved) {
        await answer(art, item, true);
        const good = await waitText(fb, /Да, верно\./);
        if (!good.ok) { R.error(`${ql}: механика теста: ответ из answer ${JSON.stringify(item.answer)} не принят (видно: «${short(good.text, 50)}»)`); return; }
        if (stuck && item.solution && (await revealExtra(art, ".sol-btn", ".solution", "Показать решение", ql, R))) usedSolution = true;
      }
      if (step) await check.locator(".next-q").click({ timeout: 4000 });
    } catch (e) {
      R.error(`${ql}: не удалось ответить: ${pwErr(e)}`);
      return;
    }
  }
  if (step) {
    if (!(await check.locator(".summary").first().isVisible().catch(() => false))) R.error(`${label}: после последнего вопроса нет итога`);
  }
  if (info.save === "final" && ctxInfo.notebook) {
    const st = await page.evaluate((slug) => {
      try { return (JSON.parse(localStorage.getItem("eso-math-v1")) || {})["nb:" + slug] || null; } catch (e) { return null; }
    }, ctxInfo.notebook);
    if (!st || !(st.stars >= 1)) R.error(`${label}: звёзды не сохранились в "nb:${ctxInfo.notebook}"`);
    else if (usedSolution && st.stars !== 1) R.error(`${label}: после «Показать решение» сохранено звёзд: ${st.stars}, а должна быть одна`);
    if (!st || !st.read) R.error(`${label}: после теста страница не отмечена прочитанной`);
    if (!step && !(await check.locator(".nb-summary").isVisible().catch(() => false))) R.error(`${label}: после теста не показаны звёзды`);
  }
  if (info.save === "final" && ctxInfo.topic && step) {
    const st = await page.evaluate((slug) => {
      try { return (JSON.parse(localStorage.getItem("eso-math-v1")) || {})[slug] || null; } catch (e) { return null; }
    }, ctxInfo.topic);
    if (!st || !(st.stars >= 1)) R.error(`${label}: звёзды темы не сохранились`);
    else if (usedSolution && st.stars !== 1) R.error(`${label}: после «Показать решение» сохранено звёзд темы: ${st.stars}, а должна быть одна`);
  }
  /* итог на экране: одна закрашенная звезда */
  if (usedSolution && info.save === "final" && info.mode !== "diag") {
    const shown = await check.evaluate((el) => { const h = el.querySelector(".summary h3"); return h ? h.textContent : null; });
    if (shown != null && (shown.match(/★/g) || []).length !== 1) R.error(`${label}: после «Показать решение» в итоге «${short(shown, 20)}», а должна быть одна звезда`);
  }
}

async function testChecks(page, scope, R, ctxInfo, prefix, opts) {
  const checks = page.locator(scope + " .check");
  const n = await checks.count();
  for (let k = 0; k < n; k++) {
    const c = checks.nth(k);
    if (!(await c.isVisible())) continue;
    const title = short(await c.locator("h3").first().textContent().catch(() => ""), 40);
    await testCheck(page, c, `${prefix}тест ${k + 1}${title ? " «" + title + "»" : ""}`, R, ctxInfo, opts);
  }
}

/* Секунды из data-start / data-end / t= (как toSec в notebook-page.js): «90», «1:30», «1:02:03»; пусто — null. */
function videoSec(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  return m ? parseInt(m[1] || "0", 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) : NaN;
}

async function testVideos(page, R) {
  const boxes = page.locator(".yt[data-yt]");
  const n = await boxes.count();
  const ids = [];
  for (let k = 0; k < n; k++) {
    const box = boxes.nth(k);
    const id = await box.getAttribute("data-yt");
    ids.push({ id, title: await box.getAttribute("data-title"), channel: await box.getAttribute("data-channel") });
    const btn = box.locator(".yt-play");
    if (!(await btn.count())) continue; /* неверный ID уже отмечен контрактом */
    const open = await box.locator("a.yt-open").getAttribute("href").catch(() => null);
    if (!open || !open.startsWith("https://www.youtube.com/watch?v=" + id)) R.error(`видео ${id}: нет ссылки «Открыть в YouTube» на watch?v=${id}`);
    const target = await box.locator("a.yt-open").getAttribute("target").catch(() => null);
    if (target !== "_blank") R.error(`видео ${id}: ссылка на YouTube должна открываться в новой вкладке`);
    /* data-start / data-end (контракт) должны дойти до ссылки (&t=), чипа «Смотри с … до …» и адреса iframe */
    const attr = await box.evaluate((el) => ({ start: el.dataset.start, end: el.dataset.end, range: (el.querySelector(".yt-range") || {}).textContent || "" }));
    const start = videoSec(attr.start);
    const end = videoSec(attr.end);
    const from = Number.isFinite(start) ? start : 0;
    const to = Number.isFinite(end) ? end : null;
    const said = `data-start="${attr.start == null ? "" : attr.start}", data-end="${attr.end == null ? "" : attr.end}"`;
    if (open) {
      const t = new URL(open).searchParams.get("t");
      if ((t == null ? 0 : videoSec(t.replace(/s$/, ""))) !== from) R.error(`видео ${id}: в ссылке «Открыть в YouTube» ${t == null ? "нет t=" : "t=" + t}, а ${said}`);
    }
    const chipTimes = (attr.range.match(/\d+(?::\d{2}){1,2}/g) || []).map(videoSec);
    const wantTimes = to != null ? [from, to] : from > 0 ? [from] : [];
    if (chipTimes.join(",") !== wantTimes.join(",")) R.error(`видео ${id}: чип ${attr.range ? "«" + attr.range + "»" : "«Смотри с … до …» не показан"}, а ${said}`);
    try {
      await btn.click({ timeout: 4000 });
      const frame = box.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]');
      await frame.waitFor({ state: "attached", timeout: 3000 });
      const src = await frame.getAttribute("src");
      if (!src.includes("/embed/" + id + "?") || !/autoplay=1/.test(src) || !/playsinline=1/.test(src)) R.error(`видео ${id}: странный адрес iframe ${src}`);
      const q = new URL(src).searchParams;
      const qStart = q.get("start");
      const qEnd = q.get("end");
      if ((qStart == null ? 0 : videoSec(qStart)) !== from || (qEnd == null ? null : videoSec(qEnd)) !== to) R.error(`видео ${id}: в адресе iframe start=${qStart == null ? "—" : qStart}, end=${qEnd == null ? "—" : qEnd}, а ${said}`);
      const fs = await frame.getAttribute("allowfullscreen");
      if (fs == null) R.error(`видео ${id}: у iframe нет allowfullscreen`);
      const bb = await frame.boundingBox();
      if (bb && Math.abs(bb.width / bb.height - 16 / 9) > 0.05) R.error(`видео ${id}: iframe не 16:9 (${Math.round(bb.width)}×${Math.round(bb.height)})`);
    } catch (e) {
      R.error(`видео ${id}: по нажатию не появился iframe youtube-nocookie (${pwErr(e)})`);
    }
  }
  return ids;
}

async function testMenu(page, R, device, kind) {
  try {
    await page.click("#open-menu", { timeout: 4000 });
    await page.locator("#sheet").waitFor({ state: "visible", timeout: 2000 });
  } catch (e) {
    R.error("меню не открывается: " + pwErr(e));
    return;
  }
  const rows = await page.$$eval("#sheet a.row", (as) => as.map((a) => ({ text: a.textContent.replace(/\s+/g, " ").trim(), h: a.getBoundingClientRect().height })));
  if (!rows.length) R.error("в меню нет ссылок");
  rows.filter((r) => r.h < 43.5).slice(0, 4).forEach((r) => R.error(`строка меню ниже 44px (${Math.round(r.h)}px): «${short(r.text, 40)}»`));
  if (rows.length > 1 && !/^Из тетради/.test(rows[1].text)) R.error(`в меню сразу после «На главную» должна быть строка «Из тетради», а там «${short(rows[1].text, 40)}»`);
  /* содержимое меню: мелкий текст и цели для пальца */
  const m = await page.evaluate(layoutProbe, { w: device.width, root: "#sheet" });
  m.errors.forEach((x) => R.error("меню: " + x));
  m.warnings.forEach((x) => R.warn("меню: " + x));
  const sw = await page.evaluate(() => Math.round(document.getElementById("sheet").getBoundingClientRect().width));
  if (device.width >= 768 && sw > 730) R.error(`меню на планшете растянуто на ${sw}px — строки читать неудобно (нужно не шире 720px)`);
  if (kind.page === "clase" && kind.notebook) {
    const here = await page.locator(`#sheet a.row.here[href$="${kind.notebook}.html"]`).count();
    if (!here) R.error(`в меню не видно текущей страницы раздела (строка ${kind.notebook} с подсветкой .here)`);
  }
  await page.keyboard.press("Escape");
  if (await page.locator("#sheet").isVisible()) R.error("меню не закрывается по Escape");
}

/* Оглавление страницы clase/: после нажатия на чип заголовок секции не прячется под липкими панелями
   и подсвечен нужный чип. Ждём конца прокрутки (на phone-390 она плавная). */
async function testToc(page, R) {
  const chips = page.locator(".toc a");
  const n = await chips.count();
  if (!n) { R.error("оглавление .toc не построено"); return; }
  for (let k = 0; k < n; k++) {
    const a = chips.nth(k);
    const href = await a.getAttribute("href");
    try { await a.click({ timeout: 4000 }); }
    catch (e) { R.error(`оглавление: чип ${href} не нажимается: ${pwErr(e)}`); continue; }
    const res = await page.evaluate(async (href) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      let last = -1;
      let still = 0;
      for (let i = 0; i < 240 && still < 8; i++) {
        await frame();
        if (Math.abs(window.scrollY - last) < 0.5) still += 1; else still = 0;
        last = window.scrollY;
      }
      const sec = document.querySelector(href);
      const h2 = sec && sec.querySelector(":scope > h2");
      const topbar = document.querySelector(".topbar");
      const toc = document.querySelector(".toc");
      const sticky = toc && getComputedStyle(toc).position === "sticky";
      const cover = Math.max(topbar ? topbar.getBoundingClientRect().bottom : 0, sticky ? toc.getBoundingClientRect().bottom : 0);
      const all = Array.from(document.querySelectorAll(".toc a"));
      return {
        h2Top: h2 ? h2.getBoundingClientRect().top : null,
        cover,
        on: all.findIndex((x) => x.classList.contains("is-on")),
        idx: all.findIndex((x) => x.getAttribute("href") === href),
        atBottom: window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      };
    }, href);
    if (res.h2Top == null) { R.error(`оглавление: нет секции ${href} с заголовком h2`); continue; }
    if (res.h2Top < res.cover - 1) R.error(`оглавление: после нажатия на «${href}» заголовок ушёл под липкую панель (верх h2 ${Math.round(res.h2Top)}px, панели до ${Math.round(res.cover)}px)`);
    if (res.on !== res.idx && !(res.atBottom && res.on > res.idx)) R.error(`оглавление: после нажатия на «${href}» подсвечен не тот чип (${res.on + 1} вместо ${res.idx + 1})`);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}

/* Главная: блок «Из тетради» показывает самый свежий урок реестра и ведёт в раздел. */
async function testHome(page, R) {
  const res = await page.evaluate(() => {
    const box = document.querySelector(".nb-home");
    const nb = window.ESOApp && window.ESOApp.notebook;
    const latest = nb && nb.recent()[0];
    const card = box && box.querySelector("a.nb-card");
    const all = box && box.querySelector("a.nb-home-all");
    return {
      box: !!box,
      latest: latest ? latest.slug : "",
      card: card ? card.getAttribute("href") : "",
      all: all ? all.getAttribute("href") : "",
      allText: all ? all.textContent.replace(/\s+/g, " ").trim() : ""
    };
  });
  if (!res.box) { R.error("на главной нет блока «Из тетради» (.nb-home)"); return; }
  if (res.latest && !res.card.endsWith(`clase/${res.latest}.html`)) R.error(`на главной в «Из тетради» карточка ${res.card || "(нет)"}, а самый свежий урок реестра — clase/${res.latest}.html`);
  if (!res.all || !/clase\/(index\.html)?$/.test(res.all)) R.error(`на главной нет ссылки «Все темы из тетради» на clase/ (видно: ${res.all || "нет"})`);
  else if (res.latest && !/Все темы из тетради/.test(res.allText)) R.error(`на главной ссылка в раздел подписана «${res.allText}», ожидалось «Все темы из тетради»`);
}

/* Страница раздела: карточек столько же, сколько записей в реестре, группы и карточки в нужном порядке. */
function expectedHub() {
  const pages = (NOTEBOOK.pages || []).filter((p) => p && p.slug);
  const last = (p) => (Array.isArray(p.dates) && p.dates.length ? p.dates[p.dates.length - 1] : "");
  const groups = [];
  const map = new Map();
  pages.forEach((p) => {
    const id = p.tema || "_otros";
    if (!map.has(id)) {
      const t = (NOTEBOOK.temas || []).find((x) => x.id === id);
      const g = { id, title: (t && t.title) || "", pages: [], last: "" };
      map.set(id, g);
      groups.push(g);
    }
    const g = map.get(id);
    g.pages.push(p);
    if (last(p) > g.last) g.last = last(p);
  });
  groups.forEach((g) => g.pages.sort((a, b) => (a.order !== b.order ? a.order - b.order : (last(a) < last(b) ? -1 : 1))));
  groups.sort((a, b) => (a.last !== b.last ? (a.last < b.last ? 1 : -1) : 0));
  return groups;
}
async function testHub(page, R) {
  const got = await page.evaluate(() => Array.from(document.querySelectorAll("#nb-hub .nb-group")).map((g) => ({
    title: (g.querySelector("h2") || {}).textContent || "",
    cards: Array.from(g.querySelectorAll("a.nb-card")).map((a) => (a.getAttribute("href") || "").replace(/^.*\//, "").replace(/\.html$/, ""))
  })));
  const exp = expectedHub();
  const nGot = got.reduce((a, g) => a + g.cards.length, 0);
  const nExp = exp.reduce((a, g) => a + g.pages.length, 0);
  if (nGot !== nExp) R.error(`в разделе «Из тетради» карточек ${nGot}, а в реестре notebook.js страниц ${nExp}`);
  const gotOrder = got.map((g) => g.title.trim()).join(" → ");
  const expOrder = exp.map((g) => g.title).join(" → ");
  if (gotOrder !== expOrder) R.error(`в разделе «Из тетради» группы идут так: ${gotOrder}; ожидалось (свежая тема сверху): ${expOrder}`);
  exp.forEach((g, i) => {
    const cards = (got[i] && got[i].cards) || [];
    const want = g.pages.map((p) => p.slug);
    if (cards.join(",") !== want.join(",")) R.error(`в разделе, группа «${g.title}»: карточки ${cards.join(", ")}; ожидалось по order: ${want.join(", ")}`);
  });
}

async function testLessonNav(page, R) {
  const idx = () => page.evaluate(() => Array.from(document.querySelectorAll("#content .lesson")).findIndex((l) => l.classList.contains("is-on")));
  const total = await page.locator("#content .lesson").count();
  if (total < 3) return;
  try {
    await page.evaluate(() => window.ESOLessons.show(0));
    await page.click("#go-next", { timeout: 4000 });
    if ((await idx()) !== 1) R.error("«Дальше» после пройденного теста не открыл урок 2");
    await page.click("#go-prev", { timeout: 4000 });
    if ((await idx()) !== 0) R.error("«Назад» не вернул к уроку 1");
    await page.locator("#dots button").nth(2).click({ timeout: 4000 });
    if ((await idx()) !== 2) R.error("кнопка-точка 3 не открыла урок 3");
    await page.evaluate(() => { location.hash = "#leccion-2"; });
    await page.waitForTimeout(150);
    if ((await idx()) !== 1) R.error("адрес #leccion-2 не открыл урок 2");
  } catch (e) {
    R.error("переход между уроками сломан: " + pwErr(e));
  }
}

/* Свайп: внутри рамки, которая листается вбок (широкая таблица и т.п.), урок не меняется;
   по обычному тексту свайп вправо по-прежнему возвращает к прошлому уроку. */
async function swipeAt(page, sel, dir) {
  return page.evaluate(({ sel, dir }) => {
    const el = document.querySelector(sel);
    if (!el) return { error: "нет элемента " + sel };
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    const y = r.top + Math.min(r.height / 2, 24);
    const x0 = r.left + r.width * (dir < 0 ? 0.85 : 0.15);
    const x1 = x0 + dir * Math.min(200, r.width * 0.7);
    const target = document.elementFromPoint(x0, y) || el;
    const fire = (type, x) => {
      const t = new Touch({ identifier: 7, target, clientX: x, clientY: y });
      const live = type === "touchend" ? [] : [t];
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: live, targetTouches: live, changedTouches: [t] }));
    };
    fire("touchstart", x0);
    fire("touchend", x1);
    return { idx: Array.from(document.querySelectorAll("#content .lesson")).findIndex((l) => l.classList.contains("is-on")) };
  }, { sel, dir });
}

async function testSwipe(page, R, lessonCount) {
  try {
    for (let i = 0; i < lessonCount; i++) {
      await showLesson(page, i);
      const n = await page.evaluate(() => {
        const lesson = document.querySelector("#content .lesson.is-on");
        let k = 0;
        lesson.querySelectorAll("*").forEach((el) => {
          const ox = getComputedStyle(el).overflowX;
          if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1 && el.getBoundingClientRect().height > 0) el.setAttribute("data-swipe-probe", String(k++));
        });
        return k;
      });
      for (let k = 0; k < n; k++) {
        const sel = `#content .lesson.is-on [data-swipe-probe="${k}"]`;
        const what = await page.evaluate((s) => { const el = document.querySelector(s); return el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(/\s+/)[0] : ""); }, sel);
        for (const dir of [-1, 1]) {
          const res = await swipeAt(page, sel, dir);
          if (res.error) { R.error(`урок ${i + 1}: свайп: ${res.error}`); break; }
          if (res.idx !== i) {
            R.error(`урок ${i + 1}: свайп ${dir < 0 ? "влево" : "вправо"} по ${what}, которая листается вбок, сменил урок (стал ${res.idx + 1})`);
            await showLesson(page, i);
            break;
          }
        }
        if (await page.locator("#content .lesson.is-on .gate").count()) R.error(`урок ${i + 1}: свайп по ${what} показал «Сначала ответь на вопросы»`);
      }
    }
    /* контроль: по обычному абзацу свайп вправо листает назад */
    if (lessonCount >= 2) {
      await showLesson(page, 1);
      const ok = await page.evaluate(() => {
        const p = Array.from(document.querySelectorAll("#content .lesson.is-on p")).find((x) => x.getBoundingClientRect().height > 0 && x.scrollWidth <= x.clientWidth + 1);
        if (!p) return false;
        p.setAttribute("data-swipe-plain", "1");
        return true;
      });
      if (ok) {
        const res = await swipeAt(page, '#content .lesson.is-on p[data-swipe-plain="1"]', 1);
        if (res.idx !== 0) R.error(`свайп вправо по тексту урока 2 не вернул к уроку 1 (открыт урок ${res.idx + 1})`);
      }
    }
  } catch (e) {
    R.error("проверка свайпа упала: " + pwErr(e));
  }
}

/* Отметка «прочитано» только прокруткой: свежий контекст, ничего не нажимаем.
   noIO — без IntersectionObserver (проверяет запасной обработчик scroll). */
async function testReadByScroll(browser, base, pagePath, device, theme, slug, R, noIO) {
  const label = noIO ? "«прочитано» прокруткой (без IntersectionObserver)" : "«прочитано» прокруткой";
  const ctx = await newContext(browser, device, theme);
  if (noIO) await ctx.addInitScript(() => { delete window.IntersectionObserver; });
  const page = await ctx.newPage();
  page.on("pageerror", (err) => R.error(`${label}: ошибка JS: ${short(err.message, 160)}`));
  const readNow = () => page.evaluate((s) => {
    try { return !!((JSON.parse(localStorage.getItem("eso-math-v1")) || {})["nb:" + s] || {}).read; } catch (e) { return false; }
  }, slug);
  try {
    await page.goto(new URL(pagePath, base).href, { waitUntil: "load", timeout: 20000 });
    await page.waitForTimeout(200);
    if (noIO && (await page.evaluate(() => "IntersectionObserver" in window))) R.warn(`${label}: не удалось убрать IntersectionObserver`);
    if (await readNow()) R.error(`${label}: страница отмечена прочитанной сразу при открытии, до прокрутки`);
    /* прыжок по оглавлению — не чтение: нажали чип «Тест», чуть полистали сам тест — «прочитано» не появляется */
    const chip = page.locator('.toc a[href="#proverka"]');
    if (!noIO && (await chip.count())) {
      await chip.first().click();
      await page.waitForTimeout(1200);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(400);
      if (await readNow()) R.error(`${label}: страница отмечена прочитанной после одного нажатия на чип «Тест» в оглавлении — так её не читали`);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.waitForTimeout(150);
    }
    /* листаем по экрану до «Проверь себя», как пальцем */
    await page.evaluate(async () => {
      const target = document.getElementById("proverka") || document.querySelector("main").lastElementChild;
      const goal = target.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.5;
      const step = Math.max(240, Math.round(window.innerHeight * 0.8));
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      for (let y = window.scrollY; y < goal;) {
        y = Math.min(goal, y + step);
        window.scrollTo({ top: y, behavior: "instant" });
        await frame();
        await frame();
      }
    });
    await page.waitForTimeout(250);
    if (!(await readNow())) {
      R.error(`${label}: долистал до «Проверь себя», ничего не нажимая, а страница не отмечена прочитанной`);
    } else {
      const ui = await page.evaluate(() => {
        const head = document.querySelector(".clase-head");
        const t = document.querySelector(".nb-toast");
        const tr = t ? t.getBoundingClientRect() : null;
        return {
          headVisible: head ? head.getBoundingClientRect().bottom > 0 : false,
          chip: !!document.querySelector(".clase-head .nb-read-chip, .clase-head .nb-read-badge"),
          toast: t ? { pe: getComputedStyle(t).pointerEvents, w: Math.round(tr.width), h: Math.round(tr.height), left: tr.left, right: tr.right } : null,
          vw: window.innerWidth
        };
      });
      if (ui.headVisible) {
        if (!ui.chip) R.error(`${label}: шапка видна, но в ней нет фишки «✓ Прочитано»`);
      } else if (!ui.toast) {
        R.error(`${label}: нет плашки «✓ Тема отмечена как прочитанная»`);
      } else {
        if (ui.toast.pe !== "none") R.error(`${label}: плашка .nb-toast перехватывает нажатия (pointer-events: ${ui.toast.pe}) — закрывает кнопки внизу`);
        if (ui.toast.left < 0 || ui.toast.right > ui.vw) R.error(`${label}: плашка .nb-toast вылезает за экран (${Math.round(ui.toast.left)}…${Math.round(ui.toast.right)}px)`);
        if (ui.toast.h > 60) R.warn(`${label}: плашка .nb-toast не в одну строку (${ui.toast.w}×${ui.toast.h}px)`);
      }
      await page.reload({ waitUntil: "load", timeout: 20000 });
      await page.waitForTimeout(150);
      const chip = await page.evaluate(() => {
        const c = document.querySelector(".clase-head .nb-read-chip, .clase-head .nb-read-badge");
        return c ? c.getBoundingClientRect().height : 0;
      });
      if (!chip) R.error(`${label}: после перезагрузки в шапке нет фишки «✓ Прочитано»`);
    }
  } catch (e) {
    R.error(`${label}: проверка упала: ${pwErr(e)}`);
  }
  await ctx.close();
}

/* ---------- Ссылки ---------- */

async function checkLinks(page, base, R) {
  const links = await page.$$eval("a[href]", (as) => as.map((a) => ({ href: a.getAttribute("href"), abs: a.href, text: a.textContent.replace(/\s+/g, " ").trim().slice(0, 40) })));
  const here = new URL(page.url());
  const baseUrl = new URL(base);
  for (const l of links) {
    if (!l.href || /^(mailto:|tel:|javascript:)/i.test(l.href)) continue;
    let u;
    try { u = new URL(l.abs); } catch (e) { R.error(`ссылка «${l.text}»: плохой адрес ${l.href}`); continue; }
    if (u.origin !== baseUrl.origin || !u.pathname.startsWith(baseUrl.pathname)) continue;
    if (/^https?:/i.test(l.href) || l.href.startsWith("/")) R.warn(`ссылка «${l.text}»: адрес ${l.href} не относительный`);
    const target = u.origin + u.pathname;
    const res = await fetchCached(target);
    if (!res.ok) { R.error(`ссылка «${l.text}» → ${l.href}: страницы нет (${res.status || res.error})`); continue; }
    if (!u.hash || u.hash === "#") continue;
    const id = decodeURIComponent(u.hash.slice(1));
    const m = id.match(/^leccion-(\d+)$/);
    if (m) {
      const n = (res.text.match(/<section[^>]*class="[^"]*\blesson\b/g) || []).length;
      const k = parseInt(m[1], 10);
      if (!n) R.error(`ссылка «${l.text}» → ${l.href}: на странице нет уроков`);
      else if (k < 1 || k > n) R.error(`ссылка «${l.text}» → ${l.href}: урока ${k} нет, всего уроков ${n}`);
      continue;
    }
    const samePage = target === here.origin + here.pathname;
    const exists = samePage
      ? await page.evaluate((x) => !!document.getElementById(x), id)
      : new RegExp(`id=["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`).test(res.text);
    if (!exists) R.error(`ссылка «${l.text}» → ${l.href}: нет якоря #${id}`);
  }
}

/* Ссылка на якорь внутри свёрнутого <details> (details.more): Chromium раскрывает блок сам, Safari — не всегда.
   На странице нужен свой код (notebook-page.js: ESONotebookPage.reveal). Без него — предупреждение.
   С ним — нажимаем ссылку с отменой перехода (так браузер сам ничего не раскроет) и ждём, что блок открылся. */
async function testDetailsAnchors(page, R) {
  const res = await page.evaluate(() => {
    const out = [];
    const has = !!(window.ESONotebookPage && typeof window.ESONotebookPage.reveal === "function");
    document.querySelectorAll('main a[href^="#"]').forEach((a) => {
      let id = "";
      try { id = decodeURIComponent(a.getAttribute("href").slice(1)); } catch (e) { return; }
      const t = id ? document.getElementById(id) : null;
      if (!t) return;
      const dets = [];
      for (let d = t.closest("details"); d; d = d.parentElement ? d.parentElement.closest("details") : null) if (!d.contains(a)) dets.push(d);
      if (!dets.length) return;
      const text = a.textContent.replace(/\s+/g, " ").trim().slice(0, 40);
      if (!has) { out.push({ kind: "nocode", text, href: a.getAttribute("href") }); return; }
      const was = dets.map((d) => d.open);
      dets.forEach((d) => { d.open = false; });
      const stop = (e) => e.preventDefault();
      window.addEventListener("click", stop);
      a.click();
      window.removeEventListener("click", stop);
      const ok = dets.every((d) => d.open);
      dets.forEach((d, k) => { d.open = was[k]; });
      if (!ok) out.push({ kind: "closed", text, href: a.getAttribute("href") });
    });
    return out;
  });
  res.forEach((r) => {
    if (r.kind === "nocode") R.warn(`ссылка «${r.text}» → ${r.href} ведёт внутрь свёрнутого <details>: в Safari блок может не раскрыться (нужен код, как ESONotebookPage.reveal в notebook-page.js)`);
    else R.error(`ссылка «${r.text}» → ${r.href}: по нажатию свёрнутый <details> с целью не раскрылся`);
  });
}

/* ---------- YouTube: существует ли видео ---------- */

async function oembed(id) {
  try {
    const url = "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id);
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (r.ok) { const j = await r.json(); return { status: r.status, title: j.title, channel: j.author_name }; }
    return { status: r.status };
  } catch (e) {
    return { status: 0, error: e.message };
  }
}

/* ---------- Прогон ---------- */

/* Плавная прокрутка и анимации — на phone-390 в первой теме (путь большинства телефонов), остальные прогоны — reduce. */
const withMotion = (device, theme) => !!device.motion && theme === themes[0];
async function newContext(browser, device, theme) {
  const ctx = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: DPR,
    isMobile: true,
    hasTouch: true,
    colorScheme: theme,
    reducedMotion: withMotion(device, theme) ? "no-preference" : "reduce",
    locale: "ru-RU"
  });
  /* сам плеер YouTube в тестах не грузим: только проверяем, что iframe создаётся */
  await ctx.route(/^https:\/\/www\.youtube-nocookie\.com\//, (route) => route.fulfill({
    status: 200, contentType: "text/html; charset=utf-8",
    body: "<!doctype html><title>stub</title><body style=\"margin:0;background:#000;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh\">YouTube (заглушка проверки)</body>"
  }));
  return ctx;
}

async function runTask(browser, base, task, videoIds) {
  const { device, theme, page: pagePath } = task;
  const R = {
    errors: [], warnings: [], labels: {},
    error(m) { if (!this.errors.includes(m)) this.errors.push(m); },
    warn(m) { if (!this.warnings.includes(m)) this.warnings.push(m); },
    label(map) { Object.entries(map || {}).forEach(([k, px]) => { this.labels[k] = Math.min(this.labels[k] || 99, px); }); }
  };
  const t0 = Date.now();
  const lessonWarns = new Map();
  let nLessons = 0;
  let lessonSub = "";
  const ranges = (ls) => {
    const out = [];
    for (let i = 0; i < ls.length; i++) {
      let j = i;
      while (j + 1 < ls.length && ls[j + 1] === ls[j] + 1) j += 1;
      out.push(j > i ? ls[i] + "–" + ls[j] : String(ls[i]));
      i = j;
    }
    return out.join(", ");
  };
  const flushLessonWarns = () => {
    lessonWarns.forEach((set, m) => {
      const ls = [...set].sort((a, b) => a - b);
      const where = nLessons > 1 && ls.length === nLessons ? "во всех уроках: " : ls.length > 1 ? "уроки " + ranges(ls) + ": " : "урок " + ls[0] + ": ";
      R.warn(lessonSub + where + m);
    });
    lessonWarns.clear();
  };
  const ctx = await newContext(browser, device, theme);
  const page = await ctx.newPage();
  const baseUrl = new URL(base);
  const own = (url) => { try { const u = new URL(url); return u.origin === baseUrl.origin && u.pathname.startsWith(baseUrl.pathname); } catch (e) { return false; } };
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const loc = (msg.location() && msg.location().url) || "";
    const text = short(msg.text(), 200);
    if (!loc || own(loc)) R.error("консоль: " + text);
    else R.warn("консоль (внешний ресурс " + new URL(loc).host + "): " + text);
  });
  page.on("pageerror", (err) => R.error("ошибка JS: " + short(err.message, 200)));
  page.on("requestfailed", (req) => {
    const url = req.url();
    const why = (req.failure() && req.failure().errorText) || "";
    if (own(url)) R.error(`не загрузилось: ${url.replace(base, "")} (${why})`);
    else R.warn(`внешний ресурс не загрузился: ${short(url, 90)} (${why})`);
  });
  page.on("response", (res) => {
    if (res.status() < 400) return;
    const url = res.url();
    if (own(url)) { if (!/\/favicon\.ico$/.test(url)) R.error(`ответ ${res.status()}: ${url.replace(base, "")}`); }
    else R.warn(`внешний ресурс ответил ${res.status()}: ${short(url, 90)}`);
  });

  let shot = null;
  try {
    const resp = await page.goto(new URL(pagePath, base).href, { waitUntil: "load", timeout: 20000 });
    if (!resp || !resp.ok()) {
      R.error(`страница не открылась (${resp ? resp.status() : "нет ответа"})`);
      await ctx.close();
      return { page: pagePath, device: device.id, theme, errors: R.errors, warnings: R.warnings, labels: R.labels, screenshot: null, ms: Date.now() - t0 };
    }
    await page.waitForTimeout(250);
    const kind = await page.evaluate(() => ({ page: document.body.dataset.page || "", topic: document.body.dataset.topic || "", notebook: document.body.dataset.notebook || "" }));
    const behave = theme === themes[0] && !device.layoutOnly;
    const probeOpts = { w: device.width, strictSvg: kind.page === "clase", dark: theme === "dark" };
    const sub = device.layoutOnly ? device.id + ": " : "";

    /* другой шрифт (как Roboto на Android): раскладка не должна зависеть от Avenir Next */
    if (device.font) {
      await page.addStyleTag({ content: `:root, body, button, input, svg, svg text { font-family: ${device.font} !important; }` });
      await page.waitForTimeout(150);
    }

    /* контракт и раскладка */
    if (kind.page === "clase" && !device.layoutOnly) {
      const c = await page.evaluate(claseContractProbe);
      c.errors.forEach((m) => R.error(m));
      c.warnings.forEach((m) => R.warn(m));
    }
    /* первый экран на телефоне: текст урока (первый абзац #urok после h2) виден без прокрутки */
    if (kind.page === "clase" && (device.id === "phone-360" || device.id === "phone-390")) {
      const fs1 = await page.evaluate(() => {
        if (document.getAnimations) document.getAnimations().forEach((a) => { try { a.finish(); } catch (e) { /* бесконечные анимации */ } });
        const h2 = document.querySelector("#urok > h2");
        if (!h2) return null;
        const p = Array.from(document.querySelectorAll("#urok p")).find((x) => (h2.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) && x.getBoundingClientRect().height > 0);
        if (!p) return null;
        const head = document.querySelector(".clase-head");
        return { top: p.getBoundingClientRect().top + window.scrollY, h: window.innerHeight, head: head ? head.getBoundingClientRect().height : 0 };
      });
      if (fs1 && fs1.top >= fs1.h) R.warn(`первый экран: текст урока (первый абзац #urok) начинается на ${Math.round(fs1.top)}px при высоте экрана ${fs1.h}px — без прокрутки его не видно (шапка .clase-head ${Math.round(fs1.head)}px)`);
    }
    const lessonCount = kind.page === "topic" ? await page.locator("#content .lesson").count() : 0;
    const startLesson = kind.page === "topic" ? await page.evaluate(() => Array.from(document.querySelectorAll("#content .lesson")).findIndex((l) => l.classList.contains("is-on"))) : -1;
    nLessons = lessonCount;
    lessonSub = sub;
    /* предупреждения уроков копим и в конце склеиваем одинаковые: «уроки 1–3, 5: …», «во всех уроках: …» */
    const probe = async (prefix, lesson) => {
      const l = await page.evaluate(layoutProbe, probeOpts);
      l.errors.forEach((m) => R.error(sub + prefix + m));
      l.warnings.forEach((m) => {
        if (!lesson) { R.warn(sub + prefix + m); return; }
        if (!lessonWarns.has(m)) lessonWarns.set(m, new Set());
        lessonWarns.get(m).add(lesson);
      });
      R.label(l.labels);
    };
    if (lessonCount) {
      for (let i = 0; i < lessonCount; i++) {
        await showLesson(page, i);
        await probe(`урок ${i + 1}: `, i + 1);
      }
      await showLesson(page, Math.max(0, startLesson));
    } else {
      await probe("");
    }

    /* телефон боком: липкие верхняя панель и оглавление не должны съедать экран */
    if (device.claseOnly) {
      const cov = await page.evaluate(async () => {
        window.scrollTo({ top: Math.min(1500, document.documentElement.scrollHeight), behavior: "instant" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        let bottom = 0;
        document.querySelectorAll(".topbar, .toc").forEach((el) => {
          const cs = getComputedStyle(el);
          if (cs.position !== "sticky" && cs.position !== "fixed") return;
          const r = el.getBoundingClientRect();
          if (r.top <= 1 && r.bottom > 0) bottom = Math.max(bottom, r.bottom);
        });
        window.scrollTo({ top: 0, behavior: "instant" });
        return { bottom, h: window.innerHeight };
      });
      if (cov.bottom / cov.h > 0.25) R.error(`${sub}липкие панели сверху занимают ${Math.round((cov.bottom / cov.h) * 100)}% экрана (${Math.round(cov.bottom)} из ${cov.h}px) — под текст мало места`);
    }

    /* скриншот — до нажатий, в исходном виде */
    const shotDir = path.join(SHOTS_DIR, `${device.id}-${theme}`);
    if (SHOTS) {
      await page.evaluate(() => document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = "eager"; }));
      await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete), null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(150);
      fs.mkdirSync(shotDir, { recursive: true });
      shot = path.join(shotDir, pageName(pagePath) + ".png");
      await page.screenshot({ path: shot, fullPage: true });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    }

    if (!device.layoutOnly) await checkLinks(page, base, R);

    if (behave) {
      await testMenu(page, R, device, kind);
      if (kind.page === "home") await testHome(page, R);
      if (kind.page === "clase-hub") await testHub(page, R);
      const ctxInfo = { notebook: kind.page === "clase" ? kind.notebook : "", topic: kind.topic };
      /* на первом устройстве (phone-360) во всех вопросах открываем «Подсказку» и решение вместо верного ответа —
         как ученик, который застрял (раскладку подсказок и решений видно везде); механику answer проверяют
         остальные устройства */
      const first = devices.length > 1 && device.id === devices[0].id;
      const checkOpts = { realSolution: first, allStuck: first };
      await testDetailsAnchors(page, R);
      const openDetails = () => page.evaluate(() => document.querySelectorAll("main details").forEach((d) => { d.open = true; }));
      if (lessonCount) {
        for (let i = 0; i < lessonCount; i++) {
          await showLesson(page, i);
          await testSteps(page, "#content .lesson.is-on", R);
          await testChecks(page, "#content .lesson.is-on", R, ctxInfo, `урок ${i + 1}, `, checkOpts);
          /* раскладка ещё раз — с открытыми шагами, подсказками и решениями */
          await openDetails();
          await probe(`урок ${i + 1}: `, i + 1);
        }
        await testLessonNav(page, R);
        await testSwipe(page, R, lessonCount);
      } else {
        await testSteps(page, "main", R);
        await testChecks(page, "main", R, ctxInfo, "", checkOpts);
        /* раскладка ещё раз — всё открыто: шаги, решения тестов, «Для родителей» */
        await openDetails();
        await probe("");
        if (SHOTS) {
          await page.screenshot({ path: path.join(shotDir, pageName(pagePath) + "--open.png"), fullPage: true });
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        }
      }
      if (kind.page === "clase") {
        await testToc(page, R);
        (await testVideos(page, R)).forEach((v) => {
          if (!v.id) return;
          if (!videoIds.has(v.id)) videoIds.set(v.id, { pages: new Set(), title: v.title, channel: v.channel });
          videoIds.get(v.id).pages.add(pagePath);
        });
        /* отметка «прочитано» только прокруткой — в свежем контексте: здесь тест уже пройден и read всегда true */
        if (kind.notebook) {
          await testReadByScroll(browser, base, pagePath, device, theme, kind.notebook, R, false);
          await testReadByScroll(browser, base, pagePath, device, theme, kind.notebook, R, true);
        }
      }
    }
  } catch (e) {
    R.error("проверка упала: " + pwErr(e));
  }
  flushLessonWarns();
  await ctx.close();
  return { page: pagePath, device: device.id, theme, errors: R.errors, warnings: R.warnings, labels: R.labels, screenshot: shot ? path.relative(ROOT, shot) : null, ms: Date.now() - t0 };
}

async function main() {
  const t0 = Date.now();
  let server = null;
  let base = args.base ? String(args.base) : null;
  if (base && !base.endsWith("/")) base += "/";
  if (!base) {
    server = await startServer();
    base = `http://127.0.0.1:${server.address().port}/`;
  }
  for (const p of pages) {
    if (!base.startsWith("http://127.0.0.1")) break;
    if (!fs.existsSync(path.join(ROOT, p))) globalIssues.errors.push(`${p}: файла нет`);
  }
  const launch = args.chrome ? { channel: "chrome" } : {};
  let browser;
  try {
    browser = await chromium.launch(launch);
  } catch (e) {
    console.error("Не удалось запустить браузер: " + e.message + "\nСкачайте его один раз: (cd tools && npx playwright install chromium)\nили запустите с --chrome (системный Google Chrome).");
    process.exit(2);
  }
  const pwVersion = require("playwright/package.json").version;
  const tasks = [];
  for (const theme of themes) for (const device of devices) for (const page of pages) tasks.push({ device, theme, page });
  for (const device of extraDevices) {
    if (device.temasOnly) {
      /* старые темы, которых нет в основном прогоне, — только в прогоне по умолчанию */
      if (!args.pages && !args.all) listHtml("temas").filter((p) => !pages.includes(p)).forEach((page) => tasks.push({ device, theme: themes[0], page }));
      continue;
    }
    for (const page of pages) {
      if (device.claseOnly && !(page.startsWith("clase/") && page !== "clase/index.html")) continue;
      tasks.push({ device, theme: themes[0], page });
    }
  }
  const results = new Array(tasks.length);
  const videoIds = new Map();
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await runTask(browser, base, tasks[i], videoIds);
      process.stdout.write(results[i].errors.length ? "x" : ".");
    }
  }
  await Promise.all(Array.from({ length: Math.min(JOBS, tasks.length) }, worker));
  process.stdout.write("\n");
  const browserVersion = browser.version();
  await browser.close();
  if (server) server.close();

  /* видео: существуют ли и можно ли встроить */
  const videos = [];
  if (!args["no-oembed"]) {
    for (const [id, meta] of videoIds) {
      if (!/^[A-Za-z0-9_-]{11}$/.test(id) || /^X{11}$/.test(id)) continue;
      const o = await oembed(id);
      videos.push({ id, pages: [...meta.pages], dataTitle: meta.title, dataChannel: meta.channel, ...o });
      if (o.status === 200) {
        /* название и канал на странице — как на YouTube (без учёта пробелов, знаков и регистра) */
        const normT = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, "");
        const where = [...meta.pages].join(", ");
        if (normT(o.title) !== normT(meta.title)) globalIssues.warnings.push(`видео ${id} (${where}): data-title «${meta.title || ""}» не совпадает с названием на YouTube «${o.title}»`);
        if (normT(o.channel) !== normT(meta.channel)) globalIssues.warnings.push(`видео ${id} (${where}): data-channel «${meta.channel || ""}» не совпадает с каналом на YouTube «${o.channel}»`);
        continue;
      }
      if (o.status === 401 || o.status === 403) globalIssues.errors.push(`видео ${id}: владелец запретил встраивание или видео закрыто (oEmbed ${o.status})`);
      else if (o.status === 404 || o.status === 400) globalIssues.errors.push(`видео ${id}: на YouTube такого видео нет (oEmbed ${o.status})`);
      else globalIssues.warnings.push(`видео ${id}: не удалось проверить на YouTube (${o.status || o.error})`);
    }
  }

  /* сводка: одинаковые сообщения по устройствам — одной строкой */
  /* «все устройства» — сообщение есть во всех основных прогонах страницы (5 устройств × темы) */
  const combos = devices.length * themes.length;
  /* одно и то же сообщение на тех же устройствах на трёх и больше страницах (меню, общий CSS) — одной строкой */
  function group(kind) {
    const map = new Map();
    results.forEach((r) => r[kind].forEach((m) => {
      const key = r.page + "\u0000" + m;
      if (!map.has(key)) map.set(key, { page: r.page, msg: m, where: [] });
      map.get(key).where.push(`${r.device}/${r.theme}`);
    }));
    const byMsg = new Map();
    map.forEach((g) => {
      const key = g.msg + "\u0000" + g.where.join(",");
      if (!byMsg.has(key)) byMsg.set(key, []);
      byMsg.get(key).push(g);
    });
    const out = [];
    byMsg.forEach((gs) => {
      if (gs.length < 3) { out.push(...gs); return; }
      const names = gs.map((g) => g.page);
      out.push({ page: `${names.length} стр. (${names.slice(0, 3).join(", ")}, …)`, pages: names, msg: gs[0].msg, where: gs[0].where });
    });
    return out;
  }
  const errs = group("errors");
  const warns = group("warnings");
  /* метки из белого списка мелкого текста: самый мелкий размер и на каких страницах */
  const labelMap = new Map();
  results.forEach((r) => Object.entries(r.labels || {}).forEach(([k, px]) => {
    if (!labelMap.has(k)) labelMap.set(k, { px, pages: new Set() });
    const e = labelMap.get(k);
    e.px = Math.min(e.px, px);
    e.pages.add(r.page);
  }));
  const smallLabels = [...labelMap].map(([label, e]) => ({ label, minPx: e.px, pages: [...e.pages] }));
  const fmt = (g) => `  ${g.page} — ${g.msg}  [${g.where.length === combos ? "все устройства" : g.where.join(", ")}]`;
  const report = {
    date: new Date().toISOString(),
    base,
    playwright: pwVersion,
    browser: (args.chrome ? "Google Chrome " : "Chromium ") + browserVersion,
    devices: devices.concat(extraDevices.filter((d) => tasks.some((t) => t.device === d))).map((d) => `${d.id} ${d.width}×${d.height}${d.layoutOnly ? " (только раскладка)" : ""}${withMotion(d, themes[0]) ? " (плавная прокрутка)" : ""}`),
    themes,
    pages,
    global: globalIssues,
    videos,
    smallLabels,
    summary: { errors: errs.length + globalIssues.errors.length, warnings: warns.length + globalIssues.warnings.length, runs: tasks.length, seconds: Math.round((Date.now() - t0) / 1000) },
    errors: errs,
    warnings: warns,
    results
  };
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));

  const extraRuns = tasks.length - pages.length * devices.length * themes.length;
  const extraUsed = extraDevices.filter((d) => tasks.some((t) => t.device === d)).map((d) => d.id);
  console.log(`check-site: ${pages.length} стр. × ${devices.length} устр. × ${themes.length} темы${extraRuns ? " + " + extraRuns + " «только раскладка» (" + extraUsed.join(", ") + ")" : ""} = ${tasks.length} прогонов за ${report.summary.seconds} с`);
  console.log(`Сайт: ${base}${server ? " (локальный сервер, корень " + ROOT + ")" : ""}`);
  console.log(`Браузер: ${report.browser}, playwright ${pwVersion}`);
  if (videos.length) {
    console.log("Видео:");
    videos.forEach((v) => console.log(`  ${v.id} (${v.pages.join(", ")}): ${v.status === 200 ? "на YouTube — «" + v.title + "», " + v.channel : "статус " + (v.status || v.error)}; на странице — «${v.dataTitle || ""}», ${v.dataChannel || ""}`));
  }
  const gE = globalIssues.errors.map((m) => "  " + m);
  const gW = globalIssues.warnings.map((m) => "  " + m);
  if (gE.length || errs.length) {
    console.log(`\nОШИБКИ (${gE.length + errs.length}):`);
    gE.forEach((l) => console.log(l));
    errs.forEach((g) => console.log(fmt(g)));
  }
  if (gW.length || warns.length) {
    console.log(`\nПредупреждения (${gW.length + warns.length}):`);
    gW.forEach((l) => console.log(l));
    warns.forEach((g) => console.log(fmt(g)));
  }
  if (smallLabels.length) {
    console.log("\nМелкий текст по белому списку (не ошибка, для сведения):");
    smallLabels.forEach((l) => console.log(`  ${l.label}: от ${l.minPx}px (${l.pages.length} стр.)`));
  }
  console.log("\nТесты: проверена механика (ответ из answer принимается, неверный даёт «Пока не то»). Правильность самих ответов не доказана — только «эвристика ответа» в предупреждениях.");
  console.log(`\nСкриншоты: ${SHOTS ? path.relative(ROOT, SHOTS_DIR) + "/<устройство>-<тема>/<страница>.png" : "выключены"}`);
  console.log(`Отчёт: ${path.relative(ROOT, REPORT)}`);
  const nE = report.summary.errors;
  console.log(nE ? `ИТОГ: ошибок ${nE}, предупреждений ${report.summary.warnings}` : `ИТОГ: ошибок нет, предупреждений ${report.summary.warnings}`);
  process.exit(nE ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
