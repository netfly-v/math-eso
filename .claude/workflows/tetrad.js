export const meta = {
  name: 'tetrad',
  description: 'Фото тетради → страницы-объяснения раздела «Из тетради» (расшифровка, видео, текст, вёрстка, ревью)',
  whenToUse: 'Когда пользователь прислал новые фото школьной тетради по математике для сайта math-eso',
  phases: [
    { title: 'Каркас', detail: 'один раз: раздел clase/, реестр, навигация, шаблон, Playwright', model: 'opus' },
    { title: 'Расшифровка', detail: 'Fable xhigh + Opus xhigh независимо, сверка Fable xhigh' },
    { title: 'Страницы', detail: 'видео и текст (Fable high) → вёрстка (Opus xhigh) → ревью → правки' },
    { title: 'Сборка', detail: 'реестр, словарь, главная', model: 'opus' },
    { title: 'Ревью', detail: 'видео + Playwright телефон/планшет, правки, перепроверка', model: 'opus' },
  ],
}

// Workflow «tetrad»: фото тетради → страницы раздела «Из тетради» (clase/).
// Запуск (из Claude Code): Workflow({ name: "tetrad", args: { batch: "ГГГГ-ММ-ДД", infra: false, prelim: "необязательное предварительное прочтение" } })
// Перед запуском: tools/prep-photos.sh <batch> [--raw NN] <фото...>
// args.infra: true — только для самой первой порции (строит каркас раздела); дальше false.
// args.forceLow: true — продолжить, даже если тема какой-то страницы распознана неуверенно.
// args.rounds: сколько кругов ревью видео и раскладки (по умолчанию 3; в последнем круге находки только возвращаются).

const A = args || {}
const ROOT = '/Users/netfly/Projects/math'
const B = A.batch
const FD = ROOT + '/fotos/' + B
const WORK = FD + '/work'
const PRELIM = A.prelim || ''

const F_XHIGH = { model: 'fable', effort: 'xhigh' }
const F_HIGH = { model: 'fable', effort: 'high' }
const O_XHIGH = { model: 'opus', effort: 'xhigh' }

const SITE = `
КОНТЕКСТ ПРОЕКТА
Статический сайт-пособие по математике для русскоязычного подростка, который учится в 2º ESO (IES Maria Ibars, Dénia, Comunitat Valenciana, Испания) и сильно отстал. Репозиторий: ${ROOT}. Без сборки и внешних библиотек: HTML + assets/css/styles.css + assets/js/{topics.js, app.js, lessons.js, quiz.js}. 21 тема-микрокурс в temas/<slug>.html (реестр тем — assets/js/topics.js), glosario.html (словарь RU/ES/VAL), padres.html, diagnostico.html. Сайт опубликован на GitHub Pages (https://netfly-v.github.io/math-eso/), все ссылки относительные. Его открывают с телефона и планшета: читать должно быть удобно на обоих.
Создаётся новый раздел «Из тетради»: clase/index.html — страница раздела, clase/<slug>.html — отдельная страница-объяснение на каждую школьную тему, восстановленную по фото тетради. Реестр раздела — assets/js/notebook.js. Учебника нет, тетрадь — единственный источник того, что проходят.
Запись — как в испанской школе: умножение «·», деление «:», десятичная запятая (1,5), точка отделяет тысячи (42.875 = 42875). Так и пишем на страницах, объясняя при необходимости.
В школе используют испанский и валенсийский: в тетради встречается и то и другое. Термины даём в формате «русский — español / valencià».
Фото тетради НИКОГДА не публикуются и не коммитятся (папка fotos/ в .gitignore). На сайте только набранный текст.
Главная цель раздела — понять, какие темы проходили в школе, и объяснить их. Ошибки ученика в тетради — не предмет поиска и оценки; это лишь сигнал «что непонятно», который учитывается в «Ловушках».
`

const TEXT_RULES = `
ПРАВИЛА ТЕКСТА (обязательны)
- Читатель — 13-летний ученик с большими пробелами. Родитель просил: «объяснять НУ ОЧЕНЬ подробно, как для человека, который совсем ничего не понимает». Страницы должны быть приятными, не похожими на скучную документацию.
- Одна мысль на блок. Сначала бытовая ситуация (пицца, шоколадка, бассейн, бутылка воды, магазин), потом правило и запись.
- Короткие предложения. Ни одного слова, которое раньше не объяснено. Каждый новый термин выделен, объяснён и дан на испанском и валенсийском.
- Объясняем не только «как», но и «почему так».
- Каждое правило показываем на картинке (inline SVG: полоски, прямоугольники-доли, кубики, числовая прямая, фигуры).
- Примеры решаем по шагам; каждый шаг подписан: что именно сделали.
- Если нужна старая тема — ссылка на урок основного курса сайта (temas/<slug>.html#leccion-N).
- Тон добрый и спокойный. Ошибки из тетради не обсуждаем как «ошибки сына»; их суть превращаем в общие «Ловушки» (неправильно → правильно).
- Язык текста — русский; испанские и валенсийские слова — в терминах и там, где ученик увидит их в школе (условия задач можно давать и по-испански с переводом).
`

const REGISTRY_FORMAT = `
ФОРМАТ РЕЕСТРА assets/js/notebook.js:
window.ESO_NOTEBOOK = {
  temas: [ { id: "fracciones", n: null, title: "Дроби", es: "Fracciones", val: "Fraccions" } ],   // n — номер темы в школе, если он виден в тетради (например 4 для «Tema 4 · Àlgebra»), иначе null
  pages: [ { slug: "fracciones-suma", tema: "fracciones", order: 1, dates: ["2026-10-16"], approx: true, title: "Сложение и вычитание дробей", es: "Suma y resta de fracciones", val: "Suma i resta de fraccions", blurb: "Одна фраза для карточки", related: ["fracciones"], minutes: 15 } ]
};
dates — ISO-даты уроков (по датам в тетради); approx: true, если дата прочитана неуверенно. order — порядок страницы внутри школьной темы. related — slug'и тем основного курса (temas/).
`

