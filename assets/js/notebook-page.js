/*
  Страница темы из тетради (clase/<slug>.html):
  a) оглавление-чипы из section[id] > h2, липкое под верхней панелью;
     подпись чипа — data-toc у h2 (или у section), иначе текст h2;
  b) видео-заглушки .yt[data-yt] → iframe youtube-nocookie по нажатию;
  c) отметка «прочитано» (долистал до «Проверь себя», видел бо́льшую часть страницы, или прошёл тест;
     прыжок по оглавлению не в счёт);
  d) список других страниц этой же школьной темы в «Связанных уроках»;
  e) ссылка на якорь внутри свёрнутого <details> (details.more) раскрывает этот блок.
  Работает и без записи в реестре (assets/js/notebook.js).
*/
(function () {
  const App = window.ESOApp;
  const main = document.getElementById("content");
  if (!App || !main || document.body.dataset.page !== "clase") return;
  const slug = document.body.dataset.notebook || "";
  const topbar = document.querySelector(".topbar");

  /* ---------- a) Оглавление ---------- */

  let toc = null;
  let chips = [];
  let sections = [];

  /* на низком экране (телефон боком) оглавление не липнет — тогда его высоту не учитываем */
  function tocSticky() {
    return !!toc && getComputedStyle(toc).position === "sticky";
  }
  function headerOffset() {
    return (topbar ? topbar.offsetHeight : 0) + (tocSticky() ? toc.offsetHeight : 0);
  }

  function syncOffsets() {
    if (topbar) document.body.style.setProperty("--topbar-h", topbar.offsetHeight + "px");
    document.documentElement.style.scrollPaddingTop = headerOffset() + 12 + "px";
  }

  function buildToc() {
    sections = Array.prototype.filter.call(main.querySelectorAll("section[id]"), function (s) {
      return s.querySelector(":scope > h2");
    });
    if (sections.length < 2) return;
    toc = document.createElement("nav");
    toc.className = "toc";
    toc.setAttribute("aria-label", "Разделы страницы");
    const track = document.createElement("div");
    track.className = "toc-track";
    sections.forEach(function (sec) {
      const h = sec.querySelector(":scope > h2");
      const a = document.createElement("a");
      a.href = "#" + sec.id;
      a.textContent = (sec.dataset.toc || h.dataset.toc || h.textContent).trim().replace(/\s+/g, " ");
      track.appendChild(a);
      chips.push(a);
    });
    toc.appendChild(track);
    const head = main.querySelector(":scope > .clase-head");
    if (head) head.insertAdjacentElement("afterend", toc);
    else main.prepend(toc);
    /* .is-scroll — ряд не помещается и листается: тогда CSS добавляет затухание у края */
    function syncScroll() {
      toc.classList.toggle("is-scroll", track.scrollWidth > track.clientWidth + 1);
    }
    syncScroll();
    window.addEventListener("resize", syncScroll);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncScroll);

    let current = -1;
    function update() {
      const line = headerOffset() + 24;
      let idx = 0;
      for (let i = 0; i < sections.length; i++) {
        if (sections[i].getBoundingClientRect().top <= line) idx = i;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        /* в самом низу подсвечиваем последнюю секцию, даже если она короткая */
        for (let j = sections.length - 1; j >= 0; j--) {
          if (sections[j].getBoundingClientRect().top < window.innerHeight) { idx = j; break; }
        }
      }
      if (idx === current) return;
      current = idx;
      chips.forEach(function (c, k) {
        c.classList.toggle("is-on", k === idx);
        if (k === idx) c.setAttribute("aria-current", "true");
        else c.removeAttribute("aria-current");
      });
      const chip = chips[idx];
      const left = chip.offsetLeft - (track.clientWidth - chip.offsetWidth) / 2;
      if (typeof track.scrollTo === "function") track.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
      else track.scrollLeft = Math.max(0, left);
    }
    let ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; update(); });
    }, { passive: true });
    window.addEventListener("resize", function () { syncOffsets(); update(); });
    update();
  }

  /* ---------- b) Видео ---------- */

  function toSec(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (m) return (parseInt(m[1] || "0", 10) * 3600) + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
    return null;
  }
  function mmss(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0");
  }

  function mountVideo(box) {
    if (box.dataset.ytReady) return;
    box.dataset.ytReady = "1";
    const esc = App.esc;
    const id = String(box.dataset.yt || "").trim();
    const title = (box.dataset.title || "").trim() || "Видео";
    const channel = (box.dataset.channel || "").trim();
    const dur = (box.dataset.dur || "").trim();
    const start = toSec(box.dataset.start);
    const end = toSec(box.dataset.end);
    box.classList.add("yt-card");

    let range = "";
    if (start != null && end != null) range = "Смотри с " + mmss(start) + " до " + mmss(end);
    else if (start != null && start > 0) range = "Смотри с " + mmss(start);
    else if (end != null) range = "Смотри с 0:00 до " + mmss(end);
    const sub = [channel, dur].filter(Boolean).join(" · ");
    const cap =
      '<div class="yt-cap"><b class="yt-title">' + esc(title) + "</b>" +
      (sub ? '<span class="yt-sub">' + esc(sub) + "</span>" : "") +
      (range ? '<span class="yt-range">' + esc(range) + "</span>" : "") +
      "</div>";

    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
      box.classList.add("yt-none");
      box.innerHTML = '<div class="yt-frame yt-empty"><span>Видео к этой теме скоро добавим.</span></div>' + cap;
      return;
    }

    const watch = "https://www.youtube.com/watch?v=" + encodeURIComponent(id) + (start ? "&t=" + start + "s" : "");
    box.innerHTML =
      '<div class="yt-frame">' +
      '<button type="button" class="yt-play" aria-label="Смотреть видео: ' + esc(title) + '">' +
      '<img class="yt-thumb" src="https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg" loading="lazy" decoding="async" width="480" height="360" alt="Кадр из видео «' + esc(title) + '»">' +
      '<span class="yt-fallback"><b class="yt-fallback-head"></b><span class="yt-fallback-why"></span></span>' +
      '<span class="yt-icon" aria-hidden="true"></span>' +
      "</button></div>" +
      cap +
      '<a class="yt-open" href="' + esc(watch) + '" target="_blank" rel="noopener">Открыть в YouTube ↗</a>';

    const img = box.querySelector(".yt-thumb");
    function offline() {
      if (box.classList.contains("yt-on")) return;
      box.classList.add("yt-offline");
      const head = box.querySelector(".yt-fallback-head");
      const why = box.querySelector(".yt-fallback-why");
      const noNet = navigator.onLine === false;
      if (head) head.textContent = noNet ? "Нет интернета" : "Превью не загрузилось";
      if (why) {
        why.textContent = noNet
          ? "Видео откроется, когда появится связь."
          : "Нажми, чтобы открыть видео здесь, или открой его в YouTube по ссылке ниже.";
      }
    }
    img.addEventListener("error", offline);
    img.addEventListener("load", function () {
      /* у несуществующего видео YouTube отдаёт серую картинку 120×90 */
      if (img.naturalWidth && img.naturalWidth < 200) offline();
    });

    box.querySelector(".yt-play").addEventListener("click", function () {
      const q = ["autoplay=1", "rel=0", "playsinline=1"];
      if (start != null) q.push("start=" + start);
      if (end != null) q.push("end=" + end);
      const iframe = document.createElement("iframe");
      iframe.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?" + q.join("&");
      iframe.title = title;
      iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
      iframe.setAttribute("allowfullscreen", "");
      iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      const frame = box.querySelector(".yt-frame");
      frame.innerHTML = "";
      frame.appendChild(iframe);
      box.classList.add("yt-on");
      box.classList.remove("yt-offline");
    });
  }

  /* ---------- c) Прочитано ---------- */

  /* При загрузке: фишка «✓ Прочитано» в строке с датой (до первой отрисовки, без сдвига). */
  function showReadChip() {
    const head = main.querySelector(".clase-head");
    if (!head || head.querySelector(".nb-read-chip, .nb-read-badge")) return;
    const meta = head.querySelector(".clase-meta");
    if (meta) {
      const chip = document.createElement("span");
      chip.className = "nb-read-chip";
      chip.textContent = "✓ Прочитано";
      meta.appendChild(chip);
      return;
    }
    const b = document.createElement("p");
    b.className = "nb-read-badge";
    b.textContent = "✓ Прочитано";
    const h1 = head.querySelector("h1");
    if (h1) h1.insertAdjacentElement("beforebegin", b);
    else head.prepend(b);
  }
  /* Во время чтения шапка уже наверху за экраном: вставка туда сдвинула бы текст на iPhone — показываем короткую плашку. */
  function toast(text) {
    const t = document.createElement("div");
    t.className = "nb-toast";
    t.setAttribute("role", "status");
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add("is-out"); }, 2600);
    setTimeout(function () { t.remove(); }, 3200);
  }
  function markRead() {
    if (!slug) return;
    if (!App.Store.markNbRead(slug)) return;
    const head = main.querySelector(".clase-head");
    if (head && head.getBoundingClientRect().bottom > 0) showReadChip();
    else toast("✓ Тема отмечена как прочитанная");
  }

  /* «Прочитано» прокруткой: долистал до «Проверь себя» и по дороге видел бо́льшую часть страницы — не меньше
     READ_SHARE высоты от первой секции до #proverka (считаем полосками по READ_BINS). Прыжок по оглавлению
     или ссылке-якорю и плавная прокрутка после него не в счёт: одно нажатие на чип «Тест» страницу не отмечает.
     Работает и без IntersectionObserver: обычный scroll, не чаще раза за кадр. */
  const READ_BINS = 40;
  const READ_SHARE = 0.6;
  function watchRead() {
    if (!slug) return;
    if (App.Store.nb(slug).read) { showReadChip(); return; }
    const target = document.getElementById("proverka") || main.querySelector(".nb-pager") || main.lastElementChild;
    if (!target) return;
    const first = main.querySelector("section[id]") || main.firstElementChild;
    const seen = [];
    for (let i = 0; i < READ_BINS; i++) seen.push(false);
    let done = false;
    let jumping = false;
    let settle = 0;
    function settleIn(ms) {
      clearTimeout(settle);
      settle = setTimeout(function () { jumping = false; }, ms);
    }
    function jumpStart() {
      jumping = true;
      settleIn(400);
    }
    function sample(check) {
      const y0 = first.getBoundingClientRect().top + window.scrollY;
      const y1 = target.getBoundingClientRect().top + window.scrollY;
      const h = y1 - y0;
      if (h > 0) {
        const a = (window.scrollY - y0) / h;
        const b = (window.scrollY + window.innerHeight - y0) / h;
        const to = Math.min(READ_BINS, Math.ceil(b * READ_BINS));
        for (let i = Math.max(0, Math.floor(a * READ_BINS)); i < to; i++) seen[i] = true;
      }
      if (!check || target.getBoundingClientRect().top >= window.innerHeight) return;
      const share = seen.filter(Boolean).length / READ_BINS;
      if (h <= 0 || share >= READ_SHARE) {
        done = true;
        markRead();
      }
    }
    let ticking = false;
    window.addEventListener("scroll", function () {
      if (done) return;
      /* плавная прокрутка после прыжка идёт, пока приходят события; закончилась — снова считаем */
      if (jumping) { settleIn(150); return; }
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        if (!jumping && !done) sample(true);
      });
    }, { passive: true });
    /* в фазе захвата: раньше, чем браузер начнёт прокрутку к якорю */
    document.addEventListener("click", function (e) {
      if (e.target && e.target.closest && e.target.closest('a[href^="#"]')) jumpStart();
    }, true);
    window.addEventListener("hashchange", jumpStart);
    /* палец, колесо или клавиша — это уже сам ученик листает (и браузер прерывает плавную прокрутку) */
    ["touchstart", "wheel", "keydown"].forEach(function (ev) {
      window.addEventListener(ev, function () { jumping = false; clearTimeout(settle); }, { passive: true });
    });
    if (location.hash) jumpStart();
    sample(false);
  }

  document.addEventListener("quizdone", function (e) {
    const check = e.target && e.target.closest ? e.target.closest(".check") : null;
    if (!check || check.dataset.save !== "final") return;
    markRead();
    /* в обычном (не пошаговом) режиме quiz.js не показывает итог — показываем звёзды здесь */
    if (check.querySelector(".summary:not(.nb-summary)")) return;
    const n = (e.detail && e.detail.stars) || 1;
    let box = check.querySelector(".nb-summary");
    if (!box) {
      box = document.createElement("div");
      box.className = "summary nb-summary";
      check.appendChild(box);
    }
    box.innerHTML = '<h3 class="stars-big">' + App.starsHtml(n) + "</h3>" +
      "<p>Все вопросы решены. Три звезды — без ошибок, две — с подсказками, одна — где-то открыл решение. Это тоже учёба.</p>";
  });

  /* ---------- d) Другие страницы этой школьной темы ---------- */

  function siblings() {
    const nb = App.notebook;
    const me = nb && nb.page(slug);
    const host = document.getElementById("svyaz");
    if (!me || !host) return;
    const same = nb.data.pages.filter(function (p) { return p.tema === me.tema && p.slug !== slug; })
      .sort(function (a, b) { return a.order - b.order; });
    if (!same.length) return;
    const t = nb.tema(me.tema);
    const wrap = document.createElement("div");
    wrap.className = "nb-siblings";
    let html = "<h3>Ещё из этой школьной темы" + (t && t.title ? ": " + App.esc(t.title) : "") + "</h3><div class=\"related\">";
    same.forEach(function (p) {
      const prog = App.Store.nb(p.slug);
      const extra = prog.stars ? " · " + App.starsHtml(prog.stars) : (prog.read ? " · ✓ прочитано" : "");
      html += '<a href="' + App.hrefNotebook(p.slug) + '"><b>' + App.esc(p.title) + "</b><span>" + App.esc((nb.when ? nb.when(p) : nb.datesText(p) || "в тетради без даты") + extra) + "</span></a>";
    });
    wrap.innerHTML = html + "</div>";
    host.appendChild(wrap);
  }

  /* ---------- e) Якорь внутри свёрнутого <details> ----------
     «Как в задании 6» может вести внутрь details.more. Chromium раскрывает такой блок сам, Safari — не всегда:
     ссылка тогда никуда не ведёт. Раскрываем свёрнутых предков цели: по нажатию на ссылку (до перехода,
     дальше браузер сам прокрутит к уже видимой цели), при загрузке с #якорем и на hashchange. */
  function hashId(href) {
    try { return decodeURIComponent(String(href || "").replace(/^[^#]*#?/, "")); } catch (e) { return ""; }
  }
  /* вернёт цель, если пришлось что-то раскрыть */
  function reveal(id) {
    const t = id ? document.getElementById(id) : null;
    if (!t) return null;
    let opened = false;
    for (let d = t.closest("details:not([open])"); d; d = d.parentElement ? d.parentElement.closest("details:not([open])") : null) {
      d.open = true;
      opened = true;
    }
    return opened ? t : null;
  }
  function revealHash() {
    const t = reveal(hashId(location.hash));
    if (t) t.scrollIntoView();
  }
  document.addEventListener("click", function (e) {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (a) reveal(hashId(a.getAttribute("href")));
  });
  window.addEventListener("hashchange", revealHash);

  buildToc();
  syncOffsets();
  document.querySelectorAll(".yt[data-yt]").forEach(mountVideo);
  siblings();
  watchRead();
  revealHash();
  window.ESONotebookPage = { mountVideo: mountVideo, reveal: reveal };
})();
