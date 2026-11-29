export type Lang = "EN" | "HY" | "RU";
export const REPO_URL = "https://github.com/drunkmusk/sat-academy-demo";

type Copy = {
  nav: { features: string; how: string; contact: string; login: string; open: string };
  eyebrow: string;
  headline: string;
  sub: string;
  ctaPrimary: string;
  ctaSecondary: string;
  stats: [string, string][];
  featuresTitle: string;
  features: [string, string][];
  howTitle: string;
  steps: [string, string][];
  ctaTitle: string;
  ctaText: string;
  ctaButton: string;
  footer: string;
};

export const COPY: Record<Lang, Copy> = {
  EN: {
    nav: { features: "What you get", how: "How it works", contact: "Contact", login: "Log in", open: "Open workspace" },
    eyebrow: "SAT MATH · PRACTICE PLATFORM DEMO",
    headline: "Reach your best SAT Math score.",
    sub: "Practice with original sample questions in a Bluebook-style test player, learn from step-by-step explanations, and watch your progress grow.",
    ctaPrimary: "Log in",
    ctaSecondary: "View the source on GitHub",
    stats: [
      ["Demo", "Original sample content"],
      ["Admin · Teacher · Student", "Try every role"],
      ["EN · RU · ARM", "In your language"],
    ],
    featuresTitle: "Everything you need to practice with confidence",
    features: [
      ["Realistic exam practice", "Original sample questions in a test player that looks and feels like Bluebook."],
      ["Built-in Desmos", "Use the same graphing calculator you will have on test day."],
      ["Step-by-step explanations", "Check an answer and see right away why it is correct."],
      ["Progress you can see", "For every test set: what you answered, your accuracy and your time."],
      ["Books online", "Read your course books on any device and continue from the last page."],
    ],
    howTitle: "How it works",
    steps: [
      ["Sign in", "Pick a demo account on the login page."],
      ["Practice", "Work through test sets and books at your own pace."],
      ["Improve", "Review explanations, retake sets and track your growth."],
    ],
    ctaTitle: "Ready to start?",
    ctaText: "Pick a demo account on the login page and explore every role.",
    ctaButton: "View the source on GitHub",
    footer: "A portfolio demo of an SAT tutoring platform. All people and data are fictional.",
  },
  HY: {
    nav: {
      features: "Ինչ կստանաք",
      how: "Ինչպես է աշխատում",
      contact: "Կապ",
      login: "Մուտք",
      open: "Բացել աշխատանքային էջը",
    },
    eyebrow: "SAT MATH · ՊՐԱԿՏԻԿԱՅԻ ՀԱՐԹԱԿ (ԴԵՄՈ)",
    headline: "Հասեք ձեր լավագույն SAT Math արդյունքին։",
    sub: "Լուծեք սեփական օրինակելի հարցեր Bluebook-ի նման թեստային միջավայրում, ստացեք քայլ առ քայլ բացատրություններ և հետևեք ձեր առաջընթացին։",
    ctaPrimary: "Մուտք",
    ctaSecondary: "Դիտել կոդը GitHub-ում",
    stats: [
      ["Դեմո", "Օրինակելի բովանդակություն"],
      ["Ադմին · Ուսուցիչ · Սովորող", "Փորձեք յուրաքանչյուր դերը"],
      ["EN · RU · ARM", "Ձեր լեզվով"],
    ],
    featuresTitle: "Ամեն ինչ վստահ պատրաստվելու համար",
    features: [
      ["Իրատեսական քննական պրակտիկա", "Օրինակելի հարցեր՝ Bluebook-ի նման թեստային միջավայրում։"],
      ["Ներկառուցված Desmos", "Նույն գրաֆիկական հաշվիչը, ինչ քննության օրը։"],
      ["Քայլ առ քայլ բացատրություններ", "Ստուգեք պատասխանը և անմիջապես տեսեք՝ ինչու է այն ճիշտ։"],
      ["Տեսանելի առաջընթաց", "Յուրաքանչյուր թեստի համար՝ պատասխաններ, ճշգրտություն և ժամանակ։"],
      ["Գրքեր առցանց", "Կարդացեք գրքերը ցանկացած սարքով և շարունակեք վերջին էջից։"],
    ],
    howTitle: "Ինչպես է աշխատում",
    steps: [
      ["Մուտք գործեք", "Ընտրեք դեմո հաշիվ մուտքի էջում։"],
      ["Պարապեք", "Լուծեք թեստեր և կարդացեք գրքեր ձեր տեմպով։"],
      ["Բարելավեք", "Դիտեք բացատրությունները, կրկնեք թեստերը և հետևեք աճին։"],
    ],
    ctaTitle: "Պատրա՞ստ եք սկսել։",
    ctaText: "Ընտրեք դեմո հաշիվ մուտքի էջում և ուսումնասիրեք բոլոր դերերը։",
    ctaButton: "Դիտել կոդը GitHub-ում",
    footer: "SAT-ի դասընթացների հարթակի պորտֆոլիո դեմո։ Բոլոր անձինք և տվյալները երևակայական են։",
  },
  RU: {
    nav: {
      features: "Что вы получите",
      how: "Как это работает",
      contact: "Контакты",
      login: "Войти",
      open: "Открыть кабинет",
    },
    eyebrow: "SAT MATH · ДЕМО ПЛАТФОРМЫ ДЛЯ ПРАКТИКИ",
    headline: "Достигните лучшего результата на SAT Math.",
    sub: "Решайте собственные примерные задания в среде, похожей на Bluebook, изучайте пошаговые разборы и следите за своим прогрессом.",
    ctaPrimary: "Войти",
    ctaSecondary: "Исходный код на GitHub",
    stats: [
      ["Демо", "Примерный контент"],
      ["Админ · Учитель · Ученик", "Попробуйте любую роль"],
      ["EN · RU · ARM", "На вашем языке"],
    ],
    featuresTitle: "Всё для уверенной подготовки",
    features: [
      ["Реалистичная практика", "Примерные задания в тестовой среде, как в Bluebook."],
      ["Встроенный Desmos", "Тот же графический калькулятор, что и на экзамене."],
      ["Пошаговые разборы", "Проверьте ответ и сразу узнайте, почему он верный."],
      ["Прогресс на виду", "Для каждого теста: ответы, точность и время."],
      ["Книги онлайн", "Читайте книги на любом устройстве и продолжайте с последней страницы."],
    ],
    howTitle: "Как это работает",
    steps: [
      ["Войдите", "Выберите демо-аккаунт на странице входа."],
      ["Практикуйтесь", "Проходите тесты и читайте книги в своём темпе."],
      ["Растите", "Изучайте разборы, пересдавайте тесты и следите за ростом."],
    ],
    ctaTitle: "Готовы начать?",
    ctaText: "Выберите демо-аккаунт на странице входа и изучите все роли.",
    ctaButton: "Исходный код на GitHub",
    footer: "Портфолио-демо платформы для подготовки к SAT. Все люди и данные вымышлены.",
  },
};
