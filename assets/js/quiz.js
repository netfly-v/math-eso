(function () {
  function parseNum(raw) {
    if (raw == null) return null;
    let s = String(raw).trim().toLowerCase();
    s = s.replace(/\s+/g, "");
    s = s.replace(/[−–—]/g, "-");
    s = s.replace(/,/g, ".");
    s = s.replace(/²/g, "2").replace(/³/g, "3");
    /* Единицы в конце ответа отбрасываем. Длинные — раньше коротких (иначе от «cm3» отрежется только «3»…);
       «g/cm3» — раньше, чем «/» станет знаком дроби. */
    s = s.replace(/(g\/cm3|kg\/m3|kg\/dm3|g\/ml|kg\/l|г\/см3|кг\/м3|cm2|mm2|km2|dm2|m2|см2|мм2|дм2|м2|cm3|mm3|dm3|m3|см3|мм3|дм3|м3|litros|litro|litres|litre|литров|литра|литр|ml|мл|cm|mm|dm|km|kg|см|мм|дм|км|кг|grados|grado|euros|euro|€|%|º|°|m|g|l|м|г|л)$/i, "");
    s = s.replace(/^\+/, "");
    s = s.replace(/:/g, "/");
    if (!s) return null;
    const frac = s.match(/^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
    if (frac) {
      const d = parseFloat(frac[2]);
      if (!d) return null;
      return parseFloat(frac[1]) / d;
    }
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  }

  function norm(s) {
    return String(s).trim().toLowerCase().replace(/\s+/g, "").replace(/,/g, ".").replace(/[−–—]/g, "-");
  }

  function matches(user, item) {
    const answers = Array.isArray(item.answer) ? item.answer : [item.answer];
    const tol = item.tolerance == null ? 1e-6 : item.tolerance;
    const u = parseNum(user);
    for (let i = 0; i < answers.length; i++) {
      if (norm(user) === norm(answers[i])) return true;
      const n = parseNum(answers[i]);
      if (u != null && n != null && Math.abs(u - n) <= tol + 1e-9) return true;
    }
    return false;
  }

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  /* ---------- Дроби «этажами» в тестах раздела «Из тетради» ----------
     Только на страницах clase/ (body[data-page="clase"]): в тексте вопроса, вариантах, подсказке и решении
     «3/4» рисуется как на странице — <span class="frac">, а выражение с дробями склеивается в <span class="nw">
     по тем же правилам, что tools/nw-math.mjs: короткое — целиком, длинная цепочка — звеньями по «=».
     Буквенные дроби с числом внизу (n/2, 2d/3) — тоже «этажами», буква в <var>, как на странице.
     Не трогаем: текст внутри <code> (так пишем, как вводить ответ: <code>3/2</code>), единицы
     (g/cm³, km/h: внизу буквы), даты 16/10/2026, десятичные 1,5/2. Поле ввода и сравнение ответов не меняются.
     Неразрывные пробелы (как tools/nw-math.mjs) — на всех страницах, и в temas/ тоже: между операндами вокруг
     знака «3 · 3», «18 : 3», «4x + x», «a − (a − 7)» и между числом и единицей «5 cm», «0,92 g», «25 %».
     У «=» пробелы обычные: длинная цепочка переносится только там.
     Без lookbehind в регулярках: старый Safari на iPad их не понимает. */
  const NB_MATH = !!document.body && document.body.dataset.page === "clase";
  const WORD = /[0-9A-Za-zÀ-ɏЀ-ӿ]/;
  const DIGIT = /[0-9]/;
  const FRAC_Y = /(\d*[a-z]|\d+|\?)\/(\d+|\?)/y;
  const GLUE_UNIT = /(\d) (?=(?:cm|dm|mm|km|kg|ml|m|g|l)[²³]?(?![A-Za-zÀ-ɏЀ-ӿ])|%|€)/g;
  /* Знак между операндами: «3 · 3», «4x + x», «a − (a − 7)», «2 · (−3)», «x² + 1». Операнд слева — цифра,
     степень ²³⁴…, «)», π или короткое латинское слово (до 3 букв: x, ab, cm); справа — цифра, «(», «−», π
     или такое же короткое слово. Длинные слова («BALANZA 1 · BALANZA 2») не склеиваем. Те же правила —
     в tools/nw-math.mjs и в проверке разрывов tools/check-site.mjs. */
  const GLUE_SIGNS = "·:×+−";
  const GLUE_SUP = "¹²³⁰⁴⁵⁶⁷⁸⁹";
  const LAT = /[A-Za-z]/;
  const ANY_LETTER = /[A-Za-zÀ-ÖØ-öø-ɏЀ-ӿ]/;
  function shortWord(s, j, dir) {
    let k = j;
    while (k >= 0 && k < s.length && LAT.test(s[k])) k += dir;
    return Math.abs(k - j) <= 3 && !ANY_LETTER.test(s[k] || "");
  }
  function opndLeft(s, j) {
    const c = s[j] || "";
    if (!c) return false;
    if (/[0-9)π]/.test(c) || GLUE_SUP.indexOf(c) >= 0) return true;
    return LAT.test(c) && shortWord(s, j, -1);
  }
  function opndRight(s, j) {
    const c = s[j] || "";
    if (!c) return false;
    if (/[0-9(−π]/.test(c)) return true;
    return LAT.test(c) && shortWord(s, j, 1);
  }
  function glueOps(s) {
    if (!/[·:×+−]/.test(s)) return s;
    const a = s.split("");
    for (let i = 2; i < s.length - 2; i++) {
      if (GLUE_SIGNS.indexOf(s[i]) < 0) continue;
      if (!/[ \u00a0]/.test(s[i - 1]) || !/[ \u00a0]/.test(s[i + 1])) continue;
      if (opndLeft(s, i - 2) && opndRight(s, i + 2)) { a[i - 1] = "\u00a0"; a[i + 1] = "\u00a0"; }
    }
    return a.join("");
  }
  function glue(s) {
    return glueOps(s).replace(GLUE_UNIT, "$1\u00a0");
  }
  const NUM_Y = /\d+(?:[.,]\d+)*[²³]?/y;
  const UNIT_Y = /\s?(?:%|€|cm³|dm³|m³|cm²|m²|km|cm|dm|mm|kg|ml|m|g|l)/y;
  const OP_Y = /\s*([+−·×=])\s*|\s+([:\-–?])\s+/y;
  const ENDP_Y = /[.,;:!?»]*/y;
  const NW_LIMIT = 16;
  const NW_MAX = 28;

  function at(re, s, i) {
    re.lastIndex = i;
    return re.exec(s);
  }
  /* слева и справа от числа или дроби — не буква, не цифра и не «/» (иначе это n/2, g/cm³ или дата) */
  function freeLeft(s, i) {
    const a = s[i - 1] || "";
    return !(WORD.test(a) || a === "/" || ((a === "." || a === ",") && DIGIT.test(s[i - 2] || "")));
  }
  function freeRight(s, j) {
    const b = s[j] || "";
    return !(WORD.test(b) || b === "/" || ((b === "." || b === ",") && DIGIT.test(s[j + 1] || "")));
  }
  function coreAt(s, i) {
    if (!freeLeft(s, i)) return null;
    let m = at(FRAC_Y, s, i);
    if (m && !(m[1] === "?" && m[2] === "?") && freeRight(s, i + m[0].length)) {
      return { end: i + m[0].length, n: m[1], d: m[2], w: Math.max(m[1].length, m[2].length) + 1 };
    }
    m = at(NUM_Y, s, i);
    if (m) {
      let end = i + m[0].length;
      const u = at(UNIT_Y, s, end);
      if (u && freeRight(s, end + u[0].length)) end += u[0].length;
      return freeRight(s, end) ? { end: end, text: s.slice(i, end), w: end - i } : null;
    }
    if (/[A-Za-z]/.test(s[i] || "") && freeRight(s, i + 1)) return { end: i + 1, text: s[i], w: 1 };
    if (s[i] === "?" || s[i] === "…") return { end: i + 1, text: s[i], w: 1 };
    return null;
  }
  function opndAt(s, i) {
    let j = i;
    while (s[j] === "«" || s[j] === "(") j++;
    const core = coreAt(s, j);
    if (!core) return null;
    let k = core.end;
    while (s[k] === ")") k++;
    return { kind: "opnd", pre: s.slice(i, j), core: core, suf: s.slice(core.end, k), end: k, w: core.w + (j - i) + (k - core.end) };
  }
  /* выражение: операнд (знак операнд)* и знаки препинания вплотную в конце */
  function runAt(s, i) {
    const first = opndAt(s, i);
    if (!first) return null;
    const items = [first];
    let pos = first.end;
    for (;;) {
      const o = at(OP_Y, s, pos);
      if (!o || !o[0]) break;
      const next = opndAt(s, pos + o[0].length);
      if (!next) break;
      items.push({ kind: "op", text: o[0], sign: o[1] || o[2], w: 2 });
      items.push(next);
      pos = next.end;
    }
    const e = at(ENDP_Y, s, pos);
    const endp = e ? e[0] : "";
    return { items: items, endp: endp, end: pos + endp.length };
  }
  /* «2d» → 2<var>d</var>, число — как есть */
  function fracPart(cls, s) {
    const p = el("span", cls);
    const m = /^(\d*)([a-z])$/.exec(s);
    if (!m) { p.textContent = s; return p; }
    if (m[1]) p.appendChild(document.createTextNode(m[1]));
    p.appendChild(document.createElement("var")).textContent = m[2];
    return p;
  }
  function fracEl(n, d) {
    const f = el("span", "frac");
    f.appendChild(fracPart("n", n));
    f.appendChild(fracPart("d", d));
    return f;
  }
  function itemNodes(it) {
    if (it.kind === "op") return [document.createTextNode(it.text)];
    const out = [];
    if (it.pre) out.push(document.createTextNode(it.pre));
    out.push(it.core.n != null ? fracEl(it.core.n, it.core.d) : document.createTextNode(it.core.text));
    if (it.suf) out.push(document.createTextNode(it.suf));
    return out;
  }
  function nwOf(items, lead, tail) {
    const nw = el("span", "nw");
    if (lead) nw.appendChild(document.createTextNode(lead));
    items.forEach(function (it) { itemNodes(it).forEach(function (n) { nw.appendChild(n); }); });
    if (tail) nw.appendChild(document.createTextNode(tail));
    return nw;
  }
  function plainOf(items, tail) {
    const out = [];
    items.forEach(function (it) { out.push.apply(out, itemNodes(it)); });
    if (tail) out.push(document.createTextNode(tail));
    return out;
  }
  function renderRun(run) {
    const items = run.items;
    const opnds = items.filter(function (it) { return it.kind === "opnd"; });
    const ops = items.filter(function (it) { return it.kind === "op"; });
    const last = opnds[opnds.length - 1];
    const glued = opnds.some(function (it) { return it.core.n != null && (it.pre || it.suf); }) || (run.endp && last.core.n != null);
    if (!ops.length && !glued) return plainOf(items, run.endp);
    const width = function (list) { return list.reduce(function (a, it) { return a + it.w; }, 0); };
    const total = width(items);
    if (total <= NW_LIMIT || !ops.some(function (o) { return o.sign === "="; })) {
      return total <= NW_MAX ? [nwOf(items, "", run.endp)] : plainOf(items, run.endp);
    }
    /* звенья по «=»; соседние короткие звенья склеиваем, пока помещаются в NW_LIMIT */
    const links = [[]];
    items.forEach(function (it) {
      if (it.kind === "op" && it.sign === "=") links.push([]);
      links[links.length - 1].push(it);
    });
    const groups = [];
    links.forEach(function (link) {
      const g = groups[groups.length - 1];
      if (g && g.w + width(link) <= NW_LIMIT) { g.items = g.items.concat(link); g.w += width(link); }
      else groups.push({ items: link.slice(), w: width(link) });
    });
    const out = [];
    groups.forEach(function (g, k) {
      let lead = "";
      let list = g.items;
      if (k > 0) {
        /* перенос — только перед «=»: пробел до «=» снаружи, сам «=» — в начале звена */
        const eq = list[0].text;
        out.push(document.createTextNode(" "));
        lead = eq.slice(eq.indexOf("="));
        list = list.slice(1);
      }
      const tail = k === groups.length - 1 ? run.endp : "";
      if (g.w > NW_MAX) {
        if (lead) out.push(document.createTextNode(lead));
        out.push.apply(out, plainOf(list, tail));
      } else {
        out.push(nwOf(list, lead, tail));
      }
    });
    return out;
  }
  function mathNodes(s) {
    if (!/[\d?a-z]\/[\d?]/.test(s)) return null;
    const out = [];
    let text = "";
    let found = false;
    let i = 0;
    while (i < s.length) {
      const run = freeLeft(s, i) || s[i] === "«" || s[i] === "(" ? runAt(s, i) : null;
      if (run && run.end > i) {
        const hasFrac = run.items.some(function (it) { return it.kind === "opnd" && it.core.n != null; });
        if (hasFrac) {
          if (text) out.push(document.createTextNode(text));
          text = "";
          out.push.apply(out, renderRun(run));
          found = true;
        } else {
          text += s.slice(i, run.end);
        }
        i = run.end;
        continue;
      }
      text += s[i];
      i += 1;
    }
    if (!found) return null;
    if (text) out.push(document.createTextNode(text));
    return out;
  }
  /* ---------- Одночлены в тестах раздела «Из тетради» ----------
     В вариантах «6a⁶b³ / 8a⁵b³ / 8a⁶b³» различается только показатель, а ⁴–⁹ в Avenir Next нарисованы другим
     шрифтом и мелко. Поэтому в одночлене степень — <sup class="exp"> из обычных цифр, а буквы — <var>, как в тексте
     страницы (буквы — только если сама страница пишет их в <var>). Одночлен: число впереди (необязательно) и до
     3 латинских букв, у каждой может быть степень: 6a⁶b³, x², 2ab, m⁴n²p. Буквы без числа и степени — одночлен,
     только если рядом знак (x + 3, (a − 7)) или это одна буква в русской фразе («перед x в ответе»).
     Не трогаем: слова и испанские фразы («opera y simplifica», «el doble de n»), единицы (5 cm³), «c)» в начале
     пункта, буквы в кавычках «de», текст в <code>, дроби и готовые <var>. */
  const MONO_RUN = /[0-9A-Za-z⁰¹²³⁴⁵⁶⁷⁸⁹]+/g;
  const MONO = /^(\d*)((?:[A-Za-z][⁰¹²³⁴⁵⁶⁷⁸⁹]*){1,3})$/;
  const MONO_UNIT = /^(?:cm|dm|mm|km|kg|ml|cl|m|g|l|h|s)[²³]?$/;
  const SUP_DIGIT = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9" };
  const MONO_OP = /[+−·:×=]/;
  const PAGE_VAR = NB_MATH && !!document.querySelector("main var");
  function nearChar(s, i, dir) {
    let k = i;
    while (k >= 0 && k < s.length && /[ \u00a0]/.test(s[k])) k += dir;
    return s[k] || "";
  }
  /* соседнее слово (через пробелы и знаки препинания) — испанское или валенсийское: от 4 латинских букв
     (menos, veces), с ударением (más) или короткое служебное (de, el, un). Тогда буква рядом — часть фразы
     «el doble de n», «opera y simplifica». Соседние «my», «mx» — это одночлены, не слова. */
  const ES_WORDS = /^(?:de|del|el|la|las|los|lo|en|es|un|una|al|con|por|que|se|su|més)$/i;
  const LATIN_LETTER = /[A-Za-zÀ-ÖØ-öø-ɏ]/;
  function spanishNear(s, i, dir) {
    let k = i;
    while (k >= 0 && k < s.length && /[ \u00a0,.;:!?«»"()]/.test(s[k])) k += dir;
    let w = "";
    while (k >= 0 && k < s.length && ANY_LETTER.test(s[k])) {
      if (!LATIN_LETTER.test(s[k])) return false;
      w = dir < 0 ? s[k] + w : w + s[k];
      k += dir;
    }
    return !!w && (w.length >= 4 || /[^A-Za-z]/.test(w) || ES_WORDS.test(w));
  }
  /* скобка перед позицией i ещё не закрыта: «(x · x · x)» — это выражение, а не пункт «c)» */
  function inParens(s, i) {
    let d = 0;
    for (let k = 0; k < i; k++) {
      if (s[k] === "(") d += 1;
      else if (s[k] === ")" && d > 0) d -= 1;
    }
    return d > 0;
  }
  function isMono(s, a, z, m) {
    const before = s[a - 1] || "";
    const after = s[z] || "";
    if (ANY_LETTER.test(before) || ANY_LETTER.test(after) || /[\/'’]/.test(before) || /[\/'’]/.test(after)) return false;
    const letters = m[2].replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, "");
    const hasSup = letters.length !== m[2].length;
    if (!m[1] && MONO_UNIT.test(m[2]) && /[0-9]/.test(nearChar(s, a - 1, -1))) return false; /* 5 cm³ */
    if (m[1] || hasSup) return true;
    if (letters.length === 1 && after === ")" && !inParens(s, a)) return false; /* «c) …» */
    if (ES_WORDS.test(letters) || (letters.length > 1 && MONO_UNIT.test(letters))) return false; /* «de», «cm» */
    const l = nearChar(s, a - 1, -1);
    const r = nearChar(s, z, 1);
    if (MONO_OP.test(l) || MONO_OP.test(r) || before === "(" || after === ")") return true;
    if (before === "«" || after === "»" || before === "\"" || after === "\"") return false;
    return /^[a-z]+$/.test(letters) && !spanishNear(s, a - 1, -1) && !spanishNear(s, z, 1);
  }
  function monoNodes(m, withVar) {
    const out = [];
    if (m[1]) out.push(document.createTextNode(m[1]));
    m[2].replace(/([A-Za-z])([⁰¹²³⁴⁵⁶⁷⁸⁹]*)/g, function (_, ch, sup) {
      if (withVar) {
        const v = document.createElement("var");
        v.textContent = ch;
        out.push(v);
      } else {
        out.push(document.createTextNode(ch));
      }
      if (sup) {
        const e = el("sup", "exp", null);
        e.textContent = sup.split("").map(function (c) { return SUP_DIGIT[c]; }).join("");
        out.push(e);
      }
      return "";
    });
    return out;
  }
  /* степень вне одночлена — «2³», «(2x³)³», «cm³»: тоже обычными цифрами, чтобы все показатели теста были одинаковыми */
  function supNodes(tok) {
    const out = [];
    tok.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)|[^⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, function (part, sup) {
      if (!sup) { out.push(document.createTextNode(part)); return ""; }
      const e = el("sup", "exp", null);
      e.textContent = sup.split("").map(function (c) { return SUP_DIGIT[c]; }).join("");
      out.push(e);
      return "";
    });
    return out;
  }
  function monomify(root) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list = [];
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      if (t.parentElement && t.parentElement.closest("code, .frac, var, sup, svg")) continue;
      if (/[A-Za-z⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(t.nodeValue)) list.push(t);
    }
    list.forEach(function (t) {
      const s = t.nodeValue;
      const parts = [];
      let last = 0;
      MONO_RUN.lastIndex = 0;
      for (let r = MONO_RUN.exec(s); r; r = MONO_RUN.exec(s)) {
        const m = MONO.exec(r[0]);
        const hasSup = /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(r[0]);
        const mono = !!m && isMono(s, r.index, r.index + r[0].length, m) && (PAGE_VAR || hasSup);
        if (!mono && !hasSup) continue;
        if (r.index > last) parts.push(document.createTextNode(s.slice(last, r.index)));
        parts.push.apply(parts, mono ? monoNodes(m, PAGE_VAR) : supNodes(r[0]));
        last = r.index + r[0].length;
      }
      if (!parts.length) return;
      if (last < s.length) parts.push(document.createTextNode(s.slice(last)));
      const frag = document.createDocumentFragment();
      parts.forEach(function (n) { frag.appendChild(n); });
      t.parentNode.replaceChild(frag, t);
    });
  }

  /* Применить к готовому элементу (вопрос, вариант, подсказка, решение). Вне clase/ — только неразрывные пробелы. */
  function fracify(root) {
    if (!root) return root;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list = [];
    for (let t = tw.nextNode(); t; t = tw.nextNode()) {
      if (t.parentElement && t.parentElement.closest("code, .frac, .nw, var, svg")) continue;
      list.push(t);
    }
    list.forEach(function (t) {
      const s = glue(t.nodeValue);
      const nodes = NB_MATH ? mathNodes(s) : null;
      if (!nodes) {
        if (s !== t.nodeValue) t.nodeValue = s;
        return;
      }
      const frag = document.createDocumentFragment();
      nodes.forEach(function (n) { frag.appendChild(n); });
      t.parentNode.replaceChild(frag, t);
    });
    if (NB_MATH) monomify(root);
    return root;
  }

  function mount(root) {
    const script = root.querySelector('script[type="application/json"]');
    if (!script) return;
    let items;
    try { items = JSON.parse(script.textContent); }
    catch (e) {
      root.appendChild(el("p", "feedback bad", "Не получилось прочитать задания. Обнови страницу."));
      return;
    }
    const step = root.dataset.mode === "step" || root.dataset.mode === "diag";
    const state = items.map(function () {
      return { attempts: 0, resolved: false, firstTry: false, usedHint: false, usedSolution: false };
    });
    const box = el("div", "q-list");
    root.appendChild(box);
    let cursor = 0;

    function draw() {
      box.innerHTML = "";
      const list = step ? [cursor] : items.map(function (_, i) { return i; });
      list.forEach(function (i) {
        if (step && i >= items.length) return;
        box.appendChild(questionView(i));
      });
      if (step && cursor >= items.length) showSummary();
    }

    function questionView(i) {
      const item = items[i];
      const st = state[i];
      const art = el("article", "q");
      art.appendChild(el("div", "q-k", "Вопрос " + (i + 1) + " из " + items.length));
      art.appendChild(fracify(el("div", "q-text", item.q)));
      if (item.type === "choice" || item.type === "tf") {
        const opts = item.type === "tf" ? ["Верно", "Неверно"] : item.options;
        const correct = item.type === "tf" ? (item.answer ? 0 : 1) : item.answer;
        const wrap = el("div", "options");
        opts.forEach(function (label, idx) {
          const b = fracify(el("button", "opt", label));
          b.type = "button";
          if (st.resolved && idx === correct) b.classList.add("good");
          b.addEventListener("click", function () {
            if (st.resolved) return;
            const ok = idx === correct;
            if (ok) {
              st.resolved = true;
              st.firstTry = st.attempts === 0;
              b.classList.add("good");
              feedback(art, "good", "Да, верно.");
              finishMaybe();
              if (step) art.appendChild(nextBtn());
            } else {
              st.attempts += 1;
              b.classList.add("bad");
              feedback(art, "bad", "Пока не то. Попробуй ещё раз.");
              extras(art, i);
            }
          });
          wrap.appendChild(b);
        });
        art.appendChild(wrap);
      } else {
        const row = el("div", "num-row");
        const input = document.createElement("input");
        /* На iPhone у клавиатуры "decimal" нет «/» и «−»: если ответ — дробь или отрицательное число,
           даём обычную клавиатуру (цифры и знаки — на её вкладке «123»). */
        const answers = Array.isArray(item.answer) ? item.answer : [item.answer];
        const needsSigns = answers.some(function (a) { return /[\/:]|^\s*[-−–]/.test(String(a)); });
        input.inputMode = item.keyboard || (needsSigns ? "text" : "decimal");
        input.autocomplete = "off";
        input.setAttribute("aria-label", "Ответ");
        input.placeholder = "Ответ";
        const btn = el("button", "", "Проверить");
        btn.type = "button";
        function check() {
          if (st.resolved) return;
          if (!String(input.value).trim()) {
            feedback(art, "bad", "Сначала напиши ответ.");
            return;
          }
          if (matches(input.value, item)) {
            st.resolved = true;
            st.firstTry = st.attempts === 0;
            feedback(art, "good", "Да, верно.");
            input.disabled = true;
            finishMaybe();
            if (step) art.appendChild(nextBtn());
          } else {
            st.attempts += 1;
            /* Своя подсказка: поле "retry" у вопроса или data-retry у теста; иначе общая фраза. */
            feedback(art, "bad", item.retry || root.dataset.retry || "Пока не то. Проверь запятую и знак.");
            extras(art, i);
          }
        }
        btn.addEventListener("click", check);
        input.addEventListener("keydown", function (e) { if (e.key === "Enter") check(); });
        row.appendChild(input);
        row.appendChild(btn);
        art.appendChild(row);
      }
      if (st.resolved && step && cursor < items.length) {
        /* already moved */
      }
      return art;
    }

    function feedback(art, kind, text) {
      let f = art.querySelector(":scope > .feedback");
      if (!f) {
        f = el("div", "feedback");
        art.appendChild(f);
      }
      f.className = "feedback " + kind;
      f.textContent = text;
    }

    function extras(art, i) {
      const st = state[i];
      const item = items[i];
      let actions = art.querySelector(":scope > .q-actions");
      if (!actions) {
        actions = el("div", "q-actions");
        art.appendChild(actions);
      }
      if (st.attempts >= 1 && item.hint && !actions.querySelector(".hint-btn")) {
        const h = el("button", "linkish hint-btn", "Подсказка");
        h.type = "button";
        h.addEventListener("click", function () {
          st.usedHint = true;
          let box = art.querySelector(".hintbox");
          if (!box) {
            box = fracify(el("div", "feedback hint hintbox", item.hint));
            box.insertBefore(el("span", "lbl", "Подсказка"), box.firstChild);
            art.appendChild(box);
          }
        });
        actions.appendChild(h);
      }
      if (st.attempts >= 2 && item.solution && !actions.querySelector(".sol-btn")) {
        const s = el("button", "linkish sol-btn", "Показать решение");
        s.type = "button";
        s.addEventListener("click", function () {
          st.usedSolution = true;
          st.resolved = true;
          let box = art.querySelector(".solution");
          if (!box) {
            /* своя рамка и метка: открытые одна под другой подсказка и готовый ответ не сливаются */
            box = fracify(el("div", "feedback solution", item.solution));
            box.insertBefore(el("span", "lbl", "Решение"), box.firstChild);
            art.appendChild(box);
          }
          finishMaybe();
          if (step) art.appendChild(nextBtn());
        });
        actions.appendChild(s);
      }
    }

    function nextBtn() {
      if (root.querySelector(".next-q")) return document.createElement("span");
      const b = el("button", "step-next next-q", cursor + 1 >= items.length ? "К итогам" : "Следующий вопрос");
      b.type = "button";
      b.addEventListener("click", function () {
        cursor += 1;
        draw();
        root.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return b;
    }

    function stars() {
      if (state.every(function (s) { return s.firstTry; })) return 3;
      if (state.every(function (s) { return !s.usedSolution; })) return 2;
      return 1;
    }

    /* Итоговый тест страницы «Из тетради» (data-notebook) — звёзды в "nb:<slug>". */
    function saveNotebookStars(n) {
      const nb = document.body.dataset.notebook;
      if (nb && root.dataset.save === "final" && window.ESOApp && window.ESOApp.Store.setNbStars) {
        window.ESOApp.Store.setNbStars(nb, n);
      }
    }

    function finishMaybe() {
      if (!state.every(function (s) { return s.resolved; })) return;
      if (!step) {
        root.classList.add("is-done");
        saveNotebookStars(stars());
        root.dispatchEvent(new CustomEvent("quizdone", { bubbles: true, detail: { stars: stars(), items: items, state: state } }));
      }
    }

    function showSummary() {
      root.classList.add("is-done");
      const nStars = stars();
      const correctFirst = state.filter(function (s) { return s.firstTry; }).length;
      if (root.dataset.mode === "diag") {
        const weak = {};
        items.forEach(function (item, i) {
          if (!state[i].firstTry) weak[item.topic] = true;
        });
        const slugs = window.ESO.topics.map(function (t) { return t.slug; }).filter(function (s) { return weak[s]; });
        window.ESOApp.Store.setDiag(slugs);
        const box = el("div", "summary");
        if (!slugs.length) {
          box.innerHTML = "<h3>Пробелов по этому тесту не видно</h3><p>Можно идти в тему, которую сейчас проходят в школе, или повторять по порядку с умножения.</p>";
        } else {
          box.innerHTML = "<h3>Вот что стоит пройти спокойно</h3><p>Ошибка — это не приговор. Это список, с чего начать. Не надо закрывать всё за один день: одна тема в день уже много.</p>";
          slugs.forEach(function (slug) {
            const t = window.ESOApp.topicBySlug(slug);
            const a = document.createElement("a");
            a.href = window.ESOApp.hrefTopic(slug);
            a.textContent = t.title + " — " + t.es;
            box.appendChild(a);
          });
        }
        const again = el("p", "", "");
        again.innerHTML = '<a href="' + window.ESOApp.hrefRoot("index.html") + '">На главную</a>';
        box.appendChild(again);
        box.appendChild(el("p", "", "С первого раза: " + correctFirst + " из " + items.length + "."));
        root.appendChild(box);
      } else {
        const slug = document.body.dataset.topic;
        if (slug && root.dataset.save === "final") window.ESOApp.Store.setStars(slug, nStars);
        saveNotebookStars(nStars);
        const box = el("div", "summary");
        box.innerHTML = "<h3>" + window.ESOApp.starsHtml(nStars) + "</h3><p>С первого раза верно: " + correctFirst + " из " + items.length + ".</p><p>Три звезды — ни одной ошибки. Две — дошёл сам, с подсказками. Одна — где-то открыл решение. Это тоже учёба.</p>";
        root.appendChild(box);
        root.dispatchEvent(new CustomEvent("quizdone", { bubbles: true, detail: { stars: nStars } }));
      }
    }

    if (!step) {
      /* stacked: summary fires from finishMaybe */
    }
    draw();
  }

  document.querySelectorAll(".check").forEach(mount);
  window.ESOQuiz = { mount: mount, matches: matches, fracify: fracify };
})();
