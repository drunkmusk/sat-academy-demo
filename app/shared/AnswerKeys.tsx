"use client";
/** Student-produced answers: digits, a minus sign, a decimal point and a fraction slash. Phones and iPads show a number pad that may lack some of these
 *  (and shows a comma instead of a point in Armenian, Russian and many European settings), so typed commas become points and a row of keys is shown on touch screens. */
/** Digits with an optional leading minus, at most 5 characters in all (6 with the minus sign; the point and the slash count as characters), at most ONE decimal point and at most one fraction slash, 5 characters in all (6 for a negative answer). */
export const cleanAnswer = (v: string) => {
  const t = v
    .replace(/[,\u066B]/g, ".")
    .replace(/[\u2212\u2013\u2014]/g, "-")
    .replace(/[^0-9./-]/g, "");
  const slash = t.indexOf("/");
  const part = (x: string, first: boolean) => {
    const neg = first && x.startsWith("-");
    x = x.replace(/-/g, "");
    const dot = x.indexOf(".");
    if (dot >= 0) x = x.slice(0, dot + 1) + x.slice(dot + 1).replace(/\./g, ""); // only one point; the total length is limited below
    return (neg ? "-" : "") + x;
  };
  const out =
    slash < 0
      ? part(t, true)
      : part(t.slice(0, slash), true) + "/" + part(t.slice(slash + 1).replace(/\//g, ""), false).replace(/^-/, "");
  return out.slice(0, out.startsWith("-") ? 6 : 5); // 5 characters, 6 for a negative answer; the point and the slash count
};

export function AnswerKeys({ onKey, disabled }: { onKey: (ch: string) => void; disabled?: boolean }) {
  return (
    <div className="ak-row" role="group" aria-label="Answer symbols">
      {[
        ["−", "-", "Minus"],
        [".", ".", "Decimal point"],
        ["/", "/", "Fraction slash"],
      ].map(([label, ch, name]) => (
        <button
          key={ch}
          type="button"
          className="ak-key"
          aria-label={name}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onKey(ch)}
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        className="ak-key del"
        aria-label="Delete last character"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onKey("\b")}
      >
        ⌫
      </button>
    </div>
  );
}

/** Applies a pressed key to the current answer. */
export const applyKey = (cur: string, ch: string) => (ch === "\b" ? cur.slice(0, -1) : cleanAnswer(cur + ch));