const PAGE_CONTRACT = `
КОНТРАКТ СТРАНИЦЫ clase/<slug>.html (эталон — шаблон ${ROOT}/.claude/templates/clase.html; полные и актуальные правила — ${ROOT}/CLAUDE.md, раздел «Из тетради»: компактная шапка и короткий kicker, data-toc у h2, details.more, table.stack-sm, ul.yt-times, .yt-tips, <code> в тестах, node tools/nw-math.mjs после правок. При расхождении с этим кратким списком прав CLAUDE.md):
- <body data-page="clase" data-notebook="<slug>">, <main id="content" class="wrap clase">.
- Скрипты внизу: ../assets/js/topics.js, ../assets/js/notebook.js, ../assets/js/app.js, ../assets/js/quiz.js, ../assets/js/notebook-page.js.
- Секции <section id="..."> с <h2> внутри, в таком порядке: urok («Что было на уроке»), obyasnyaem («Объясняем с нуля»), zadaniya («Решаем такие задания»), video («Видео на русском»), slovar («Словарик темы»), lovushki («Ловушки»), proverka («Проверь себя»), svyaz («Связанные уроки»); в конце <details class="parents"> «Для родителей». Перед секциями — шапка с h1, ES / VAL, датой урока, «что ты узнаешь».
- Термин: <b class="term">русский <i>español / valencià</i></b>.
- Пошаговый пример: <div class="steps"><div class="step"><span class="tag">Шаг</span><p>…</p></div>…</div> (кнопка «Следующий шаг» появляется сама).
- Видео: <div class="yt" data-yt="VIDEO_ID" data-start="СЕКУНДЫ" data-end="СЕКУНДЫ или пусто" data-title="…" data-channel="…" data-dur="м:сс"></div> и сразу за ним <p class="yt-why">зачем смотреть и что именно там объясняют</p>.
- Тест: <div class="check" data-save="final"><h3>…</h3><script type="application/json">[ … ]</script></div>. Элементы для quiz.js: {"type":"choice","q":"…","options":["…"],"answer":ИНДЕКС,"hint":"…","solution":"…"} | {"type":"number","q":"…","answer":"13/18" или "0,25" или ["3/2","1,5"],"tolerance":0.01 (необязательно),"hint":"…","solution":"…"} | {"type":"tf","q":"…","answer":true,"hint":"…","solution":"…"}. Числовой ответ проверяется гибко: 0,5 = 0.5 = 1/2, единицы в конце отбрасываются.
- Дроби в тексте: <span class="frac"><span class="n">3</span><span class="d">4</span></span>. Формула крупно: <div class="formula">…</div>. Заметки: <div class="note idea|life|watch"><b>Заголовок</b>текст</div>. Ловушка: <div class="trap"><p class="wrong"><span class="lbl">Так неправильно</span>…</p><p class="right"><span class="lbl">Так правильно</span>…</p></div>. Картинка: <figure class="figure"><svg viewBox=… role="img" aria-label="…">…</svg><figcaption>…</figcaption></figure>.
- Ссылки на основной курс: ../temas/<slug>.html#leccion-N.
`

const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['blocker', 'major', 'minor'] },
          kind: { type: 'string', enum: ['text', 'code', 'video'] },
          file: { type: 'string' },
          where: { type: 'string' },
          problem: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['severity', 'kind', 'file', 'problem', 'fix'],
      },
    },
  },
  required: ['summary', 'findings'],
}

