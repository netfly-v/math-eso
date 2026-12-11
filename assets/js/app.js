(function () {
  const E = window.ESO;
  const NB = normalizeNotebook(window.ESO_NOTEBOOK);
  const page = document.body.dataset.page || "";
  const inTopic = page === "topic";
  const inClase = page === "clase" || page === "clase-hub";
  const KEY = "eso-math-v1";

  /* Путь до корня сайта: "" для страниц в корне, "../" для temas/ и clase/.
     Берём его из адреса самого app.js, чтобы не зависеть от типа страницы. */
  const ROOT = (function () {
    const s = document.currentScript && document.currentScript.getAttribute("src");
    const m = s && s.match(/^(.*?)assets\/js\/app\.js/);
    if (m) return m[1];
    return inTopic || inClase ? "../" : "";
  })();
  /* Папка текущей страницы относительно корня: "", "temas/" или "clase/". */
  const HERE_DIR = (function () {
    if (!ROOT) return "";
    const parts = location.pathname.split("/");
    const dir = parts.length >= 2 ? parts[parts.length - 2] : "";
    if (dir) return dir + "/";
    return inTopic ? "temas/" : inClase ? "clase/" : "";
  })();

  function hrefIn(dir, file) {
    return (HERE_DIR === dir ? "" : ROOT + dir) + file;
  }
  function hrefRoot(file) {
    return ROOT + file;
  }
  function hrefTopic(slug) {
    return hrefIn("temas/", slug + ".html");
  }
  function hrefNotebook(slug) {
    return hrefIn("clase/", slug + ".html");
  }
  function hrefNotebookHub() {
    return hrefNotebook("index");
  }

  function topicBySlug(slug) {
    return E.topics.find(function (t) { return t.slug === slug; });
  }
  function blockOf(id) {
    return E.blocks.find(function (b) { return b.id === id; });
  }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  /* То же + π шрифтом с засечками (в Avenir Next она похожа на русскую «п»). */
  function escMath(s) {
    return esc(s).replace(/π/g, '<span class="pi">π</span>');
  }

  /* ---------- Реестр «Из тетради» ---------- */

  function isIsoDate(s) {
    return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  function normalizeNotebook(raw) {
    const nb = raw && typeof raw === "object" ? raw : {};
    const temas = Array.isArray(nb.temas) ? nb.temas.filter(function (t) { return t && t.id; }) : [];
    const pages = (Array.isArray(nb.pages) ? nb.pages : []).filter(function (p) { return p && p.slug; }).map(function (p) {
      const dates = Array.isArray(p.dates) ? p.dates.filter(isIsoDate) : (isIsoDate(p.dates) ? [p.dates] : []);
      return Object.assign({}, p, {
        dates: dates.slice().sort(),
        order: Number(p.order) || 0,
        related: Array.isArray(p.related) ? p.related : []
      });
    });
    return { temas: temas, pages: pages };
  }
  function nbPage(slug) {
    return NB.pages.find(function (p) { return p.slug === slug; }) || null;
  }
  function nbTema(id) {
    return NB.temas.find(function (t) { return t.id === id; }) || null;
  }
  function lastDate(p) {
    return p.dates.length ? p.dates[p.dates.length - 1] : "";
  }
  /* Страницы от самой свежей даты урока к старой (главная берёт первую, меню — три первые).
     В один день — по order: сначала начало цепочки объяснений этого урока, с него и стоит начинать.
     Шпаргалка с ответами (cheatsheet: true) — не объяснение: здесь её нет, она только в разделе clase/. */
  function nbRecent() {
    const lessons = NB.pages.filter(function (p) { return !p.cheatsheet; });
    return (lessons.length ? lessons : NB.pages.slice()).sort(function (a, b) {
      const da = lastDate(a);
      const db = lastDate(b);
      if (da !== db) return da < db ? 1 : -1;
      return a.order - b.order;
    });
  }
  /* Группы по школьным темам: сначала тема с самой свежей датой, внутри — по order. */
  function nbGroups() {
    const map = {};
    const groups = [];
    NB.pages.forEach(function (p) {
      const id = p.tema || "_otros";
      if (!map[id]) {
        map[id] = { tema: nbTema(id) || { id: id, n: null, title: "Другие уроки", es: "", val: "" }, pages: [], last: "" };
        groups.push(map[id]);
      }
      map[id].pages.push(p);
      if (lastDate(p) > map[id].last) map[id].last = lastDate(p);
    });
    groups.forEach(function (g) {
      g.pages.sort(function (a, b) {
        if (a.order !== b.order) return a.order - b.order;
        return lastDate(a) < lastDate(b) ? -1 : 1;
      });
    });
    groups.sort(function (a, b) {
      if (a.last !== b.last) return a.last < b.last ? 1 : -1;
      return 0;
    });
    return groups;
  }
  function nbNextInTema(slug) {
    const p = nbPage(slug);
    if (!p) return null;
    const same = NB.pages.filter(function (q) { return q.tema === p.tema; }).sort(function (a, b) { return a.order - b.order; });
    const i = same.indexOf(p);
    return i >= 0 && i < same.length - 1 ? same[i + 1] : null;
  }
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  /* "16 и 30", "16, 18 и 30" */
  function andJoin(a) {
    return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " и " + a[a.length - 1];
  }
  /* "2026-10-16" → "16 октября"; даты одного месяца → "16 и 30 октября";
     разные месяцы → "30 октября и 5 ноября" (по одному дню) или "16, 30 октября, 5 ноября". */
  function nbDatesText(p) {
    if (!p || !p.dates.length) return "";
    const runs = [];
    let key = "";
    p.dates.forEach(function (d) {
      const k = d.slice(0, 7);
      if (k !== key) runs.push({ month: MONTHS[parseInt(k.slice(5), 10) - 1], days: [] });
      key = k;
      runs[runs.length - 1].days.push(String(parseInt(d.slice(8), 10)));
    });
    let text;
    if (runs.length === 1) text = andJoin(runs[0].days) + " " + runs[0].month;
    else if (runs.every(function (r) { return r.days.length === 1; })) text = andJoin(runs.map(function (r) { return r.days[0] + " " + r.month; }));
    else text = runs.map(function (r) { return r.days.join(", ") + " " + r.month; }).join(", ");
    return (p.approx ? "≈ " : "") + text;
  }
  /* подпись для страниц, у которых в тетради не видно даты (dates: []) — одна и та же в карточках, меню и списках */
  const NB_NODATE = "в тетради без даты";
  function nbWhen(p) {
    return nbDatesText(p) || NB_NODATE;
  }
  function nbDatesHtml(p) {
    const text = nbDatesText(p);
    if (!text) return "";
    return '<time datetime="' + esc(lastDate(p)) + '"' + (p.approx ? ' title="Дата прочитана примерно"' : "") + ">" + esc(text) + "</time>";
  }
  function nbEsVal(o) {
    return [o.es, o.val].filter(Boolean).join(" / ");
  }
  function nbTemaLabel(t) {
    const school = (t.n != null ? "Tema " + t.n : "") + (t.es || t.val ? (t.n != null ? " · " : "") + nbEsVal(t) : "");
    return school;
  }

  /* ---------- Прогресс ---------- */

  const Store = {
    read: function () {
      try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
      catch (e) { return {}; }
    },
    write: function (data) {
      try { localStorage.setItem(KEY, JSON.stringify(data)); }
      catch (e) { /* приватный режим: прогресс просто не сохраняется */ }
    },
    topic: function (slug) {
      const all = this.read();
      return all[slug] || { done: [], stars: 0 };
    },
    markLesson: function (slug, index) {
      const all = this.read();
      const t = all[slug] || { done: [], stars: 0 };
      if (t.done.indexOf(index) < 0) t.done.push(index);
      all[slug] = t;
      this.write(all);
    },
    setStars: function (slug, stars) {
      const all = this.read();
      const t = all[slug] || { done: [], stars: 0 };
      t.stars = Math.max(t.stars || 0, stars);
      all[slug] = t;
      this.write(all);
    },
    setDiag: function (weak) {
      const all = this.read();
      all.diag = { weak: weak, at: Date.now() };
      this.write(all);
    },
    /* Страницы «Из тетради»: ключ "nb:<slug>" → { read: bool, stars: n } */
    nb: function (slug) {
      const v = this.read()["nb:" + slug];
      return { read: !!(v && v.read), stars: (v && v.stars) || 0 };
    },
    markNbRead: function (slug) {
      const all = this.read();
      const v = all["nb:" + slug] || { read: false, stars: 0 };
      if (v.read) return false;
      v.read = true;
      all["nb:" + slug] = v;
      this.write(all);
      return true;
    },
    setNbStars: function (slug, stars) {
      const all = this.read();
      const v = all["nb:" + slug] || { read: false, stars: 0 };
      v.stars = Math.max(v.stars || 0, stars);
      all["nb:" + slug] = v;
      this.write(all);
    }
  };

  function starsHtml(n) {
    let s = "";
    for (let i = 1; i <= 3; i++) s += i <= n ? "★" : "☆";
    return s;
  }

  /* ---------- Пошаговые примеры: .steps > .step + кнопка «Следующий шаг» ---------- */

  function initSteps(scope) {
    (scope || document).querySelectorAll(".steps").forEach(function (box) {
      if (box.dataset.stepsReady) return;
      box.dataset.stepsReady = "1";
      const steps = Array.prototype.slice.call(box.querySelectorAll(".step"));
      if (steps.length < 2) return;
      let shown = 1;
      steps.forEach(function (s, i) { if (i > 0) s.classList.add("hidden"); });
      let btn = box.querySelector(".step-next");
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "step-next";
        box.appendChild(btn);
      }
      btn.textContent = "Следующий шаг";
      btn.addEventListener("click", function () {
        if (shown >= steps.length) return;
        steps[shown].classList.remove("hidden");
        shown += 1;
        if (shown >= steps.length) {
          btn.textContent = "Все шаги открыты";
          btn.disabled = true;
        }
      });
    });
  }

  /* ---------- Шапка, меню, нижняя навигация ---------- */

  function buildChrome() {
    const topic = inTopic ? topicBySlug(document.body.dataset.topic) : null;
    if (topic) document.body.dataset.block = topic.block;
    const header = document.createElement("header");
    header.className = "topbar";
    header.innerHTML =
      '<button type="button" class="icon-btn" id="open-menu" aria-label="Все темы">☰</button>' +
      '<div class="brand"><b id="brand-title"></b><span id="brand-sub"></span></div>' +
      (inTopic ? '<div class="bar" aria-hidden="true"><i id="progress-bar"></i></div><nav class="dots" id="dots" aria-label="Уроки"></nav>' : "");
    document.body.prepend(header);
    const title = document.getElementById("brand-title");
    const sub = document.getElementById("brand-sub");
    if (topic) {
      title.textContent = topic.title;
      sub.textContent = topic.es + " / " + topic.val;
    } else if (page === "clase") {
      const p = nbPage(document.body.dataset.notebook);
      const h1 = document.querySelector("#content h1");
      const esNode = document.querySelector("#content .clase-es");
      title.textContent = p && p.title ? p.title : (h1 ? h1.textContent.trim() : "Из тетради");
      sub.textContent = p && nbEsVal(p) ? nbEsVal(p) : (esNode ? esNode.textContent.trim().replace(/\s+/g, " ") : "Из тетради");
    } else if (page === "clase-hub") {
      title.textContent = "Из тетради";
      sub.textContent = "Темы, которые проходили в школе";
    } else {
      title.textContent = "Математика ESO";
      sub.textContent = "1º и 2º · Дения";
    }

    const backdrop = document.createElement("div");
    backdrop.className = "backdrop hidden";
    backdrop.id = "backdrop";
    const sheet = document.createElement("div");
    sheet.className = "sheet hidden";
    sheet.id = "sheet";
    sheet.innerHTML = menuHtml();
    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);

    function close() {
      backdrop.classList.add("hidden");
      sheet.classList.add("hidden");
    }
    document.getElementById("open-menu").addEventListener("click", function () {
      backdrop.classList.remove("hidden");
      sheet.classList.remove("hidden");
    });
    backdrop.addEventListener("click", close);
    sheet.querySelectorAll("[data-close]").forEach(function (el) {
      el.addEventListener("click", close);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") close();
    });

    if (inTopic) {
      const nav = document.createElement("nav");
      nav.className = "bottombar";
      nav.innerHTML =
        '<button type="button" class="navbtn secondary" id="go-prev">Назад</button>' +
        '<button type="button" class="navbtn" id="go-next">Дальше</button>';
      document.body.appendChild(nav);
      const now = document.createElement("p");
      now.className = "kicker";
      now.style.margin = "0 0 8px";
      if (topic && topic.slug === E.current) {
        now.textContent = "Сейчас эту тему проходят в школе";
        const main = document.getElementById("content");
        if (main) main.prepend(now);
      }
    }

    if (page === "clase") buildNotebookPager();
  }

  function buildNotebookPager() {
    const main = document.getElementById("content");
    if (!main) return;
    const next = nbNextInTema(document.body.dataset.notebook);
    const nav = document.createElement("nav");
    nav.className = "nb-pager";
    nav.setAttribute("aria-label", "Другие уроки из тетради");
    let html = "";
    if (next) {
      html += '<a class="nb-pager-next" href="' + hrefNotebook(next.slug) + '"><small>Дальше в этой школьной теме</small><b>' + esc(next.title) + " →</b></a>";
    }
    html += '<a class="nb-pager-back" href="' + hrefNotebookHub() + '">← Все темы из тетради</a>';
    nav.innerHTML = html;
    main.appendChild(nav);
  }

  function menuHtml() {
    const here = document.body.dataset.topic || "";
    const hereNb = page === "clase" ? document.body.dataset.notebook || "" : "";
    /* заголовок и «Закрыть» — одной строкой над списком (без float: кнопка не прижимается к «На главную») */
    let html = '<div class="sheet-head"><h2>Все темы</h2><button type="button" class="ghost" data-close>Закрыть</button></div>';
    html += '<a class="row" href="' + hrefRoot("index.html") + '"><b>На главную</b></a>';
    html += '<a class="row' + (page === "clase-hub" ? " here" : "") + '" href="' + hrefNotebookHub() + '"><span><b>Из тетради</b><br><small>Темы, которые проходили в школе</small></span></a>';
    /* три последних урока; текущая страница раздела — всегда в списке (подсвечена), даже если она старше */
    const recent = nbRecent().slice(0, 3);
    const herePage = hereNb ? nbPage(hereNb) : null;
    if (herePage && recent.indexOf(herePage) < 0) recent.push(herePage);
    recent.forEach(function (p) {
      const prog = Store.nb(p.slug);
      const extra = prog.stars ? " " + starsHtml(prog.stars) : (prog.read ? " · прочитано" : "");
      html += '<a class="row sub' + (p.slug === hereNb ? " here" : "") + '" href="' + hrefNotebook(p.slug) + '"' + (p.slug === hereNb ? ' aria-current="page"' : "") + "><span>" + esc(p.title) + "<br><small>" + esc(nbWhen(p)) + extra + "</small></span></a>";
    });
    html += '<a class="row" href="' + hrefRoot("diagnostico.html") + '"><span>Входной тест</span></a>';
    html += '<a class="row" href="' + hrefRoot("glosario.html") + '"><span>Словарь</span></a>';
    html += '<a class="row" href="' + hrefRoot("padres.html") + '"><span>Для родителей</span></a>';
    E.blocks.forEach(function (b) {
      html += '<div class="block-label">' + b.title + " · " + b.es + "</div>";
      E.topics.filter(function (t) { return t.block === b.id; }).forEach(function (t) {
        const prog = Store.topic(t.slug);
        const extra = prog.stars ? " " + starsHtml(prog.stars) : (prog.done.length ? " · начато" : "");
        html += '<a class="row' + (t.slug === here ? " here" : "") + '" href="' + hrefTopic(t.slug) + '"><span><b>' + t.title + "</b><br><small>" + t.es + extra + "</small></span></a>";
      });
    });
    return html;
  }

  /* ---------- Карточка страницы «Из тетради» ---------- */

  function nbCardHtml(p, opts) {
    const prog = Store.nb(p.slug);
    const tema = opts && opts.showTema ? nbTema(p.tema) : null;
    const meta = [];
    if (p.minutes) meta.push(p.minutes + " мин чтения");
    if (prog.read) meta.push('<span class="nb-read">✓ прочитано</span>');
    if (prog.stars) meta.push('<span class="stars" aria-label="Звёзд: ' + prog.stars + ' из 3">' + starsHtml(prog.stars) + "</span>");
    /* dates: [] — даты в тетради не видно: пишем это прямо, чтобы карточки в сетке были одинаковыми */
    let top = nbDatesHtml(p) || '<span class="nb-nodate">' + NB_NODATE + "</span>";
    if (tema) top += (top ? " · " : "") + esc(tema.n != null ? "Tema " + tema.n : tema.title);
    /* в разделе: номер шага в цепочке темы (по order) перед датой — даты идут не по порядку, номер объясняет порядок */
    if (opts && opts.step) top = '<span class="nb-step">' + opts.step + "</span>" + top;
    return '<a class="nb-card' + (prog.read ? " is-read" : "") + '" href="' + hrefNotebook(p.slug) + '">' +
      (top ? '<span class="nb-card-date">' + top + "</span>" : "") +
      "<strong>" + esc(p.title) + "</strong>" +
      (nbEsVal(p) ? "<small>" + esc(nbEsVal(p)) + "</small>" : "") +
      (p.blurb ? '<span class="nb-card-blurb">' + escMath(p.blurb) + "</span>" : "") +
      (meta.length ? '<span class="nb-card-meta">' + meta.join(" · ") + "</span>" : "") +
      "</a>";
  }

  function notebookHomeHtml() {
    const latest = nbRecent()[0];
    let html = '<section class="nb-home" aria-labelledby="nb-home-title">';
    html += '<p class="kicker" id="nb-home-title">Из тетради</p>';
    if (latest) {
      html += '<p class="nb-home-lede">Последний урок по тетради — объяснение с нуля:</p>';
      html += nbCardHtml(latest, { showTema: true });
      html += '<a class="ghost nb-home-all" href="' + hrefNotebookHub() + '">Все темы из тетради →</a>';
    } else {
      html += '<p class="nb-home-lede">Здесь появятся объяснения тем, которые проходили на уроках в школе. Мы восстанавливаем их по тетради.</p>';
      html += '<a class="ghost nb-home-all" href="' + hrefNotebookHub() + '">Открыть раздел →</a>';
    }
    html += "</section>";
    return html;
  }

  function renderHome() {
    const root = document.getElementById("home");
    if (!root) return;
    document.body.dataset.block = "geometria";
    const cur = topicBySlug(E.current);
    const first = E.topics[0];
    let doneTopics = 0;
    E.topics.forEach(function (t) {
      const p = Store.topic(t.slug);
      if (p.stars > 0 || (p.done && p.done.length >= t.lessons)) doneTopics += 1;
    });
    let html = "";
    html += '<section class="hero"><p class="kicker">IES Maria Ibars · 2º ESO</p>';
    html += "<h1>Математика без пробелов</h1>";
    html += '<p class="lede">Объясняем с самого начала, по-русски. Рядом — как это называется в школе, на испанском и по-валенсийски. После каждого кусочка есть короткие вопросы.</p>';
    html += '<p class="lede">Пройдено тем: <b>' + doneTopics + "</b> из " + E.topics.length + ".</p></section>";
    html += '<a class="banner" href="' + hrefTopic(cur.slug) + '"><span>Сейчас в школе</span><strong>' + cur.title + "</strong>" + cur.es + " / " + cur.val + "<br><em>Открыть тему →</em></a>";
    html += notebookHomeHtml();
    html += '<div class="actions">';
    html += '<a class="primary" href="' + hrefTopic(first.slug) + '">Начать с простого</a>';
    html += '<a class="ghost" href="diagnostico.html">Входной тест</a>';
    html += '<a class="ghost" href="glosario.html">Словарь</a>';
    html += '<a class="ghost" href="padres.html">Для родителей</a>';
    html += "</div>";
    html += "<h2>Рекомендуемый путь</h2>";
    html += '<p class="lede">От простого к сложному. Если завтра урок по теме «' + cur.title + '», открой зелёную плашку выше и не жди, пока дойдёшь по порядку.</p>';
    html += '<div class="path">';
    E.topics.forEach(function (t, i) {
      const p = Store.topic(t.slug);
      html += '<a href="' + hrefTopic(t.slug) + '"><span class="n">' + (i + 1) + "</span><span><b>" + t.title + "</b><br><small>" + t.course + " · " + t.es + (p.stars ? " · " + starsHtml(p.stars) : "") + "</small></span></a>";
    });
    html += "</div>";
    E.blocks.forEach(function (b) {
      html += '<h2 class="section-title">' + b.title + "</h2>";
      html += '<p class="lede">' + b.blurb + " <i>" + b.es + (b.val ? " / " + b.val : "") + "</i></p>";
      html += '<div class="cards">';
      E.topics.filter(function (t) { return t.block === b.id; }).forEach(function (t) {
        const p = Store.topic(t.slug);
        html += '<a class="card" data-b="' + b.id + '" href="' + hrefTopic(t.slug) + '"><span class="badge">' + t.course + "</span><strong>" + t.title + "</strong><small>" + t.es + " / " + t.val + "</small><span>" + t.blurb + "</span>" + (p.stars ? '<span class="stars">' + starsHtml(p.stars) + "</span>" : "") + "</a>";
      });
      html += "</div>";
    });
    root.innerHTML = html;
    root.querySelectorAll(".card").forEach(function (card) {
      const map = { fundamento: "#b45309", numeros: "#1d4ed8", medida: "#0f766e", algebra: "#6d28d9", geometria: "#15803d", datos: "#c2410c" };
      card.style.setProperty("--c", map[card.dataset.b]);
    });
  }

  /* ---------- Страница раздела clase/index.html ---------- */

  function renderNotebookHub() {
    const root = document.getElementById("nb-hub");
    if (!root) return;
    const groups = nbGroups();
    if (!groups.length) {
      root.innerHTML =
        '<div class="nb-empty"><b>Пока здесь пусто.</b>' +
        "<p>Страницы появятся, когда мы разберём фотографии тетради. А пока можно повторять темы основного курса — например, ту, что сейчас идёт в школе.</p>" +
        '<a class="primary" href="' + hrefTopic(E.current) + '">' + esc((topicBySlug(E.current) || {}).title || "Тема из школы") + " →</a>" +
        "</div>";
      return;
    }
    let html = "";
    groups.forEach(function (g) {
      const t = g.tema;
      const label = nbTemaLabel(t);
      html += '<section class="nb-group">';
      html += '<h2 class="section-title">' + esc(t.title || label || "Уроки") + "</h2>";
      if (label) html += '<p class="nb-group-es">' + esc(label) + "</p>";
      if (g.pages.length > 1) html += '<p class="nb-group-how">Номер — порядок объяснения в теме, дата — день урока в тетради.</p>';
      html += '<div class="nb-cards">';
      g.pages.forEach(function (p, i) { html += nbCardHtml(p, g.pages.length > 1 ? { step: i + 1 } : null); });
      html += "</div></section>";
    });
    root.innerHTML = html;
  }

  buildChrome();
  initSteps(document);
  if (page === "home") renderHome();
  if (page === "clase-hub") renderNotebookHub();

  window.ESOApp = {
    Store: Store,
    topicBySlug: topicBySlug,
    hrefTopic: hrefTopic,
    hrefRoot: hrefRoot,
    hrefNotebook: hrefNotebook,
    hrefNotebookHub: hrefNotebookHub,
    blockOf: blockOf,
    starsHtml: starsHtml,
    initSteps: initSteps,
    esc: esc,
    inTopic: inTopic,
    notebook: {
      data: NB,
      page: nbPage,
      tema: nbTema,
      recent: nbRecent,
      groups: nbGroups,
      nextInTema: nbNextInTema,
      datesText: nbDatesText,
      when: nbWhen
    }
  };
})();
