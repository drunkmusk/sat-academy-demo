import type { Lang } from "../landing/copy";

type T = {
  back: string;
  eyebrow: string;
  title: string;
  sub: string;
  points: string[];
  formTitle: string;
  email: string;
  emailHint: string;
  go: string;
  privacy: string;
  busy: string;
  invalid: string;
  haveAccount: string;
  login: string;
  welcome: string;
  introSub: string;
  scope: string;
  scopeFull: string;
  scopeMath: string;
  mode: string;
  timed: string;
  untimed: string;
  start: string;
  resume: string;
  seeResults: string;
  again: string;
  failed: string;
  mkTitle: string;
  mkLead: string;
  mkItems: [string, string][];
  mkCta: string;
  mkSub: string;
  mkReview: string;
};

export const TRIAL: Record<Lang, T> = {
  EN: {
    back: "← Back to the website",
    eyebrow: "FREE · SAMPLE SAT PRACTICE TEST",
    title: "Get your estimated SAT score. Free.",
    sub: "Take a short sample SAT practice test in a Bluebook-style test player. When you finish, you get an estimated score, which is a practice estimate, and a step-by-step explanation for every question.",
    points: [
      "Reading & Writing and Math modules in the same style as the real test",
      "An estimated score the moment you finish, out of 1600",
      "Explanations for every question, so mistakes turn into points",
    ],
    formTitle: "Start your free test",
    email: "Your email",
    emailHint: "Demo only: use a made-up address ending in .test, for example visitor@example.test.",
    go: "Start the free test",
    privacy: "No payment, no card, and no email is ever sent.",
    busy: "One moment…",
    invalid: "Please enter a valid email address.",
    haveAccount: "This email already belongs to a student account. Please log in to your workspace instead.",
    login: "Log in",
    welcome: "You are in. Ready when you are.",
    introSub: "Find a quiet place, charge your device and keep a pencil and paper nearby. Desmos is built in.",
    scope: "What do you want to take?",
    scopeFull: "Full test (Reading & Writing + Math)",
    scopeMath: "Math only (2 modules, 70 minutes)",
    mode: "How?",
    timed: "Timed, like the real exam",
    untimed: "Untimed, at my own pace",
    start: "Start the test",
    resume: "Continue your test",
    seeResults: "See your results",
    again: "Take it again",
    failed: "Something went wrong. Please try again.",
    mkTitle: "This is your starting point. Now let’s raise it.",
    mkLead:
      "Knowing which topics cost you points lets you prepare more effectively. In the full platform, your teacher would turn this result into a study plan.",
    mkItems: [
      ["More practice questions", "Practice sets and full tests in the same test player, with explanations."],
      [
        "Teachers who see your progress",
        "Students, teachers and admins each get their own view, in English, Russian or Armenian.",
      ],
      ["A clear next step", "We look at your mistakes and tell you what to study first."],
    ],
    mkCta: "Open the demo workspace",
    mkSub: "Choose a role and the login details are filled in.",
    mkReview: "Review your explanations ↓",
  },
  HY: {
    back: "← Վերադառնալ կայք",
    eyebrow: "ԱՆՎՃԱՐ · SAT-Ի ԱՄԲՈՂՋԱԿԱՆ ՓՈՐՁՆԱԿԱՆ ԹԵՍՏ",
    title: "Իմացեք ձեր SAT միավորի նախնական գնահատականը՝ անվճար։",
    sub: "Անցեք Digital SAT-ի ամբողջական փորձնական թեստը՝ Bluebook-ին նման միջավայրում։ Ավարտին կստանաք միավորի նախնական գնահատականը և յուրաքանչյուր առաջադրանքի լուծման բացատրությունը։ Սա College Board-ի պաշտոնական արդյունք չէ։",
    points: [
      "Reading & Writing և Math մոդուլներ՝ պաշտոնական քննության ձևաչափով",
      "Ավարտին՝ նախնական գնահատական, ամբողջական թեստի դեպքում՝ 1600-ից",
      "Յուրաքանչյուր առաջադրանքի բացատրություն՝ սխալները հասկանալու և շտկելու համար",
    ],
    formTitle: "Սկսեք անվճար փորձնական թեստը",
    email: "Էլեկտրոնային հասցե",
    emailHint: "Միայն դեմոյի համար. օգտագործեք կեղծ հասցե՝ .test վերջավորությամբ, օրինակ՝ visitor@example.test։",
    go: "Սկսել անվճար թեստը",
    privacy: "Վճարում կամ քարտի տվյալներ չեն պահանջվում, և նամակներ չեն ուղարկվում։",
    busy: "Մի պահ սպասեք…",
    invalid: "Մուտքագրեք վավեր էլեկտրոնային հասցե։",
    haveAccount: "Այս էլեկտրոնային հասցեն արդեն կապված է աշակերտի հաշվի հետ։ Խնդրում ենք մուտք գործել ձեր անձնական էջ։",
    login: "Մուտք",
    welcome: "Ամեն ինչ պատրաստ է։ Սկսեք, երբ պատրաստ լինեք։",
    introSub:
      "Ընտրեք հանգիստ վայր, լիցքավորեք ձեր սարքը և ձեռքի տակ պահեք մատիտ ու թուղթ։ Desmos-ը հասանելի է թեստի միջավայրում։",
    scope: "Ընտրեք թեստը",
    scopeFull: "Ամբողջական թեստ (Reading & Writing + Math)",
    scopeMath: "Միայն Math (2 մոդուլ, 70 րոպե)",
    mode: "Ընտրեք թեստի ռեժիմը",
    timed: "Ժամանակի սահմանափակմամբ՝ ինչպես իրական քննությանը",
    untimed: "Առանց ժամանակի սահմանափակման՝ իմ տեմպով",
    start: "Սկսել թեստը",
    resume: "Շարունակել թեստը",
    seeResults: "Դիտել արդյունքները",
    again: "Կրկին անցնել թեստը",
    failed: "Տեղի ունեցավ սխալ։ Խնդրում ենք կրկին փորձել։",
    mkTitle: "Սա ձեր մեկնարկային արդյունքն է։ Եկեք այն բարելավենք։",
    mkLead:
      "Իմանալով, թե որ թեմաներում եք կորցնում միավորներ, կարող եք ավելի արդյունավետ պատրաստվել։ Ամբողջական հարթակում ձեր ուսուցիչը այս արդյունքի հիման վրա կկազմի ուսման պլան։",
    mkItems: [
      [
        "Լրացուցիչ առաջադրանքներ",
        "Թեստաշարեր և ամբողջական փորձնական քննություններ նույն միջավայրում՝ լուծումների բացատրություններով։",
      ],
      [
        "Ուսուցիչներ, որոնք հետևում են ձեր առաջընթացին",
        "Աշակերտը, ուսուցիչը և ադմինը ունեն իրենց դիտումը՝ հայերեն, ռուսերեն և անգլերեն։",
      ],
      ["Հստակ հաջորդ քայլեր", "Մենք վերլուծում ենք ձեր սխալները և ուղղորդում, թե որ թեմաներից է պետք սկսել։"],
    ],
    mkCta: "Բացել դեմո աշխատանքային տարածքը",
    mkSub: "Ընտրեք դեր, և մուտքի տվյալները լրացվում են ավտոմատ։",
    mkReview: "Դիտել լուծումների բացատրությունները ↓",
  },
  RU: {
    back: "← Вернуться на сайт",
    eyebrow: "БЕСПЛАТНЫЙ · ПОЛНОФОРМАТНЫЙ ПРОБНЫЙ SAT",
    title: "Узнайте свой ориентировочный балл SAT бесплатно.",
    sub: "Пройдите полноформатный пробный Digital SAT в интерфейсе, похожем на Bluebook. По завершении вы получите предварительную оценку своего балла и пошаговый разбор каждого задания. Это результат пробного теста, а не официальный балл College Board.",
    points: [
      "Модули Reading & Writing и Math в формате экзамена",
      "Предварительная оценка сразу после завершения: до 1600 баллов за полный тест",
      "Разбор каждого задания, чтобы понять и исправить ошибки",
    ],
    formTitle: "Начните бесплатный тест",
    email: "Электронная почта",
    emailHint: "Только для демо: укажите вымышленный адрес с окончанием .test, например visitor@example.test.",
    go: "Начать бесплатный тест",
    privacy: "Оплата и данные карты не требуются, письма не отправляются.",
    busy: "Подождите немного…",
    invalid: "Введите действительный адрес электронной почты.",
    haveAccount: "Этот адрес уже связан с аккаунтом ученика. Пожалуйста, войдите в личный кабинет.",
    login: "Войти",
    welcome: "Всё готово. Начинайте, когда будете готовы.",
    introSub:
      "Найдите тихое место, зарядите устройство и приготовьте бумагу и карандаш. Desmos уже встроен в тестовый интерфейс.",
    scope: "Выберите тест",
    scopeFull: "Полный тест (Reading & Writing + Math)",
    scopeMath: "Только Math (2 модуля, 70 минут)",
    mode: "Выберите режим прохождения",
    timed: "С ограничением по времени, как на экзамене",
    untimed: "Без ограничения по времени, в своём темпе",
    start: "Начать тест",
    resume: "Продолжить тест",
    seeResults: "Посмотреть результаты",
    again: "Пройти ещё раз",
    failed: "Произошла ошибка. Пожалуйста, попробуйте ещё раз.",
    mkTitle: "Это ваш стартовый результат. Давайте его улучшим.",
    mkLead:
      "Понимая, на каких темах вы теряете баллы, можно подготовиться эффективнее. В полной версии платформы преподаватель составит план подготовки на основе этого результата.",
    mkItems: [
      ["Больше заданий", "Наборы заданий и полноформатные пробные тесты в том же интерфейсе, с разборами решений."],
      [
        "Преподаватели, которые следят за вашим прогрессом",
        "У ученика, преподавателя и администратора свои экраны, на русском, армянском и английском.",
      ],
      ["Понятный план дальнейшей подготовки", "Мы разберём ваши ошибки и подскажем, с каких тем лучше начать."],
    ],
    mkCta: "Открыть демо-пространство",
    mkSub: "Выберите роль, данные для входа подставятся сами.",
    mkReview: "Посмотреть разборы заданий ↓",
  },
};