const APPLY_SCHEMA = {
  type: 'object',
  properties: {
    applied: { type: 'array', items: { type: 'string' } },
    skipped: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['applied', 'skipped'],
}

// ───────────────────────── Каркас (один раз) ─────────────────────────
const INFRA_PROMPT = `
${SITE}
ТВОЯ ЗАДАЧА: построить каркас раздела «Из тетради» (пока без страниц тем — их сделают другие агенты параллельно, по твоему шаблону). Сначала внимательно прочитай: index.html, assets/js/{topics.js,app.js,lessons.js,quiz.js}, assets/css/styles.css, glosario.html, temas/semejanza.html и temas/pitagoras.html (пример страницы темы).
${REGISTRY_FORMAT}
${PAGE_CONTRACT}
СДЕЛАЙ:
1. assets/js/notebook.js — реестр в формате выше, пока temas: [] и pages: [] (страницы добавит этап сборки). Весь код раздела должен корректно работать и с пустым реестром, и с реестром без нужной записи (тогда заголовок страницы берётся из h1).
2. Подключи <script src=".../assets/js/notebook.js"></script> (с верным относительным путём) перед app.js на ВСЕХ существующих HTML-страницах: index.html, glosario.html, diagnostico.html, padres.html, temas/*.html.
3. assets/js/app.js: обобщи пути — страницы бывают в корне и на один уровень глубже (temas/, clase/); hrefRoot, hrefTopic должны работать из clase/ (../temas/slug.html); добавь hrefNotebook(slug) и hrefNotebookHub(). Шапка для data-page="clase" (заголовок из реестра или h1, подзаголовок es / val, без точек уроков) и data-page="clase-hub" («Из тетради»). Внизу страницы clase — понятная навигация: «← Все темы из тетради» и следующая страница той же школьной темы (если есть). Меню: строка «Из тетради» сразу после «На главную» и до 3 последних страниц раздела. Главная: после плашки «Сейчас в школе» — блок «Из тетради» с последней по дате страницей и кнопкой «Все темы из тетради»; пустой реестр — блок со ссылкой на раздел. Прогресс страниц раздела в том же localStorage под ключом "nb:<slug>" ({read: bool, stars: n}); не ломай существующие ключи.
4. Перенеси инициализацию пошаговых примеров (.steps / .step / кнопка «Следующий шаг») из lessons.js в app.js так, чтобы она работала на любой странице; на страницах temas/ поведение не должно измениться, двойной инициализации быть не должно.
5. assets/js/quiz.js: итоговый тест с data-save="final" на странице с data-notebook сохраняет звёзды в "nb:<slug>". Ничего больше в поведении quiz.js не меняй.
6. assets/js/notebook-page.js (подключается только на clase/*.html):
   a) оглавление — горизонтальная полоса чипов из section[id] > h2, липкая под верхней панелью, прокручивается пальцем, подсвечивает текущую секцию;
   b) видео-заглушка для .yt[data-yt]: превью https://i.ytimg.com/vi/ID/hqdefault.jpg (loading="lazy", alt), крупная кнопка ▶ (не меньше 64 px), подпись (название, канал, длительность, «смотри с м:сс до м:сс», если заданы start/end). По нажатию превью заменяется на iframe https://www.youtube-nocookie.com/embed/ID?autoplay=1&rel=0&playsinline=1&start=..&end=.. (16:9, адаптивный, allow="autoplay; encrypted-media; picture-in-picture; fullscreen", allowfullscreen, title). Под видео всегда ссылка «Открыть в YouTube» (https://www.youtube.com/watch?v=ID&t=Ns, target=_blank rel=noopener). Если превью не загрузилось (офлайн), показывается аккуратная текстовая карточка;
   c) отметка «прочитано» — когда пользователь долистал до секции proverka/конца страницы или прошёл тест.
7. clase/index.html (data-page="clase-hub"): вступление (что это за раздел: объяснения тем, которые проходили в школе, восстановленные по тетради; для ученика и родителей), группы по школьным темам (сначала тема с самой свежей датой), внутри — страницы по order; карточка: дата(ы) (с «≈», если approx), название, es / val, blurb, минуты чтения, «прочитано», звёзды. Пустое состояние.
8. assets/css/styles.css: стили для шапки страницы раздела, оглавления, секций (воздух между секциями), видео-карточки, .yt-why, таблицы словарика (класс .vocab), карточек раздела и блока на главной. Удобство чтения: длина строки текста не больше ~70 знаков, межстрочный интервал как сейчас, на планшете (≥ 768 px) текст можно чуть крупнее, если это не ломает старые темы; кнопки и ссылки-цели не меньше 44 px; без горизонтальной прокрутки на 360 px; SVG масштабируются; светлая и тёмная тема (prefers-color-scheme). Стиль — как у сайта (скруглённые карточки, акцентные цвета); для раздела можно свой акцентный цвет.
9. glosario.html: если 4-е поле записи содержит «/», ссылка ведёт по этому пути (например "clase/fracciones-suma"), иначе как сейчас temas/<slug>.html.
10. assets/js/topics.js: current: "algebra" (в школе сейчас «Tema 4 · Àlgebra»).
11. ${ROOT}/.claude/templates/clase.html — полный шаблон страницы темы по КОНТРАКТУ, на глубине clase/ (пути ../), с примерами каждого компонента (термин, заметка, формула, figure с inline SVG на currentColor/CSS-переменных, чтобы работало в тёмной теме, steps, .yt, таблица .vocab, trap, check с 3 вопросами разных типов, связанные уроки, details.parents) и HTML-комментариями-правилами для верстальщика. Скопированный в clase/ он должен отображаться без ошибок.
12. ${ROOT}/tools/: package.json ({"private": true, "type": "module", devDependencies: playwright}) и npm install в этой папке. Браузер: в ~/Library/Caches/ms-playwright уже лежит chromium-1248; если установленная версия playwright хочет другую ревизию — выбери версию playwright, которой подходит chromium-1248, либо запускай системный Chrome (channel: "chrome", /Applications/Google Chrome.app). Напиши tools/check-site.mjs:
   - сам поднимает статический сервер на корне репозитория (node http, свободный порт) либо берёт --base URL (для проверки живого сайта);
   - --pages a,b (по умолчанию: index.html, glosario.html, temas/pitagoras.html, clase/index.html и все clase/*.html из реестра и с диска);
   - устройства: телефон 360×800 и 390×844, планшет 768×1024, 820×1180 и 1180×820, светлая и тёмная тема (colorScheme), isMobile/hasTouch для телефонов и планшетов;
   - проверки на каждой странице и устройстве: ошибки консоли и pageerror, упавшие запросы к своему сайту (внешние i.ytimg.com/youtube — только предупреждение), горизонтальная прокрутка (scrollWidth > innerWidth + 1), видимый текст p/li/td/.step/.q-text не мельче 16 px, интерактивные цели (button, .navbtn, .opt, .row в меню, .toc a, .yt-кнопка, карточки) не меньше 44 px по высоте, SVG и таблицы не вылезают за ширину контейнера, все внутренние ссылки a[href] ведут на существующие файлы (якоря #leccion-N — на существующие номера уроков);
   - поведенческие проверки: «Следующий шаг» открывает шаги; в каждом .check — для choice/tf нажать верный вариант и увидеть «Да, верно.», для number ввести answer и увидеть «Да, верно.», плюс один заведомо неверный ответ даёт «Пока не то»; на clase-страницах клик по .yt превращает превью в iframe youtube-nocookie; меню открывается и его ссылки ведут на существующие страницы; на temas/pitagoras.html переход между уроками работает;
   - полностраничные скриншоты в tools/shots/<устройство>-<тема>/<страница>.png, отчёт tools/report.json и краткая сводка в stdout; код выхода ≠ 0 при ошибках.
13. .gitignore: добавь tools/shots/ и tools/report*.json (fotos/ и tools/node_modules/ уже там).
14. ${ROOT}/CLAUDE.md (по-русски): устройство сайта, обозначения, правила текста и терминов, раздел «Из тетради» (контракт страницы, формат реестра, где шаблон), как запускать node tools/check-site.mjs, правило «фото не коммитить», процесс «новые фото → workflow tetrad (.claude/workflows/tetrad.js)».
САМОПРОВЕРКА: скопируй шаблон во временный clase/_demo.html, прогони node tools/check-site.mjs по index.html, glosario.html, temas/pitagoras.html, clase/index.html, clase/_demo.html, посмотри несколько скриншотов (телефон и планшет), исправь найденное, затем удали clase/_demo.html. Ничего не коммить.
Верни краткий отчёт: какие файлы созданы/изменены, как запускать проверки, какая версия playwright и какой браузер, что осталось спорным.
`

const infraP = (async () => {
  if (!A.infra) return { skipped: true }
  const built = await agent(INFRA_PROMPT, { label: 'каркас: сборка', phase: 'Каркас', ...O_XHIGH })
  const review = await agent(`
${SITE}
Другой агент только что построил каркас раздела «Из тетради». Вот его отчёт:
---
${built}
---
ТВОЯ ЗАДАЧА — независимое ревью (ничего не правь сам). Посмотри git diff и новые файлы (assets/js/notebook.js, assets/js/notebook-page.js, clase/index.html, .claude/templates/clase.html, tools/check-site.mjs, CLAUDE.md, правки app.js/lessons.js/quiz.js/styles.css/glosario.html, теги скриптов во всех HTML).
Проверь:
1) регрессии старых тем: уроки листаются, «Следующий шаг» работает ровно один раз на клик, тесты и звёзды сохраняются, меню открывается из корня, temas/ и clase/, diagnostico.html работает;
2) корректность новых путей и пустого реестра; 3) шаблон соответствует контракту (ниже) и отображается без ошибок, если скопировать его во временный clase/_review.html (после проверки удали);
4) сам tools/check-site.mjs действительно проверяет то, что заявлено (нет ли «зелёного» результата, который ничего не проверяет);
5) удобство чтения на телефоне и планшете: прогони node tools/check-site.mjs и открой скриншоты (телефон 360, планшет 820 книжный и 1180 альбомный, тёмная тема) — оцени глазами.
${PAGE_CONTRACT}
Верни находки по схеме (kind: code для кода/вёрстки, text для текстов шаблона и CLAUDE.md). Только реальные проблемы, без вкусовщины.`, { label: 'каркас: ревью', phase: 'Каркас', schema: FINDINGS_SCHEMA, ...O_XHIGH })
  let fix = null
  if (review && review.findings && review.findings.length) {
    fix = await agent(`
${SITE}
Исправь находки ревью каркаса раздела «Из тетради» (файлы в ${ROOT}). Находки:
${JSON.stringify(review.findings, null, 2)}
После правок прогони node tools/check-site.mjs (если нужен демо-экземпляр шаблона — временный clase/_demo.html, потом удали) и убедись, что исправлено и ничего не сломано. Ничего не коммить. Верни, что применено и что пропущено (с причиной).`, { label: 'каркас: правки', phase: 'Каркас', schema: APPLY_SCHEMA, ...O_XHIGH })
  }
  return { built, review, fix }
})()

// ───────────────────────── Расшифровка ─────────────────────────
phase('Расшифровка')
const PHOTOS = `
ФОТО ТЕТРАДИ (только читать, никуда не копировать и не публиковать; подготовлены tools/prep-photos.sh):
- Полные фото в правильной ориентации: ${FD}/up/NN.jpg (номера по порядку; список: ls ${FD}/up).
- Фрагменты в полном разрешении (почерк мелкий, обязательно смотри их все): ${FD}/strips/ — для книжных фото NN-a, NN-b, NN-c (верх/середина/низ с перекрытием), для разворотов NN-L-a, NN-L-b, NN-R-a, NN-R-b (левая/правая страница, верх/низ).
Если нужно ещё крупнее, сделай свою вырезку утилитой ${ROOT}/tools/crop <in> <out> <x> <y> <w> <h> (пиксели от левого верхнего угла, EXIF-поворот учитывается) в папку ${WORK}/zoom/.
`
const readerPrompt = (who) => `
${SITE}
${PHOTOS}
ТВОЯ ЗАДАЧА — независимо расшифровать все фото тетради и понять, ЧТО ПРОХОДИЛИ НА УРОКАХ. Другой агент делает то же самое параллельно; не ищи его результат.
По каждому фото:
- дата (в тетради пишут д,м,гг, например 30,10,26), язык строк (ES или VAL);
- построчная расшифровка: сначала как написано (орфографию ученика сохраняй), затем в [квадратных скобках] нормальное чтение. Неразборчивое помечай [?: вариант1 / вариант2] с оценкой уверенности;
- формулы и вычисления полностью; рисунки — описание со всеми числами и подписями;
- задания: условие, данные, что спрашивают, что ученик сделал.
Потом ГЛАВНОЕ, по всей порции:
- какие темы и подтемы объясняла учительница; какие определения, формулы, приёмы; какие типы заданий дают;
- термины на испанском и валенсийском, которые встречаются (с переводом);
- что, похоже, ученику непонятно (как сигнал, без оценки);
- как сгруппировать фото в страницы-объяснения: одна страница = одна связная идея на 10–20 минут чтения; название страницы по-русски, по-испански и по-валенсийски.
Учти: часть заданий может быть из урока физики и химии (Física y Química) — отметь это, если похоже.
Запиши полный результат в ${WORK}/read-${who}.md (markdown). Верни короткую сводку: список тем и предлагаемых страниц с номерами фото.`

const reads = await parallel([
  () => agent(readerPrompt('fable'), { label: 'чтение: Fable xhigh', phase: 'Расшифровка', ...F_XHIGH }),
  () => agent(readerPrompt('opus'), { label: 'чтение: Opus xhigh', phase: 'Расшифровка', ...O_XHIGH }),
])

const REC_SCHEMA = {
  type: 'object',
  properties: {
    temas: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, n: { type: ['integer', 'null'] }, title: { type: 'string' }, es: { type: 'string' }, val: { type: 'string' } },
        required: ['id', 'title', 'es', 'val'],
      },
    },
    pages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          action: { type: 'string', enum: ['new', 'extend'] },
          tema: { type: 'string' },
          order: { type: 'integer' },
          title: { type: 'string' }, es: { type: 'string' }, val: { type: 'string' },
          dates: { type: 'array', items: { type: 'string' } },
          approx: { type: 'boolean' },
          photos: { type: 'array', items: { type: 'string' } },
          taught: { type: 'string', description: 'что объясняли на уроке: подтемы, определения, формулы, приёмы — подробно' },
          task_types: { type: 'array', items: { type: 'string' }, description: 'типы заданий с числами из тетради' },
          terms: { type: 'array', items: { type: 'object', properties: { ru: { type: 'string' }, es: { type: 'string' }, val: { type: 'string' } }, required: ['ru', 'es', 'val'] } },
          unclear_signals: { type: 'array', items: { type: 'string' } },
          related_site: { type: 'array', items: { type: 'string' }, description: 'temas/<slug>.html#leccion-N с пояснением' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          open_questions: { type: 'array', items: { type: 'string' } },
        },
        required: ['slug', 'action', 'tema', 'order', 'title', 'es', 'val', 'dates', 'photos', 'taught', 'task_types', 'terms', 'confidence'],
      },
    },
    notes: { type: 'string' },
  },
  required: ['temas', 'pages', 'notes'],
}

