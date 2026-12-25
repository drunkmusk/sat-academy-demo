"use client";
import { useEffect, useState } from "react";
import { api, Err, Modal } from "../account/lib";
import { ChoiceBody, Runs, Stem, type Row } from "../shared/QContent";
import "../staff/assess.css";
import type { Bank } from "./BankCards";

const DOMAINS = ["Algebra", "Advanced Math", "Problem-Solving and Data Analysis", "Geometry and Trigonometry"];
type Run = { t: string } | { m: string };

/** "Solve $x^2=4$" -> runs. Text between single dollar signs is math. */
function runs(line: string): Run[] {
  return line
    .split("$")
    .map((part, i) => (i % 2 ? { m: part } : { t: part }))
    .filter((r) => ("t" in r ? r.t : r.m.trim()) !== "");
}
/** Blank line = new paragraph. A paragraph that is only $$...$$ is shown as an equation on its own line. */
function blocks(text: string, figs: any[] = []): any[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim().replace(/\s*\n\s*/g, " "))
    .filter(Boolean)
    .map((p) => {
      const d = p.match(/^\$\$([\s\S]+)\$\$$/),
        fg = p.match(/^\[figure (\d+)\]$/);
      if (fg && figs[+fg[1] - 1]) return { fig: figs[+fg[1] - 1] };
      return d ? { d: [{ m: d[1].trim() }] } : { p: runs(p) };
    });
}
const toText = (rs: any[]) => rs.map((r) => ("m" in r ? `$${r.m}$` : (r.t ?? ""))).join("");
/** Existing content -> the text shown in the form. Drawings stay as "[figure N]" lines and are put back on save. */
function stemText(stem: any[], figs: any[]) {
  return stem
    .map((b) =>
      b.p
        ? toText(b.p)
        : b.d
          ? `$$${b.d.map((r: any) => r.m ?? r.t).join("")}$$`
          : (figs.push(b.fig), `[figure ${figs.length}]`),
    )
    .join("\n\n");
}
type Form = {
  domain: string;
  skill: string;
  difficulty: string;
  stem: string;
  kind: "mc" | "typed";
  A: string;
  B: string;
  C: string;
  D: string;
  correct: string;
  typed: string;
  why: string;
};
const LETTERS = ["A", "B", "C", "D"] as const;
/** The question as a student will see it, drawn by the same renderer. */
function Preview({ f, figs, locked }: { f: Form; figs?: any[]; locked?: Record<string, Row[]> }) {
  const why = blocks(f.why);
  return (
    <section className="aq-side" aria-label="Preview">
      <h3>Preview</h3>
      {!f.stem.trim() ? (
        <p className="as-note">The question appears here as you type it.</p>
      ) : (
        <Stem blocks={blocks(f.stem, figs)} />
      )}
      {f.kind === "mc" ? (
        <div className="qc-review-opts">
          {LETTERS.map((l) => (
            <div key={l} className={f.correct === l ? "is-key" : ""}>
              <b>{l}</b>
              <ChoiceBody rows={locked?.[l] ?? (f[l].trim() ? [{ runs: runs(f[l]) }] : [])} />
              {f.correct === l && <em className="qc-tag">Correct answer</em>}
            </div>
          ))}
        </div>
      ) : (
        <p className="as-note">
          Correct answer: <b>{f.typed.trim() || "—"}</b>
        </p>
      )}
      {why.length > 0 && (
        <>
          <h4>Explanation</h4>
          <div className="qc-text">
            {why.map((x, i) => (
              <p key={i}>
                <Runs runs={"d" in x ? x.d : x.p} />
              </p>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Add a question to a bank by typing it in, or (with questionId) edit an existing one. Math goes between $ signs. Saving always asks "are you sure". */
export default function AddQuestion({
  token,
  bank,
  questionId,
  onClose,
  onDone,
}: {
  token: string;
  bank?: Bank;
  questionId?: number;
  onClose: () => void;
  onDone: (more: boolean, removed?: boolean) => void;
}) {
  const editing = questionId != null;
  const [bankId, setBankId] = useState<number | null>(bank?.id ?? null);
  const [skills, setSkills] = useState<string[]>([]);
  const [f, setF] = useState<Form>({
    domain: DOMAINS[0],
    skill: "",
    difficulty: "Medium",
    stem: "",
    kind: "mc",
    A: "",
    B: "",
    C: "",
    D: "",
    correct: "A",
    typed: "",
    why: "",
  });
  const [meta, setMeta] = useState<{
    externalId: string;
    test: string;
    oldCorrect: string;
    figs: any[];
    locked: Record<string, any[]>;
  } | null>(null);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [added, setAdded] = useState(0),
    [confirm, setConfirm] = useState<null | "save" | "more" | "delete" | "discard">(null);
  // what the form held when it was last saved or loaded, so closing never throws away typing by accident
  const [clean, setClean] = useState(() => JSON.stringify(f));
  useEffect(() => {
    if (!editing) return;
    api(token, `/qb/questions/${questionId}/edit`)
      .then((q: any) => {
        const figs: any[] = [],
          locked: Record<string, any[]> = {},
          o: any = {};
        for (const l of ["A", "B", "C", "D"]) {
          const rows = q.content.options?.[l] ?? [];
          if (rows.length === 1 && rows[0].runs) o[l] = toText(rows[0].runs);
          else if (rows.length) {
            locked[l] = rows;
            o[l] = "";
          }
        }
        const mc = q.answerType === "MULTIPLE_CHOICE";
        const loaded: Form = {
          domain: q.domain || DOMAINS[0],
          skill: q.skill || "",
          difficulty: q.difficulty || "Medium",
          stem: stemText(q.content.stem ?? [], figs),
          kind: mc ? "mc" : "typed",
          A: o.A ?? "",
          B: o.B ?? "",
          C: o.C ?? "",
          D: o.D ?? "",
          correct: mc ? q.correct : "A",
          typed: mc ? "" : q.correct,
          why: (q.rationale ?? []).map((para: any[]) => toText(para)).join("\n\n"),
        };
        setF(loaded);
        setClean(JSON.stringify(loaded));
        setMeta({ externalId: q.externalId, test: q.test || "Math", oldCorrect: q.correct, figs, locked });
        setBankId(q.bankId);
        setLoading(false);
      })
      .catch((e) => {
        setErr(e.message);
        setLoading(false);
      });
  }, [token, questionId]);
  useEffect(() => {
    if (bankId == null) return;
    api(token, `/qb/taxonomy?bank=${bankId}`)
      .then((t: any) => {
        const s = new Set<string>();
        t.sections?.forEach(
          (x: any) => x.name === "Math" && x.domains.forEach((d: any) => d.skills.forEach((k: any) => s.add(k.name))),
        );
        setSkills([...s]);
      })
      .catch(() => {});
  }, [token, bankId]);
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const dirty = JSON.stringify(f) !== clean;
  const tryClose = () => (dirty && !loading ? setConfirm("discard") : onClose());
  const lockedOf = (l: string) => meta?.locked[l];
  const optOk = (l: string) => !!(f as any)[l].trim() || !!lockedOf(l);
  const ready =
    f.skill.trim() && f.stem.trim() && (f.kind === "mc" ? ["A", "B", "C", "D"].every(optOk) : f.typed.trim());
  const answer = () =>
    f.kind === "mc"
      ? f.correct
      : f.typed
          .split(/[;,]/)
          .map((x) => x.trim().replace(/^[−–]/, "-"))
          .filter(Boolean)
          .join(", ");
  async function save(another: boolean) {
    setBusy(true);
    setErr("");
    setConfirm(null);
    const ans = answer();
    const why =
      f.why.trim() ||
      (f.kind === "mc" ? `The correct answer is ${f.correct}.` : `The correct answer is ${ans.replace(", ", " or ")}.`);
    const item: any = {
      test: meta?.test ?? "Math",
      domain: f.domain,
      skill: f.skill.trim(),
      difficulty: f.difficulty,
      correct: ans,
      stem: blocks(f.stem, meta?.figs),
      options:
        f.kind === "mc"
          ? Object.fromEntries(["A", "B", "C", "D"].map((l) => [l, lockedOf(l) ?? [{ runs: runs((f as any)[l]) }]]))
          : {},
      rationale: blocks(why).map((b) => ("d" in b ? b.d : b.p)),
    };
    if (meta) item.externalId = meta.externalId;
    try {
      // checked before anything is written, so a refusal says why and leaves the question as it was
      const check: any = await api(token, `/qb/banks/${bankId}/import?dryRun=true`, "POST", [item]);
      if (check.errorCount)
        throw new Error(`${check.errors?.[0]?.message || "The question could not be saved"}. Nothing was saved.`);
      if (meta && ans !== meta.oldCorrect)
        await api(token, `/qb/questions/${questionId}/key`, "PUT", {
          correctAnswer: ans,
          acceptedAnswers: [],
          reason: "Edited in the question editor",
        });
      const r: any = await api(token, `/qb/banks/${bankId}/import?dryRun=false`, "POST", [item]);
      if (r.errorCount) throw new Error(r.errors?.[0]?.message || "The question could not be saved");
      if (editing) {
        onDone(false);
        return;
      }
      setAdded((n) => n + 1);
      if (another) {
        const next: Form = { ...f, stem: "", A: "", B: "", C: "", D: "", typed: "", why: "", correct: "A" };
        setF(next);
        setClean(JSON.stringify(next));
        onDone(true);
      } else {
        onDone(false);
        return;
      }
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }
  async function remove() {
    setBusy(true);
    setErr("");
    setConfirm(null);
    try {
      await api(token, `/qb/questions/${questionId}`, "DELETE");
      onDone(false, true);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const L = (label: string, child: React.ReactNode, hint?: string) => (
    <label className="ac-field">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {child}
    </label>
  );
  const title = editing ? "Edit question" : `Add a question to “${bank?.name}”`;
  if (confirm === "discard")
    return (
      <Modal title="Discard what you typed?" onClose={() => setConfirm(null)}>
        <p style={{ marginTop: 0 }}>This question has not been saved.</p>
        <div className="ac-actions">
          <button className="secondary" autoFocus onClick={() => setConfirm(null)}>
            Keep editing
          </button>
          <button className="confirm-delete-chat" onClick={onClose}>
            Discard
          </button>
        </div>
      </Modal>
    );
  if (confirm) {
    const del = confirm === "delete";
    return (
      <Modal title="Are you sure?" onClose={() => setConfirm(null)} busy={busy}>
        <p style={{ marginTop: 0 }}>
          {del
            ? "This question will be deleted from the bank, with every student’s answers to it. This cannot be undone."
            : editing
              ? `Save your changes to this question? Students will see the new version straight away${meta && answer() !== meta.oldCorrect ? ", and answers already given are re-graded against the new correct answer" : ""}. Their progress is kept.`
              : `Add this question to “${bank?.name}”? Students will see it straight away.`}
        </p>
        <div className="ac-actions">
          <button className="secondary" autoFocus onClick={() => setConfirm(null)}>
            Go back
          </button>
          {del ? (
            <button className="confirm-delete-chat" onClick={remove}>
              Yes, delete question
            </button>
          ) : (
            <button className="primary" onClick={() => save(confirm === "more")}>
              {editing ? "Yes, save changes" : "Yes, add question"}
            </button>
          )}
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={title} onClose={tryClose} wide busy={busy}>
      <Err msg={err} />
      {loading && <p className="ac-muted">Loading…</p>}
      {!loading && (
        <div className="aq-grid">
          {added > 0 && (
            <p className="aq-ok" role="status">
              ✓ {added} question{added === 1 ? "" : "s"} added. The form is ready for the next one.
            </p>
          )}
          <div className="aq-form">
            {!editing && (
              <p className="as-note aq-scope">
                This form adds Math questions. Reading and Writing questions are added with Import file.
              </p>
            )}
            <div className="ac-row2">
              {L(
                "Topic",
                <select value={f.domain} onChange={(e) => set("domain", e.target.value)}>
                  {[...new Set([f.domain, ...DOMAINS])].map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>,
              )}
              {L(
                "Skill",
                <>
                  <input
                    list="aq-skills"
                    value={f.skill}
                    onChange={(e) => set("skill", e.target.value)}
                    placeholder="e.g. Linear equations"
                  />
                  <datalist id="aq-skills">
                    {skills.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                </>,
              )}
            </div>
            <div className="ac-field">
              <span>Difficulty</span>
              <div className="ac-seg" role="group" aria-label="Difficulty">
                {["Easy", "Medium", "Hard"].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={f.difficulty === d ? "on" : ""}
                    aria-pressed={f.difficulty === d}
                    onClick={() => set("difficulty", d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            {L(
              "Question",
              <textarea
                value={f.stem}
                onChange={(e) => set("stem", e.target.value)}
                rows={5}
                placeholder={"If $\\frac{3}{4}x + 2 = 11$, what is the value of $x$?"}
              />,
              "Math between $ signs · blank line = new paragraph" +
                (meta?.figs.length ? " · keep the [figure] lines" : ""),
            )}
            {!editing && (
              <div className="ac-field">
                <span>Answer type</span>
                <div className="ac-seg" role="group" aria-label="Answer type">
                  <button
                    type="button"
                    aria-pressed={f.kind === "mc"}
                    className={f.kind === "mc" ? "on" : ""}
                    onClick={() => set("kind", "mc")}
                  >
                    Multiple choice
                  </button>
                  <button
                    type="button"
                    aria-pressed={f.kind === "typed"}
                    className={f.kind === "typed" ? "on" : ""}
                    onClick={() => set("kind", "typed")}
                  >
                    Student types the answer
                  </button>
                </div>
              </div>
            )}
            {f.kind === "mc" ? (
              <div className="aq-opts">
                {["A", "B", "C", "D"].map((l) => (
                  <div className="aq-opt" key={l}>
                    <button
                      type="button"
                      className={`aq-radio ${f.correct === l ? "on" : ""}`}
                      onClick={() => set("correct", l)}
                      aria-label={`${l} is the correct answer`}
                      aria-pressed={f.correct === l}
                      title="Mark as the correct answer"
                    >
                      {l}
                    </button>
                    {lockedOf(l) ? (
                      <span className="aq-locked">Contains a drawing or several lines, kept as it is</span>
                    ) : (
                      <input
                        value={(f as any)[l]}
                        onChange={(e) => set(l, e.target.value)}
                        placeholder={`Choice ${l}`}
                        aria-label={`Choice ${l}`}
                      />
                    )}
                  </div>
                ))}
                <small className="ac-muted">Tap a letter to mark the correct choice (now: {f.correct}).</small>
              </div>
            ) : (
              L(
                "Correct answer",
                <input
                  value={f.typed}
                  onChange={(e) => set("typed", e.target.value)}
                  placeholder="e.g. 12  or  0.4, 2/5"
                />,
                "A fraction and its decimal count as the same answer",
              )
            )}
            {L(
              "Explanation",
              <textarea
                value={f.why}
                onChange={(e) => set("why", e.target.value)}
                rows={3}
                placeholder="1–2 sentences. If empty, only the correct answer is shown."
              />,
              "Optional",
            )}
          </div>
          <Preview f={f} figs={meta?.figs} locked={meta?.locked} />
          <div className="ac-actions">
            {editing && (
              <button
                className="text-danger"
                style={{ marginRight: "auto" }}
                onClick={() => setConfirm("delete")}
                disabled={busy}
              >
                Delete question
              </button>
            )}
            <button className="secondary" onClick={tryClose} disabled={busy}>
              Close
            </button>
            {!editing && (
              <button className="secondary" onClick={() => setConfirm("more")} disabled={busy || !ready}>
                Save and add another
              </button>
            )}
            <button className="primary" onClick={() => setConfirm("save")} disabled={busy || !ready}>
              {busy ? "Saving…" : editing ? "Save changes" : "Save question"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
