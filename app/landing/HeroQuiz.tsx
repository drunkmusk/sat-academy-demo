"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import type { Lang } from "./copy";

/** The hero practice card is a small playable sample: pick an answer, see whether it is right and why, move to the next
 *  question. It is only a taste of the real player (three questions, nothing is stored or sent); the free test is the real thing. */

type Q = {
  /** Display equation shown above the question; plain TeX */
  eq?: string;
  /** Question text per language. Maths sits between $ signs and is typeset with KaTeX. */
  ask: Record<Lang, string>;
  options: string[];
  answer: number;
  /** Worked reasoning in TeX, shown once an answer is chosen */
  why: string;
  noCalc?: boolean;
};

const QUESTIONS: Q[] = [
  {
    eq: "3x + 7 = 25",
    ask: {
      EN: "What is the value of $6x + 14$?",
      HY: "Ինչի՞ է հավասար $6x + 14$-ը։",
      RU: "Чему равно $6x + 14$?",
    },
    options: ["18", "36", "43", "50"],
    answer: 3,
    why: "6x + 14 = 2(3x + 7) = 2 \\cdot 25 = 50",
    noCalc: true,
  },
  {
    ask: {
      EN: "If $f(x) = 2x^2 - 3x + 1$, what is $f(3)$?",
      HY: "Եթե $f(x) = 2x^2 - 3x + 1$, ապա որքա՞ն է $f(3)$-ը։",
      RU: "Если $f(x) = 2x^2 - 3x + 1$, чему равно $f(3)$?",
    },
    options: ["7", "10", "12", "16"],
    answer: 1,
    why: "f(3) = 2(9) - 3(3) + 1 = 18 - 9 + 1 = 10",
  },
  {
    ask: {
      EN: "What is the sum of the solutions of $x^2 - 5x + 6 = 0$?",
      HY: "Որքա՞ն է $x^2 - 5x + 6 = 0$ հավասարման լուծումների գումարը։",
      RU: "Чему равна сумма решений уравнения $x^2 - 5x + 6 = 0$?",
    },
    options: ["-5", "1", "5", "6"],
    answer: 2,
    why: "x^2 - 5x + 6 = (x - 2)(x - 3), \\; x = 2 \\text{ or } 3, \\; 2 + 3 = 5",
  },
];

const TXT: Record<
  Lang,
  {
    pick: string;
    right: string;
    wrong: string;
    next: string;
    again: string;
    group: string;
    /** Spoken name of the counter; {n} is the question number and {total} the number of sample questions */
    count: string;
    /** Added for screen readers after the option that is the right answer / the learner's wrong answer */
    isRight: string;
    isWrong: string;
  }
> = {
  EN: {
    pick: "Choose an answer to see the explanation.",
    right: "Correct",
    wrong: "Not quite. The explanation is below.",
    next: "Next question",
    again: "Play again",
    group: "Answer choices",
    count: "Question {n} of {total}",
    isRight: "correct answer",
    isWrong: "your answer, incorrect",
  },
  HY: {
    pick: "Ընտրեք պատասխան՝ բացատրությունը տեսնելու համար։",
    right: "Ճիշտ է",
    wrong: "Այնքան էլ ճիշտ չէ։ Բացատրությունը ներքևում է։",
    next: "Հաջորդ հարցը",
    again: "Սկսել նորից",
    group: "Պատասխանի տարբերակներ",
    count: "Հարց {n}՝ {total}-ից",
    isRight: "ճիշտ պատասխան",
    isWrong: "ձեր պատասխանը, սխալ",
  },
  RU: {
    pick: "Выберите ответ, чтобы увидеть разбор.",
    right: "Верно",
    wrong: "Не совсем. Разбор ниже.",
    next: "Следующий вопрос",
    again: "Играть снова",
    group: "Варианты ответа",
    count: "Вопрос {n} из {total}",
    isRight: "правильный ответ",
    isWrong: "ваш ответ, неверно",
  },
};

const tex = (src: string) => katex.renderToString(src, { throwOnError: false, strict: false, output: "html" });