const rec = await agent(`
${SITE}
${PHOTOS}
Два агента независимо расшифровали фото: ${WORK}/read-fable.md и ${WORK}/read-opus.md. Их сводки:
--- Fable ---
${reads[0] || '(нет результата)'}
--- Opus ---
${reads[1] || '(нет результата)'}
Третье, предварительное мнение главного агента (может быть неверным, используй как ещё один голос):
${PRELIM}
ТВОЯ ЗАДАЧА — сверка и итоговый план страниц.
1. Сравни обе расшифровки. Все расхождения и неразборчивые места проверь сам прямо на фото и фрагментах (делай вырезки крупнее, если нужно). Реши, как правильно; где решить нельзя — оставь варианты.
2. Определи школьные темы (temas) и страницы. Одна страница = одна связная идея на 10–20 минут чтения. slug — латиницей по-испански через дефис (например fracciones-suma, unidades-volumen, lenguaje-algebraico). Номер школьной темы n ставь только если он виден в тетради.
3. Прочитай ${ROOT}/assets/js/notebook.js (если есть): если тема продолжает уже существующую страницу — action "extend" с её slug, иначе "new".
4. Для related_site открой подходящие temas/<slug>.html (fracciones, decimales, proporcionalidad, medida, volumen, algebra, ecuaciones, potencias и др.) и найди конкретные номера уроков (section.lesson по порядку, нумерация с 1, якорь #leccion-N).
5. confidence: high — тема ясна; medium — тема ясна, но часть деталей неразборчива; low — непонятно, какая вообще тема (тогда процесс остановится и спросит родителя).
6. Запиши итог в ${WORK}/transcripcion.md: сводная расшифровка по фото (как прочитано + нормальное чтение), решения по спорным местам, план страниц.
Верни структуру по схеме. В taught и task_types пиши подробно и с числами из тетради: по ним будут писать объяснения.`, { label: 'сверка: Fable xhigh', phase: 'Расшифровка', schema: REC_SCHEMA, ...F_XHIGH })

