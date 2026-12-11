/*
  Реестр раздела «Из тетради» (clase/).

  temas — школьные темы, как они названы в тетради:
    { id: "fracciones", n: 3, title: "Дроби", es: "Fracciones", val: "Fraccions" }
    n — номер темы в школе, если он виден в тетради («Tema 4 · Àlgebra» → 4), иначе null.

  pages — страницы-объяснения, по одной на каждую восстановленную тему урока:
    { slug: "fracciones-suma", tema: "fracciones", order: 1,
      dates: ["2026-10-16"], approx: true,
      title: "Сложение и вычитание дробей", es: "Suma y resta de fracciones", val: "Suma i resta de fraccions",
      blurb: "Одна фраза для карточки", related: ["fracciones"], minutes: 15 }
    slug    — имя файла clase/<slug>.html;
    tema    — id из temas;
    order   — порядок страницы внутри школьной темы;
    dates   — ISO-даты уроков по тетради; approx: true, если дата прочитана неуверенно;
              [] — даты в тетради не видно (карточка покажет «дата не видна»);
    related — slug'и тем основного курса (temas/<slug>.html);
    minutes — сколько минут читать.
    cheatsheet — true у шпаргалки с ответами (не объяснение): её нет на главной и в меню, только в разделе.
              На главной и в меню первой идёт страница с самой свежей датой, в один день — с меньшим order.
    blurb  — между числом и единицей или знаком пишем   («1 %», «3.600 kg»): иначе на телефоне
              строка рвётся посередине (check-site об этом предупреждает).

  Пустой реестр — нормальное состояние: сайт и раздел работают и без записей.
*/
window.ESO_NOTEBOOK = {
  temas: [
    { id: "fracciones", n: null, title: "Дроби, десятичные дроби и проценты", es: "Fracciones, decimales y porcentajes", val: "Fraccions, decimals i percentatges" },
    { id: "volumen", n: null, title: "Объём, литры и плотность", es: "Volumen, capacidad y densidad", val: "Volum, capacitat i densitat" },
    { id: "algebra", n: 4, title: "Алгебра", es: "Álgebra", val: "Àlgebra" }
  ],
  pages: [
    /* ---------- Дроби, десятичные дроби и проценты ---------- */
    { slug: "fracciones-equivalentes", tema: "fracciones", order: 1, dates: ["2026-10-30"], approx: false,
      title: "Равные дроби: расширяем и сокращаем", es: "Fracciones equivalentes: amplificar y simplificar", val: "Fraccions equivalents: amplificar i simplificar",
      blurb: "Почему 1/5 и 2/10 — одно и то же, как найти пропущенное число в цепочке дробей и как сократить ответ до конца.",
      related: ["fracciones", "divisibilidad", "multiplicacion"], minutes: 15 },
    { slug: "fracciones-suma", tema: "fracciones", order: 2, dates: ["2026-10-16", "2026-10-30"], approx: true,
      title: "Сложение и вычитание дробей", es: "Suma y resta de fracciones", val: "Suma i resta de fraccions",
      blurb: "Как складывать и вычитать дроби с разными знаменателями: общий знаменатель через m.c.m., рисунок из тетради на 12 клетках и аккуратная цепочка равенств до сокращённого ответа.",
      related: ["fracciones", "divisibilidad"], minutes: 20 },
    { slug: "fracciones-multiplicacion", tema: "fracciones", order: 3, dates: ["2026-10-16"], approx: true,
      title: "Умножение дробей", es: "Multiplicación de fracciones", val: "Multiplicació de fraccions",
      blurb: "Почему дроби умножают «верх на верх, низ на низ»: рисуем прямоугольник из клеток, сокращаем ответ и не путаем умножение со сложением.",
      related: ["fracciones", "multiplicacion", "areas"], minutes: 30 },
    { slug: "fracciones-operaciones-combinadas", tema: "fracciones", order: 4, dates: ["2026-10-16", "2026-10-30"], approx: true,
      title: "Порядок действий с дробями", es: "Operaciones combinadas con fracciones", val: "Operacions combinades amb fraccions",
      blurb: "Что считать первым, если в строке есть и «·», и «+»: три шага на двух примерах из тетради.",
      related: ["fracciones", "naturales", "divisibilidad"], minutes: 15 },
    { slug: "decimal-fraccion", tema: "fracciones", order: 5, dates: ["2026-10-30"], approx: false,
      title: "Десятичная дробь ↔ обыкновенная", es: "De decimal a fracción y de fracción a decimal", val: "De decimal a fracció i de fracció a decimal",
      blurb: "Как число с запятой записать дробью и как дробь превратить в число с запятой — делением.",
      related: ["decimales", "fracciones", "division"], minutes: 18 },
    { slug: "porcentaje-cantidad", tema: "fracciones", order: 6, dates: ["2026-10-30"], approx: false,
      title: "Процент от числа", es: "Porcentaje de una cantidad", val: "Percentatge d'una quantitat",
      blurb: "Что значит «10\u00a0% de 140»: процент — одна клетка из ста, сначала находим 1\u00a0%, потом берём сколько нужно; быстрые 10\u00a0%, 25\u00a0% и 50\u00a0%.",
      related: ["proporcionalidad", "fracciones", "division", "decimales"], minutes: 18 },
    /* на развороте даты нет: по соседним страницам — между 30 октября и 5 ноября */
    { slug: "fraccion-cantidad", tema: "fracciones", order: 7, dates: [], approx: false,
      title: "Задачи: дробь от числа", es: "Fracción de una cantidad", val: "Fracció d'una quantitat",
      blurb: "Как найти часть от всего: 1/3 от 51.000, 4/9 от 3.600\u00a0kg. Делим на знаменатель, умножаем на числитель, «de» — это знак умножения.",
      related: ["fracciones", "division", "multiplicacion", "decimales"], minutes: 15 },
    { slug: "fraccion-total", tema: "fracciones", order: 8, dates: [], approx: false,
      title: "Задачи: по части найти целое", es: "Calcular el total conociendo una parte", val: "Calcular el total coneixent una part",
      blurb: "Знаешь, сколько стоят 2/5 пиццы, — находишь цену всей: делим на числитель, умножаем на знаменатель, рисуем полоску.",
      related: ["fracciones", "proporcionalidad", "division"], minutes: 30 },

    /* ---------- Объём, литры и плотность ---------- */
    { slug: "volumen-cubo-ortoedro", tema: "volumen", order: 1, dates: ["2026-11-05"], approx: false,
      title: "Объём куба и коробки", es: "Volumen del cubo y del ortoedro", val: "Volum del cub i de l'ortoedre",
      blurb: "Объём — это число кубиков. Коробка: ширина × длина × высота. Куб: a\u00a0·\u00a0a\u00a0·\u00a0a = a³.",
      related: ["volumen", "potencias", "multiplicacion"], minutes: 20 },
    { slug: "volumen-cilindro", tema: "volumen", order: 2, dates: ["2026-11-05"], approx: false,
      title: "Объём цилиндра", es: "Volumen del cilindro", val: "Volum del cilindre",
      blurb: "Формула V = π\u00a0·\u00a0r²\u00a0·\u00a0h: что взять, радиус или диаметр, в каком порядке считать и как записать ответ в cm³, m³ и литрах.",
      related: ["volumen", "areas", "triangulos", "potencias", "decimales"], minutes: 15 },
    { slug: "unidades-volumen", tema: "volumen", order: 3, dates: ["2026-11-05"], approx: false,
      title: "Единицы объёма и литры", es: "Unidades de volumen y capacidad", val: "Unitats de volum i capacitat",
      blurb: "Лесенка m³ → dm³ → cm³: каждая ступенька — 1000. И почему литр — это тот же dm³.",
      related: ["medida", "decimales", "division", "volumen"], minutes: 20 },
    /* дата не видна: урок после 5 ноября */
    { slug: "densidad", tema: "volumen", order: 4, dates: [], approx: false,
      title: "Плотность: плавает или тонет?", es: "Densidad: ¿flota o se hunde?", val: "Densitat: sura o s'afona?",
      blurb: "Сколько граммов в одном кубике и почему одно плавает, а другое тонет.",
      related: ["volumen", "medida", "division", "proporcionalidad", "decimales"], minutes: 20 },

    /* ---------- Tema 4 · Алгебра ---------- */
    { slug: "lenguaje-algebraico", tema: "algebra", order: 1, dates: ["2026-12-01"], approx: true,
      title: "Язык алгебры: буквы вместо чисел", es: "Lenguaje algebraico", val: "Llenguatge algebraic",
      blurb: "Что значат 2b, n\u00a0+\u00a07 и 6x\u00a0+\u00a020 и как испанскую фразу превратить в запись с буквой.",
      related: ["algebra", "fracciones", "naturales"], minutes: 20 },
    /* рабочий лист 10.12: одночлены, скобки, весы — подробные страницы по пунктам листа */
    { slug: "monomios-suma-resta", tema: "algebra", order: 2, dates: ["2026-12-10"], approx: true,
      title: "Подобные одночлены: складываем и вычитаем", es: "Monomios semejantes: suma y resta", val: "Monomis semblants: suma i resta",
      blurb: "Какие одночлены можно складывать и вычитать, что вписать в серые рамки листа и как решать задания 8 и\u00a09.",
      related: ["algebra", "enteros", "fracciones"], minutes: 20 },
    { slug: "monomios-producto-division", tema: "algebra", order: 3, dates: ["2026-12-10"], approx: true,
      title: "Умножение, деление и степень одночленов", es: "Producto, división y potencia de monomios", val: "Producte, divisió i potència de monomis",
      blurb: "Три таблицы с листа: при умножении показатели складываем, при делении вычитаем, при возведении в степень умножаем. И готовые фразы для серых рамок.",
      related: ["algebra", "potencias", "enteros"], minutes: 20 },
    { slug: "parentesis-signos", tema: "algebra", order: 4, dates: ["2026-12-10"], approx: true,
      title: "Раскрываем скобки: плюс и минус перед скобкой", es: "Eliminar paréntesis", val: "Eliminar parèntesis",
      blurb: "Плюс перед скобкой — знаки внутри остаются. Минус — каждый знак меняется на противоположный. Задание 10 рабочего листа по шагам.",
      related: ["algebra", "enteros", "naturales"], minutes: 20 },
    { slug: "propiedad-distributiva", tema: "algebra", order: 5, dates: ["2026-12-10"], approx: true,
      title: "Число перед скобкой: распределительное свойство", es: "Propiedad distributiva", val: "Propietat distributiva",
      blurb: "Число перед скобкой умножают на каждое слагаемое: 2 · (3x − 2) = 6x − 4. С минусом, без точки и все пять пунктов задания 11.",
      related: ["algebra", "multiplicacion", "enteros"], minutes: 15 },
    { slug: "balanzas-ecuaciones", tema: "algebra", order: 6, dates: ["2026-12-10"], approx: true,
      title: "Весы и уравнение: что лежит в коробке?", es: "Balanzas y ecuaciones", val: "Balances i equacions",
      blurb: "Весы стоят ровно — это знак «=». Коробка — это x, светлый шар — +1, тёмный — −1. Узнаём, что лежит в коробке, и записываем весы уравнением.",
      related: ["ecuaciones", "enteros", "algebra"], minutes: 20 },
    /* временная шпаргалка к рабочему листу 10.12: ответы ко всем пунктам и ссылки на подробные страницы (order 2–6).
       cheatsheet: true — это не объяснение: на главной и в меню её нет (там начало цепочки — order 2), она только в разделе */
    { slug: "ficha-algebra", tema: "algebra", order: 9, dates: ["2026-12-10"], approx: true, cheatsheet: true,
      title: "Лист по алгебре: правила и ответы", es: "Monomios, paréntesis y balanzas", val: "Monomis, parèntesis i balances",
      blurb: "Шпаргалка к листу: что вписать в серые рамки, как складывать и умножать одночлены, раскрывать скобки и решать весы. Ответы ко всем пунктам.",
      related: ["algebra", "potencias", "ecuaciones"], minutes: 15 }
  ]
};