/** "Value of $6x + 14$?" becomes text and typeset pieces */
function Rich({ text }: { text: string }) {
  const parts = text.split("$");
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? <span key={i} dangerouslySetInnerHTML={{ __html: tex(p) }} /> : <span key={i}>{p}</span>,
      )}
    </>
  );
}

const LETTERS = ["A", "B", "C", "D"];

export default function HeroQuiz({
  lang,
  cardLabel,
  noCalc,
  ctaLabel,
  ctaHref,
}: {
  lang: Lang;
  cardLabel: string;
  noCalc: string;
  ctaLabel: string;
  ctaHref: string;
}) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const t = TXT[lang];
  const q = QUESTIONS[i];
  const done = picked !== null;
  const last = i === QUESTIONS.length - 1;
  const eq = useMemo(() => (q.eq ? tex(q.eq) : ""), [q]);
  const why = useMemo(() => tex(q.why), [q]);
  const total = QUESTIONS.length;
  const countText = t.count.replace("{n}", String(i + 1)).replace("{total}", String(total));

  /* Keyboard focus: the chosen option keeps focus (answered options stay focusable but inert, so focus is never lost to the
   * page), and when the next question appears focus moves to its text so it is read out and the options are one Tab away. */
  const question = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) question.current?.focus();
  }, [i]);

  const choose = (k: number) => {
    if (done) return;
    setPicked(k);
  };
  const next = () => {
    moved.current = true;
    setI(last ? 0 : i + 1);
    setPicked(null);
  };

  return (
    <div className="gl-card gl-quiz">
      <div className="gl-card-top">
        <span>{cardLabel}</span>
        <b aria-label={countText}>
          {i + 1} / {total}
        </b>
      </div>
      <div className="gl-paper">
        <p className="gl-q" ref={question} tabIndex={-1} id="gl-quiz-q">
          {q.eq && (
            <>
              <span dangerouslySetInnerHTML={{ __html: eq }} />
              <br />
            </>
          )}
          <Rich text={q.ask[lang]} />
        </p>
        <div role="group" aria-label={t.group} aria-describedby="gl-quiz-q">
          {q.options.map((v, k) => {
            const state = !done ? "" : k === q.answer ? "ok" : k === picked ? "bad" : "dim";
            return (
              <button
                key={`${i}-${k}`}
                type="button"
                className={`gl-opt ${state} ${picked === k ? "sel" : ""}`}
                aria-pressed={picked === k}
                aria-disabled={done || undefined}
                tabIndex={done && picked !== k ? -1 : undefined}
                onClick={() => choose(k)}
                data-cta="hero-quiz-answer"
              >
                <span aria-hidden>{state === "ok" ? "✓" : state === "bad" ? "✕" : LETTERS[k]}</span>
                {v}
                {state === "ok" && <i className="gl-sr">, {t.isRight}</i>}
                {state === "bad" && <i className="gl-sr">, {t.isWrong}</i>}
              </button>
            );
          })}
        </div>
      </div>
      <div className={`gl-reasoning ${done ? "open" : ""}`} aria-live="polite">
        {done ? (
          <>
            <strong className={picked === q.answer ? "ok" : "bad"}>{picked === q.answer ? t.right : t.wrong}</strong>
            <span dangerouslySetInnerHTML={{ __html: why }} />
            {q.noCalc && <small>{noCalc}</small>}
            <div className="gl-quiz-actions">
              {last ? (
                <>
                  <a className="gl-quiz-cta" href={ctaHref} data-cta="hero-quiz-free-test">
                    {ctaLabel} →
                  </a>
                  <button type="button" className="gl-quiz-next" onClick={next}>
                    {t.again}
                  </button>
                </>
              ) : (
                <button type="button" className="gl-quiz-next" onClick={next} data-cta="hero-quiz-next">
                  {t.next} →
                </button>
              )}
            </div>
          </>
        ) : (
          <span className="gl-quiz-hint">{t.pick}</span>
        )}
      </div>
    </div>
  );
}