if (!rec || !rec.pages || !rec.pages.length) {
  const infra = await infraP
  return { stage: 'decipher-failed', reads, rec, infra }
}
log('Страниц по плану: ' + rec.pages.length + ' — ' + rec.pages.map(p => p.slug + ' (' + p.confidence + ')').join(', '))
if (rec.pages.some(p => p.confidence === 'low') && !A.forceLow) {
  const infra = await infraP
  return { stage: 'need-user', rec, infra }
}

// ───────────────────────── Страницы ─────────────────────────
phase('Страницы')
const VID_ITEM = {
  type: 'object',
  properties: {
    id: { type: 'string' }, title: { type: 'string' }, channel: { type: 'string' }, duration: { type: 'string' },
    start_sec: { type: 'integer' }, end_sec: { type: ['integer', 'null'] },
    covers: { type: 'string' }, why_watch: { type: 'string' },
    oembed_status: { type: 'integer' }, language_evidence: { type: 'string' },
  },
  required: ['id', 'title', 'channel', 'duration', 'start_sec', 'covers', 'why_watch', 'oembed_status', 'language_evidence'],
}
const VID_SCHEMA = {
  type: 'object',
  properties: { primary: VID_ITEM, backup: { anyOf: [VID_ITEM, { type: 'null' }] }, notes: { type: 'string' } },
  required: ['primary', 'notes'],
}
const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    registry: {
      type: 'object',
      properties: {
        slug: { type: 'string' }, tema: { type: 'string' }, order: { type: 'integer' }, dates: { type: 'array', items: { type: 'string' } }, approx: { type: 'boolean' },
        title: { type: 'string' }, es: { type: 'string' }, val: { type: 'string' }, blurb: { type: 'string' }, related: { type: 'array', items: { type: 'string' } }, minutes: { type: 'integer' },
      },
      required: ['slug', 'tema', 'order', 'dates', 'title', 'es', 'val', 'blurb', 'related', 'minutes'],
    },
    glossary: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: '[ru, es, val, "clase/<slug>"]' },
    needs: { type: 'string', description: 'что нужно поправить в общих файлах (CSS/JS), если нужно' },
    selfcheck: { type: 'string' },
  },
  required: ['file', 'registry', 'glossary', 'selfcheck'],
}

const pageInfo = (p) => JSON.stringify(p, null, 2)
const temaOf = (p) => (rec.temas || []).find(t => t.id === p.tema) || { id: p.tema }

const results = await pipeline(
  rec.pages,
  async (p) => {
    const dir = WORK + '/' + p.slug
    const [vid, content] = await parallel([
      () => agent(`
${SITE}
ТВОЯ ЗАДАЧА — подобрать видео на YouTube НА РУССКОМ ЯЗЫКЕ к странице раздела «Из тетради».
Страница (план):
${pageInfo(p)}
Школьная тема: ${JSON.stringify(temaOf(p))}
ТРЕБОВАНИЯ:
- Только русский язык: название, канал и речь. Испанские, английские, украинские и прочие видео не подходят.
- Видео объясняет именно эту тему на уровне ученика, который ничего не понимает. Соответствие российской школе: объём и единицы объёма — 5 класс; дроби, проценты, десятичные — 5–6 класс; буквенные выражения/математический язык — 5 и 7 класс; плотность — физика 7 класс.
- Лучше школьные каналы (например InternetUrok, Инфоурок, GetAClass, Фоксфорд, Skysmart, «Математика с нуля» и т.п. — только как ориентир, проверяй сам), 3–15 минут, без Shorts, спокойная подача. Если нужная часть — фрагмент длинного видео, укажи start_sec/end_sec.
- Нужны основное видео и запасное (другой канал).
КАК ИСКАТЬ И ПРОВЕРЯТЬ:
- Загрузи инструмент поиска: ToolSearch с запросом "select:WebSearch". Ищи по-русски (например «сложение дробей с разными знаменателями видеоурок 5 класс»), можно с site:youtube.com. Сделай несколько разных запросов.
- КАЖДЫЙ кандидат проверь: curl -s -o /dev/null -w "%{http_code}" "https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=ID&format=json" должен вернуть 200 (видео существует и разрешено встраивание); вторым запросом возьми title и author_name. Длительность и язык попробуй получить со страницы: curl -sL -H "Accept-Language: ru" "https://www.youtube.com/watch?v=ID" и поиск "lengthSeconds" / "description" в ответе.
- НИКОГДА не выдумывай ID. В ответе только видео, для которых в этой сессии получен код 200.
Сохрани результат также в ${dir}/videos.json (mkdir -p). Верни по схеме.`, { label: 'видео: ' + p.slug, phase: 'Страницы', schema: VID_SCHEMA, ...F_HIGH }),
      () => agent(`
${SITE}
${TEXT_RULES}
ТВОЯ ЗАДАЧА — написать полный текст страницы-объяснения раздела «Из тетради» (русский язык). Вёрстку сделает другой агент по твоему тексту, поэтому текст должен быть полным и готовым.
План страницы (результат расшифровки тетради):
${pageInfo(p)}
Школьная тема: ${JSON.stringify(temaOf(p))}
Сводная расшифровка всей порции: ${WORK}/transcripcion.md (прочитай свою часть). Фото этой страницы можно посмотреть: ${FD}/up/ и ${FD}/strips/ (номера в photos).
Для стиля и ссылок прочитай подходящие темы основного курса в ${ROOT}/temas/ (их уроки — section.lesson по порядку, якорь #leccion-N) и glosario.html (уже принятые термины ES/VAL).
${PAGE_CONTRACT}
Запиши ${dir}/content.md (mkdir -p) строго с такими разделами:
## Шапка — заголовок RU; ES / VAL; дата(ы) урока как в плане; «Что ты узнаешь» — 3 пункта; минуты чтения.
## Что было на уроке — коротко и понятно, что объясняла учительница (по тетради): определения, формулы, типы заданий. Без фото, без оценок ученика.
## Объясняем с нуля — 3–6 блоков. В каждом: подзаголовок; текст по правилам; термины в виде **русский** (español / valencià); картинки как [РИСУНОК: точное описание, что нарисовать, все числа, подписи, что закрасить]; крупные формулы как [ФОРМУЛА: …]; заметки как [ЗАМЕТКА idea|life|watch: заголовок — текст].
## Решаем такие задания — 3–6 заданий того же типа, что в тетради (сначала с числами из тетради), каждое по шагам: «Шаг-тег: текст». Условие можно дать по-испански/по-валенсийски с переводом, как в школе.
## Словарик темы — таблица | русский | español | valencià |.
## Ловушки — 3–5 пар «Так неправильно → Так правильно»; учти сигналы непонимания из плана (unclear_signals), но без упоминания ученика.
## Проверь себя — JSON-массив из 6–8 вопросов в формате quiz.js (из контракта), разных типов, от простого к сложному, с hint и solution. ВСЕ ответы пересчитай кодом (node -e или python3) и убедись, что answer совпадает.
## Связанные уроки — 2–5 ссылок вида ../temas/<slug>.html#leccion-N с названием урока (номера проверь по файлам).
## Для родителей — 2–4 коротких абзаца: о чём спросить ученика, как проверить понимание дома, как эта тема называется в российской школе и в каком классе её проходят, на каком языке (ES/VAL) записано в тетради.
Укажи также, в каком месте секции «Видео на русском» уместно сказать, что именно посмотреть (видео подберёт другой агент).
Верни короткую сводку: сколько блоков, рисунков, заданий и вопросов, какие термины.`, { label: 'текст: ' + p.slug, phase: 'Страницы', ...F_HIGH }),
    ])
    return { p, vid, content, dir }
  },
  async (r) => {
    const infra = await infraP
    const built = await agent(`
${SITE}
${PAGE_CONTRACT}
ТВОЯ ЗАДАЧА — сверстать страницу ${ROOT}/clase/${r.p.slug}.html раздела «Из тетради».
${r.p.action === 'extend' ? 'Страница уже существует: дополни её новыми материалами, сохранив прежнее содержание и структуру.' : 'Создай новую страницу.'}
Источники:
- текст: ${r.dir}/content.md (сводка автора: ${r.content || '(нет)'}) — переноси полностью и бережно, ничего не выкидывай и не переписывай смысл;
- видео: ${r.dir}/videos.json и данные ${JSON.stringify(r.vid)} — основное и запасное видео в секцию video, к каждому .yt-why;
- план страницы: ${pageInfo(r.p)};
- эталон: ${ROOT}/.claude/templates/clase.html и ${ROOT}/CLAUDE.md (созданы этапом каркаса; отчёт каркаса: ${infra && infra.built ? String(infra.built).slice(0, 1500) : 'каркас уже был'}), стили assets/css/styles.css, поведение assets/js/notebook-page.js.
ВАЖНО:
- Пиши ТОЛЬКО файл clase/${r.p.slug}.html. Общие файлы (assets/js/*.js, styles.css, notebook.js, glosario.html, index.html) не трогай — параллельно работают другие верстальщики. Если для страницы не хватает стиля, используй существующие классы, а потребность опиши в поле needs.
- Каждый [РИСУНОК] — аккуратный inline SVG: точная геометрия и числа из текста; viewBox; цвета через currentColor и CSS-переменные (var(--accent), var(--line), var(--card)), чтобы работало в тёмной теме; подписи крупные (на телефоне 360 px читаются); role="img" и aria-label; без внешних картинок.
- JSON тестов проверь: node -e (JSON.parse) и пересчитай числовые ответы.
- Проверь страницу: node ${ROOT}/tools/check-site.mjs --pages clase/${r.p.slug}.html (если запись в реестре ещё не добавлена, это нормально: заголовок берётся из h1). Посмотри скриншоты телефона 360 и планшета 820 и исправь проблемы своей страницы.
Верни по схеме: запись для реестра (формат ниже), записи словаря [ru, es, val, "clase/${r.p.slug}"] для новых терминов, needs, итог самопроверки.
${REGISTRY_FORMAT}`, { label: 'вёрстка: ' + r.p.slug, phase: 'Страницы', schema: BUILD_SCHEMA, ...O_XHIGH })
    return { ...r, built }
  },
  async (r) => {
    const review = await agent(`
${SITE}
${TEXT_RULES}
ТВОЯ ЗАДАЧА — независимое ревью математики и полноты страницы ${ROOT}/clase/${r.p.slug}.html (ничего не правь сам).
План страницы (что было в тетради): ${pageInfo(r.p)}
Сводная расшифровка: ${WORK}/transcripcion.md. Фото этой страницы: ${FD}/up/ и ${FD}/strips/ (номера в photos) — посмотри их сам.
Проверь:
1) ПОЛНОТА: всё, что по тетради объясняли на уроке (подтемы, формулы, приёмы, типы заданий), объяснено на странице. Перечисли, чего не хватает.
2) МАТЕМАТИКА: каждое утверждение, пример, шаг, подписи и числа на SVG-рисунках верны. Пересчитай всё кодом (node/python3).
3) ТЕСТ: каждый ответ в JSON пересчитан кодом; варианты choice однозначны; hint и solution соответствуют ответу; числовые ответы в школьном формате принимаются.
4) ТЕРМИНЫ: испанский и валенсийский написаны правильно (орфография, акценты), соответствуют школьным.
5) ПОДАЧА «С НУЛЯ»: нет необъяснённых слов и скачков; бытовые ситуации есть; «почему» объяснено; тон добрый, без разбора «ошибок ученика».
6) Русский язык и опечатки.
Верни находки по схеме: kind "text" для текста и математики, "code" для разметки и SVG. В fix — точная формулировка замены.`, { label: 'ревью: ' + r.p.slug, phase: 'Страницы', schema: FINDINGS_SCHEMA, ...O_XHIGH })
    return { ...r, review }
  },
  async (r) => {
    const f = (r.review && r.review.findings) || []
    if (!f.length) return { ...r, fix: null }
    const fix = await agent(`
${SITE}
${TEXT_RULES}
${PAGE_CONTRACT}
Исправь страницу ${ROOT}/clase/${r.p.slug}.html по находкам ревью. Меняй только этот файл. Сохраняй разметку и классы; рисунки SVG правь аккуратно (числа и подписи), JSON теста после правок проверь node -e и пересчитай ответы.
Находки:
${JSON.stringify(f, null, 2)}
Верни, что применено и что пропущено (с причиной).`, { label: 'правки: ' + r.p.slug, phase: 'Страницы', schema: APPLY_SCHEMA, ...F_HIGH })
    return { ...r, fix }
  },
)

const done = results.filter(Boolean)
log('Страниц сверстано: ' + done.length + ' из ' + rec.pages.length)

// ───────────────────────── Сборка ─────────────────────────
phase('Сборка')
await infraP
const integ = await agent(`
${SITE}
${REGISTRY_FORMAT}
ТВОЯ ЗАДАЧА — собрать порцию в общий сайт (${ROOT}).
1. Добавь в assets/js/notebook.js школьные темы и записи страниц (слей с тем, что уже есть; не дублируй):
temas: ${JSON.stringify(rec.temas)}
pages: ${JSON.stringify(done.map(r => r.built && r.built.registry).filter(Boolean))}
2. Добавь в glosario.html (массив WORDS) новые термины, не дублируя существующие (если слово уже есть со ссылкой на temas/, оставь его): ${JSON.stringify(done.flatMap(r => (r.built && r.built.glossary) || []))}
3. Потребности верстальщиков в общих стилях/скриптах (реши, что действительно нужно, и сделай аккуратно, не ломая старые темы): ${JSON.stringify(done.map(r => ({ slug: r.p.slug, needs: r.built && r.built.needs })).filter(x => x.needs))}
4. Проверь, что все страницы есть в реестре и файлы существуют: ${JSON.stringify(done.map(r => 'clase/' + r.p.slug + '.html'))}; что страница раздела clase/index.html, блок на главной и меню показывают их правильно; в CLAUDE.md при необходимости обнови описание.
5. Прогони node tools/check-site.mjs (все страницы), посмотри скриншоты clase/index.html и index.html на телефоне и планшете, исправь найденное в общих файлах.
Ничего не коммить. Верни краткий отчёт.`, { label: 'сборка', phase: 'Сборка', ...O_XHIGH })

// ───────────────────────── Ревью порции ─────────────────────────
phase('Ревью')
const pageFiles = done.map(r => 'clase/' + r.p.slug + '.html')
const reviewVideos = () => agent(`
${SITE}
ТВОЯ ЗАДАЧА — независимая проверка всех видео на страницах: ${JSON.stringify(pageFiles)} (в ${ROOT}). Ничего не правь сам.
Для каждого .yt[data-yt] на каждой странице:
- curl oEmbed: https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=ID&format=json → должно быть 200; возьми title и author_name;
- видео на РУССКОМ языке (название, канал; по возможности описание со страницы watch: curl -sL -H "Accept-Language: ru" "https://www.youtube.com/watch?v=ID");
- видео действительно про тему страницы и подходит ученику, который ничего не понимает; data-start/data-end попадают в длительность (lengthSeconds) и указывают на нужный фрагмент;
- data-title, data-channel, data-dur соответствуют действительности; превью https://i.ytimg.com/vi/ID/hqdefault.jpg отвечает 200;
- .yt-why честно описывает, что в видео.
Если видео не годится — найди замену сам (ToolSearch "select:WebSearch", поиск по-русски), проверь её тем же способом и укажи в fix точные новые атрибуты. Никогда не выдумывай ID.
Верни находки по схеме с kind "video".`, { label: 'ревью: видео', phase: 'Ревью', schema: FINDINGS_SCHEMA, ...O_XHIGH })
const reviewLayout = () => agent(`
${SITE}
${PAGE_CONTRACT}
ТВОЯ ЗАДАЧА — независимая проверка вёрстки и удобства чтения через Playwright (ничего не правь сам).
1. Прогони node ${ROOT}/tools/check-site.mjs (все страницы) и прочитай tools/report.json.
2. Открой и оцени глазами скриншоты: каждая страница ${JSON.stringify(pageFiles)}, clase/index.html, index.html (блок «Из тетради»), меню — на телефоне 360 и 390, планшете 768 и 820 книжный и 1180 альбомный; тёмную тему — хотя бы для двух страниц. Критерии: комфортно читать (размер шрифта, длина строки, воздух), ничего не мелко и не слиплось, рисунки читаются на телефоне, оглавление не мешает, видео-превью выглядит аккуратно, кнопки удобно нажимать пальцем.
3. Регрессии старых тем: temas/pitagoras.html и ещё одна тема — уроки листаются, шаги и тесты работают.
4. Если check-site.mjs чего-то из заявленного не проверяет — это тоже находка (kind code).
Верни находки по схеме: kind "code" для CSS/JS/разметки, "text" для текста.`, { label: 'ревью: вёрстка', phase: 'Ревью', schema: FINDINGS_SCHEMA, ...O_XHIGH })

const rounds = []
let lastV = null, lastL = null
const MAXR = A.rounds || 3
for (let round = 1; round <= MAXR; round++) {
  const [v, l] = await parallel([
    () => (round === 1 || (lastV && lastV.findings.length) ? reviewVideos() : Promise.resolve({ summary: 'без изменений', findings: [] })),
    () => reviewLayout(),
  ])
  lastV = v || { summary: 'ревью видео не выполнено', findings: [] }
  lastL = l || { summary: 'ревью вёрстки не выполнено', findings: [] }
  const all = [...lastV.findings, ...lastL.findings].filter(f => f.severity !== 'minor' || round === 1)
  rounds.push({ round, videos: lastV.summary, layout: lastL.summary, count: all.length })
  log('Ревью, круг ' + round + ': находок ' + all.length)
  if (!all.length || round === MAXR) break
  const codeF = all.filter(f => f.kind !== 'text')
  const textF = all.filter(f => f.kind === 'text')
  if (codeF.length) {
    await agent(`
${SITE}
${PAGE_CONTRACT}
Исправь находки ревью (код, вёрстка, видео) в ${ROOT}. Видео-находки — это замена атрибутов .yt и текста .yt-why на странице ровно как указано в fix. Не ломай старые темы. После правок прогони node tools/check-site.mjs и убедись, что исправлено. Ничего не коммить.
Находки:
${JSON.stringify(codeF, null, 2)}
Верни, что применено и что пропущено.`, { label: 'правки кода, круг ' + round, phase: 'Ревью', schema: APPLY_SCHEMA, ...O_XHIGH })
  }
  if (textF.length) {
    await agent(`
${SITE}
${TEXT_RULES}
Исправь текстовые находки ревью в файлах ${ROOT}/clase/*.html (разметку не ломай; JSON тестов после правок проверь node -e).
Находки:
${JSON.stringify(textF, null, 2)}
Верни, что применено и что пропущено.`, { label: 'правки текста, круг ' + round, phase: 'Ревью', schema: APPLY_SCHEMA, ...F_HIGH })
  }
}

const infra = await infraP
return {
  stage: 'done',
  temas: rec.temas,
  notes: rec.notes,
  pages: done.map(r => ({
    slug: r.p.slug,
    title: r.p.title,
    confidence: r.p.confidence,
    open_questions: r.p.open_questions || [],
    videos: r.vid ? { primary: r.vid.primary && (r.vid.primary.id + ' — ' + r.vid.primary.title + ' (' + r.vid.primary.channel + ')'), backup: r.vid.backup && (r.vid.backup.id + ' — ' + r.vid.backup.title) } : null,
    review_findings: (r.review && r.review.findings && r.review.findings.length) || 0,
    fix: r.fix,
  })),
  missing: rec.pages.filter(p => !done.find(r => r.p.slug === p.slug)).map(p => p.slug),
  integration: integ,
  review_rounds: rounds,
  remaining: [...((lastV && lastV.findings) || []), ...((lastL && lastL.findings) || [])],
  infra: infra && infra.built ? { report: String(infra.built).slice(0, 3000), review: infra.review && infra.review.summary } : infra,
}
