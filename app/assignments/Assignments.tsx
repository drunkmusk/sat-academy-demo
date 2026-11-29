"use client";
import CalendarPicker from "../shared/CalendarPicker";
import { useCallback, useEffect, useMemo, useState } from "react";
import "./assignments.css";
import { api, Avatar, Err, Field, Modal, useToast, type Person } from "../account/lib";
import type { Group } from "../people/Groups";

type User = { id: number; name: string; roles: string[] };
export type HwItem = {
  kind: "BOOK" | "TEST" | "BANK";
  refId: number;
  title: string;
  answered?: number;
  done?: boolean;
  pct?: number;
  correct?: number;
  totalQ?: number;
  attemptId?: number;
  inProgress?: boolean;
  lastPage?: number;
  pages?: number | null;
  available?: boolean;
};
type Hw = {
  id: number;
  title: string;
  instructions: string;
  due: string | null;
  items: HwItem[];
  audience?: string;
  createdBy?: string;
  createdAt: number;
  total?: number;
  done: boolean | number;
  teacher?: string;
  doneAt?: number;
};
type Detail = {
  id: number;
  title: string;
  instructions: string;
  due: string | null;
  audience: string;
  items: HwItem[];
  students: { id: number; name: string; active: boolean; done: boolean; doneAt: number; items: HwItem[] }[];
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dueInfo = (due: string | null, done: boolean) => {
  if (!due) return null;
  const d = Math.round((new Date(due + "T23:59:59").getTime() - Date.now()) / 864e5);
  const label = new Date(due).toLocaleDateString([], { day: "numeric", month: "short" });
  return { label, late: !done && d < 0, soon: !done && d >= 0 && d <= 2 };
};

/** Short, plain status for one item. */
export function itemNote(i: HwItem) {
  if (i.kind === "BANK")
    return i.answered ? `${i.answered} question${i.answered === 1 ? "" : "s"} answered` : "Not started";
  if (i.kind === "TEST")
    return i.done
      ? i.pct != null
        ? `Finished · ${i.pct}%`
        : "Finished"
      : i.inProgress
        ? "In progress"
        : "Not started";
  return i.done
    ? i.lastPage
      ? `Opened · page ${i.lastPage}${i.pages ? ` of ${i.pages}` : ""}`
      : "Opened"
    : "Not opened";
}
/** "Mark as done" tells the teacher straight away, so it asks once more and sits apart from the materials. */
export function DoneButton({ busy, onConfirm }: { busy?: boolean; onConfirm: () => void }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!ask) return;
    const t = setTimeout(() => setAsk(false), 6000);
    return () => clearTimeout(t);
  }, [ask]);
  if (!ask)
    return (
      <button
        type="button"
        className="hw-donebtn"
        onClick={(e) => {
          e.stopPropagation();
          setAsk(true);
        }}
        disabled={busy}
      >
        ✓ Mark as done…
      </button>
    );
  return (
    <div
      className="hw-confirm"
      role="alertdialog"
      aria-label="Confirm mark as done"
      onClick={(e) => e.stopPropagation()}
    >
      <span>Your teacher will be told you finished. Mark as done?</span>
      <div>
        <button type="button" className="secondary" onClick={() => setAsk(false)}>
          Not yet
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            setAsk(false);
            onConfirm();
          }}
          disabled={busy}
        >
          Yes, I’m done
        </button>
      </div>
    </div>
  );
}
export const ItemIcon = ({ kind }: { kind: string }) => (
  <span className={`hw-ico ${kind.toLowerCase()}`} aria-hidden>
    {kind === "BOOK" ? "📖" : kind === "BANK" ? "🗂" : "⏱"}
  </span>
);

export default function HomeworkApp({
  token,
  user,
  go,
  auto,
}: {
  token: string;
  user: User;
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  auto?: { id?: number; tab?: string } | null;
}) {
  const student = user.roles.includes("STUDENT");
  return student ? <StudentView token={token} go={go} /> : <StaffView token={token} user={user} go={go} auto={auto} />;
}

/* ================= student ================= */
function StudentView({ token, go }: { token: string; go: (v: string, arg?: { id?: number; tab?: string }) => void }) {
  const [list, setList] = useState<Hw[] | null>(null),
    [err, setErr] = useState(""),
    [tab, setTab] = useState<"open" | "done">("open"),
    [busy, setBusy] = useState(0);
  const load = useCallback(async () => {
    try {
      setList(await api<Hw[]>(token, "/hw"));
      setErr("");
    } catch (e: any) {
      setErr(e.message);
      setList([]);
    }
  }, [token]);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  async function mark(h: Hw, done: boolean) {
    setBusy(h.id);
    try {
      await api(token, `/hw/${h.id}/done`, "POST", { done });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(0);
  }
  const open = (list ?? []).filter((h) => !h.done),
    done = (list ?? []).filter((h) => h.done),
    shown = tab === "open" ? open : done;
  const openItem = (i: HwItem) =>
    i.kind === "BOOK"
      ? go("books", { id: i.refId })
      : i.kind === "BANK"
        ? go("qbank")
        : go("practice", { id: i.refId });
  return (
    <div className="page hw-page">
      <div className="page-title">
        <div>
          <h1>Assignments</h1>
          <p>
            Homework from your teacher. Open the books and tests below, then press “Mark as done” so your teacher knows.
          </p>
        </div>
      </div>
      <div className="ac-seg" role="tablist" style={{ marginBottom: 14 }}>
        <button
          role="tab"
          aria-selected={tab === "open"}
          className={tab === "open" ? "on" : ""}
          onClick={() => setTab("open")}
        >
          To do ({open.length})
        </button>
        <button
          role="tab"
          aria-selected={tab === "done"}
          className={tab === "done" ? "on" : ""}
          onClick={() => setTab("done")}
        >
          Done ({done.length})
        </button>
      </div>
      <Err msg={err} />
      {list === null && <div className="ac-empty">Loading…</div>}
      {list && !shown.length && (
        <div className="ac-empty">
          <b>{tab === "open" ? (done.length ? "Everything is done" : "No assignments yet") : "Nothing finished yet"}</b>
          {tab === "open"
            ? done.length
              ? "Great work. New homework will appear here."
              : "When your teacher gives you homework it appears here and in Messages."
            : "Finished assignments are kept here."}
        </div>
      )}
      <div className="hw-grid">
        {shown.map((h) => {
          const d = dueInfo(h.due, !!h.done);
          return (
            <article className={`hw-card ${h.done ? "isdone" : ""}`} key={h.id}>
              <header>
                <b>{h.title}</b>
                {d && (
                  <span className={`hw-due ${d.late ? "late" : d.soon ? "soon" : ""}`}>
                    {d.late ? "Overdue · " : "Due "}
                    {d.label}
                  </span>
                )}
              </header>
              <small className="ac-muted">From {h.teacher}</small>
              {h.instructions && <p className="hw-instr">{h.instructions}</p>}
              <div className="hw-items">
                {h.items.map((i, k) => (
                  <button
                    key={k}
                    className={`hw-item ${i.done ? "ok" : ""}`}
                    onClick={() => openItem(i)}
                    disabled={i.available === false}
                  >
                    <ItemIcon kind={i.kind} />
                    <span>
                      <b>{i.title}</b>
                      <small>
                        {i.kind === "BOOK" ? "Book" : i.kind === "BANK" ? "Question bank" : "Practice test"} ·{" "}
                        {itemNote(i)}
                      </small>
                    </span>
                    <i>{i.done ? "✓" : "Open"}</i>
                  </button>
                ))}
              </div>
              <footer>
                {h.done ? (
                  <button className="hw-donebtn" onClick={() => mark(h, false)} disabled={busy === h.id}>
                    Not done after all
                  </button>
                ) : (
                  <DoneButton busy={busy === h.id} onConfirm={() => mark(h, true)} />
                )}
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}

/* ================= teacher / admin ================= */
function StaffView({
  token,
  user,
  go,
  auto,
}: {
  token: string;
  user: User;
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  auto?: { id?: number; tab?: string } | null;
}) {
  const [list, setList] = useState<Hw[] | null>(null),
    [err, setErr] = useState(""),
    [creating, setCreating] = useState(false),
    [pre, setPre] = useState<number | null>(null),
    [openId, setOpenId] = useState<number | null>(null),
    { flash, toast } = useToast();
  const load = useCallback(async () => {
    try {
      setList(await api<Hw[]>(token, "/hw"));
      setErr("");
    } catch (e: any) {
      setErr(e.message);
      setList([]);
    }
  }, [token]);
  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (auto?.tab === "group" && auto.id) {
      setPre(auto.id);
      setCreating(true);
    }
  }, [auto]);
  const active = (list ?? []).filter((h) => (h.done as number) < (h.total ?? 0)).length;
  return (
    <div className="page hw-page">
      <div className="page-title">
        <div>
          <h1>Assignments</h1>
          <p>
            Give students books and practice tests as homework. They get it in Messages, and you see who has finished.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setPre(null);
            setCreating(true);
          }}
        >
          ＋ New assignment
        </button>
      </div>
      <Err msg={err} />
      {list && list.length > 0 && (
        <div className="ac-stats" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          <div className="ac-stat">
            <small>ASSIGNMENTS</small>
            <strong>{list.length}</strong>
          </div>
          <div className="ac-stat">
            <small>STILL OPEN</small>
            <strong>{active}</strong>
          </div>
          <div className="ac-stat">
            <small>FINISHED BY ALL</small>
            <strong>{list.length - active}</strong>
          </div>
        </div>
      )}
      {list === null && <div className="ac-empty">Loading…</div>}
      {list && !list.length && !err && (
        <div className="ac-empty">
          <b>No assignments yet</b>Choose “New assignment”, pick books or practice tests, and send them to a group or to
          students.
        </div>
      )}
      <div className="hw-grid">
        {list?.map((h) => {
          const d = dueInfo(h.due, (h.done as number) >= (h.total ?? 0));
          const pct = h.total ? Math.round((100 * (h.done as number)) / h.total) : 0;
          return (
            <button className="hw-card staff" key={h.id} onClick={() => setOpenId(h.id)}>
              <header>
                <b>{h.title}</b>
                {d && (
                  <span className={`hw-due ${d.late ? "late" : d.soon ? "soon" : ""}`}>
                    {d.late ? "Overdue · " : "Due "}
                    {d.label}
                  </span>
                )}
              </header>
              <small className="ac-muted">
                {h.audience}
                {user.roles.includes("ADMIN") && h.createdBy ? ` · by ${h.createdBy}` : ""}
              </small>
              <div className="hw-chips">
                {h.items.map((i, k) => (
                  <span key={k} className="hw-chip">
                    <ItemIcon kind={i.kind} />
                    {i.title}
                  </span>
                ))}
              </div>
              <div className="hw-prog">
                <span>
                  <i style={{ width: `${pct}%` }} />
                </span>
                <b>
                  {h.done} of {h.total} done
                </b>
              </div>
            </button>
          );
        })}
      </div>
      {creating && (
        <Create
          token={token}
          pre={pre}
          onClose={() => setCreating(false)}
          onCreated={(n) => {
            setCreating(false);
            flash(`Sent to ${n} student${n === 1 ? "" : "s"}`);
            load();
          }}
        />
      )}
      {openId !== null && (
        <DetailModal
          token={token}
          id={openId}
          go={go}
          onClose={() => setOpenId(null)}
          onChanged={(m) => {
            if (m) flash(m);
            load();
          }}
          onDeleted={() => {
            setOpenId(null);
            flash("Assignment deleted");
            load();
          }}
        />
      )}
      {toast}
    </div>
  );
}

function DetailModal({
  token,
  id,
  go,
  onClose,
  onChanged,
  onDeleted,
}: {
  token: string;
  id: number;
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  onClose: () => void;
  onChanged: (m?: string) => void;
  onDeleted: () => void;
}) {
  const [d, setD] = useState<Detail | null>(null),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [sure, setSure] = useState(false);
  const load = useCallback(async () => {
    try {
      setD(await api<Detail>(token, `/hw/${id}`));
    } catch (e: any) {
      setErr(e.message);
    }
  }, [token, id]);
  useEffect(() => {
    load();
  }, [load]);
  const pending = d?.students.filter((s) => !s.done && s.active).length ?? 0;
  async function remind() {
    setBusy(true);
    try {
      const r = await api<{ reminded: number }>(token, `/hw/${id}/remind`, "POST");
      onChanged(`Reminder sent to ${r.reminded}`);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }
  async function del() {
    setBusy(true);
    try {
      await api(token, `/hw/${id}`, "DELETE");
      onDeleted();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const dd = d ? dueInfo(d.due, false) : null;
  return (
    <Modal title={d?.title ?? "Assignment"} onClose={onClose} wide busy={busy}>
      <Err msg={err} />
      {!d && !err && <p className="ac-muted">Loading…</p>}
      {d && (
        <>
          <p className="ac-muted" style={{ marginTop: 0 }}>
            {d.audience}
            {dd ? ` · due ${dd.label}` : ""}
          </p>
          {d.instructions && <p className="hw-instr">{d.instructions}</p>}
          <div className="hw-chips" style={{ marginBottom: 12 }}>
            {d.items.map((i, k) => (
              <span key={k} className="hw-chip">
                <ItemIcon kind={i.kind} />
                {i.title}
              </span>
            ))}
          </div>
          <div className="hw-table" role="table">
            <div className="hw-row head" role="row">
              <span>STUDENT</span>
              <span>PROGRESS</span>
              <span>STATUS</span>
            </div>
            {d.students.map((s) => (
              <div className="hw-row" role="row" key={s.id}>
                <span className="who">
                  <Avatar name={s.name} size={30} />
                  <b>{s.name}</b>
                </span>
                <span className="hw-prog-items">
                  {s.items.map((i, k) => (
                    <span key={k} className={i.done ? "ok" : ""} title={i.title}>
                      {i.kind === "BOOK" ? "📖" : i.kind === "BANK" ? "🗂" : "⏱"} {itemNote(i)}
                      {i.kind === "TEST" && i.attemptId ? (
                        <button className="ac-link" onClick={() => go("practice", { id: i.attemptId, tab: "result" })}>
                          Results
                        </button>
                      ) : null}
                    </span>
                  ))}
                  {!s.items.length && <em className="ac-muted">Instructions only</em>}
                </span>
                <span>
                  {s.done ? <span className="ac-pill ok">Done</span> : <span className="ac-pill wait">To do</span>}
                </span>
              </div>
            ))}
          </div>
          <div className="ac-actions" style={{ justifyContent: "space-between", marginTop: 14 }}>
            {sure ? (
              <span className="gp-sure">
                Delete for everyone?{" "}
                <button className="ac-link danger" onClick={del} disabled={busy}>
                  Yes, delete
                </button>{" "}
                <button className="ac-link" onClick={() => setSure(false)}>
                  No
                </button>
              </span>
            ) : (
              <button className="ac-link danger" onClick={() => setSure(true)}>
                Delete assignment
              </button>
            )}
            <button className="primary" onClick={remind} disabled={busy || !pending}>
              {pending ? `Remind ${pending} student${pending === 1 ? "" : "s"}` : "Everyone is done"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

type Book = { id: number; title: string; pageCount?: number | null };
type Test = { id: number; name: string; questionCount: number; totalSeconds: number };
function Create({
  token,
  pre,
  onClose,
  onCreated,
}: {
  token: string;
  pre: number | null;
  onClose: () => void;
  onCreated: (n: number) => void;
}) {
  const [title, setTitle] = useState(""),
    [due, setDue] = useState(""),
    [instr, setInstr] = useState(""),
    [books, setBooks] = useState<Book[]>([]),
    [tests, setTests] = useState<Test[]>([]),
    [groups, setGroups] = useState<Group[]>([]),
    [people, setPeople] = useState<Person[]>([]);
  const [items, setItems] = useState<{ kind: "BOOK" | "TEST" | "BANK"; refId: number }[]>([]),
    [gsel, setGsel] = useState<number[]>(pre ? [pre] : []),
    [ssel, setSsel] = useState<number[]>([]);
  const [mat, setMat] = useState<"TEST" | "BOOK" | "BANK">("TEST"),
    [banks, setBanks] = useState<{ id: number; name: string; total: number }[]>([]),
    [q, setQ] = useState(""),
    [sq, setSq] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    api<Book[]>(token, "/books")
      .then(setBooks)
      .catch(() => {});
    api<Test[]>(token, "/pt/tests")
      .then(setTests)
      .catch(() => {});
    api<{ id: number; name: string; total: number; hidden?: boolean }[]>(token, "/qb/banks")
      .then((b) => setBanks(b.filter((x) => !x.hidden)))
      .catch(() => {});
    api<Group[]>(token, "/grp")
      .then(setGroups)
      .catch(() => {});
    api<Person[]>(token, "/acc/users")
      .then((p) => setPeople(p.filter((x) => x.role === "STUDENT" && x.status === "ACTIVE")))
      .catch(() => {});
  }, [token]);
  // the title is optional: it starts as a suggestion made from the chosen materials, and changes freely until the teacher types their own
  const [touched, setTouched] = useState(false);
  const suggestion = useMemo(() => {
    const names = items
      .map((i) =>
        i.kind === "TEST"
          ? tests.find((t) => t.id === i.refId)?.name
          : i.kind === "BANK"
            ? banks.find((b) => b.id === i.refId)?.name
            : books.find((b) => b.id === i.refId)?.title,
      )
      .filter(Boolean) as string[];
    return !names.length
      ? `Homework · ${new Date().toLocaleDateString([], { day: "numeric", month: "short" })}`
      : names.length === 1
        ? names[0]
        : `${names[0]} + ${names.length - 1} more`;
  }, [items, tests, books, banks]);
  useEffect(() => {
    if (!touched) setTitle(suggestion);
  }, [suggestion, touched]);
  const has = (k: string, id: number) => items.some((i) => i.kind === k && i.refId === id);
  const toggleItem = (kind: "BOOK" | "TEST" | "BANK", refId: number) =>
    setItems((v) =>
      has(kind, refId) ? v.filter((i) => !(i.kind === kind && i.refId === refId)) : [...v, { kind, refId }],
    );
  const recipients = useMemo(() => {
    const s = new Set<number>(ssel);
    groups
      .filter((g) => gsel.includes(g.id))
      .forEach((g) => g.members.filter((m) => m.active).forEach((m) => s.add(m.id)));
    return s;
  }, [ssel, gsel, groups]);
  const ml = (
    mat === "TEST"
      ? tests.map((t) => ({
          id: t.id,
          title: t.name,
          sub: `${t.questionCount} questions · ${Math.round(t.totalSeconds / 60)} min`,
        }))
      : mat === "BANK"
        ? banks.map((b) => ({ id: b.id, title: b.name, sub: `${b.total} questions` }))
        : books.map((b) => ({ id: b.id, title: b.title, sub: b.pageCount ? `${b.pageCount} pages` : "PDF" }))
  ).filter((x) => !q.trim() || x.title.toLowerCase().includes(q.trim().toLowerCase()));
  const pl = people.filter((p) => !sq.trim() || p.name.toLowerCase().includes(sq.trim().toLowerCase()));
  async function send() {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ students: number }>(token, "/hw", "POST", {
        title,
        due: due || null,
        instructions: instr,
        items,
        groupIds: gsel,
        studentIds: ssel,
      });
      onCreated(r.students);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const ok = (items.length > 0 || instr.trim().length > 0) && recipients.size > 0;
  return (
    <Modal title="New assignment" onClose={onClose} wide busy={busy}>
      <div className="hw-form">
        <Field label="Title" hint="optional, filled in for you">
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTouched(e.target.value.trim() !== "");
            }}
            placeholder="e.g. Week 3: Algebra practice"
            maxLength={200}
            autoFocus
          />
        </Field>
        <div className="ac-field">
          <span>
            Due date<small>optional</small>
          </span>
          <CalendarPicker
            value={due}
            onChange={setDue}
            min={today()}
            field="No due date"
            clearable
            label="Pick a due date"
          />
        </div>
      </div>
      <Field label="Instructions" hint="optional">
        <textarea
          rows={2}
          value={instr}
          onChange={(e) => setInstr(e.target.value)}
          placeholder="What should the students do? For example: Finish the test untimed and review every mistake."
          maxLength={2000}
        />
      </Field>

      <div className="hw-sec">
        <b>1. Materials</b>
        <span className="ac-muted">
          {items.length ? `${items.length} selected` : "Pick practice tests, question banks and/or books"}
        </span>
      </div>
      <div className="ac-seg" role="tablist">
        <button role="tab" className={mat === "TEST" ? "on" : ""} onClick={() => setMat("TEST")}>
          Practice tests
        </button>
        <button role="tab" className={mat === "BANK" ? "on" : ""} onClick={() => setMat("BANK")}>
          Question banks
        </button>
        <button role="tab" className={mat === "BOOK" ? "on" : ""} onClick={() => setMat("BOOK")}>
          Books
        </button>
      </div>
      <input
        className="gp-search"
        type="search"
        placeholder={
          mat === "TEST" ? "Search practice tests" : mat === "BANK" ? "Search question banks" : "Search books"
        }
        value={q}
        onChange={(e) => setQ(e.target.value)}
        style={{ marginTop: 10 }}
        aria-label="Search materials"
      />
      <div className="ac-picker hw-pick">
        {ml.map((x) => (
          <label className="ac-pick" key={x.id}>
            <input type="checkbox" checked={has(mat, x.id)} onChange={() => toggleItem(mat, x.id)} />
            <ItemIcon kind={mat} />
            <span>
              <b>{x.title}</b>
              <small className="ac-muted" style={{ display: "block" }}>
                {x.sub}
              </small>
            </span>
          </label>
        ))}
        {!ml.length && (
          <p className="ac-muted" style={{ padding: 10, margin: 0 }}>
            {mat === "TEST"
              ? "No practice tests found."
              : mat === "BANK"
                ? "No question banks found."
                : "No books found."}
          </p>
        )}
      </div>
      {mat === "BOOK" && (
        <p className="ac-muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
          Books you assign are shared with those students automatically.
        </p>
      )}
      {mat === "BANK" && (
        <p className="ac-muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
          Question banks you assign are opened for those students automatically.
        </p>
      )}

      <div className="hw-sec">
        <b>2. Who gets it</b>
        <span className="ac-muted">
          {recipients.size
            ? `${recipients.size} student${recipients.size === 1 ? "" : "s"}`
            : "Pick groups and/or students"}
        </span>
      </div>
      {groups.length > 0 && (
        <div className="hw-gchips">
          {groups.map((g) => (
            <button
              type="button"
              key={g.id}
              className={`hw-gchip ${gsel.includes(g.id) ? "on" : ""}`}
              onClick={() => setGsel((v) => (v.includes(g.id) ? v.filter((x) => x !== g.id) : [...v, g.id]))}
              aria-pressed={gsel.includes(g.id)}
            >
              {g.name} <small>{g.members.filter((m) => m.active).length}</small>
            </button>
          ))}
        </div>
      )}
      <input
        className="gp-search"
        type="search"
        placeholder="Search students"
        value={sq}
        onChange={(e) => setSq(e.target.value)}
        aria-label="Search students"
      />
      <div className="ac-picker hw-pick short">
        {pl.map((p) => (
          <label className="ac-pick" key={p.id}>
            <input
              type="checkbox"
              checked={ssel.includes(p.id)}
              onChange={() => setSsel((v) => (v.includes(p.id) ? v.filter((x) => x !== p.id) : [...v, p.id]))}
            />
            <Avatar name={p.name} size={28} />
            <span>{p.name}</span>
            {recipients.has(p.id) && !ssel.includes(p.id) && <small className="ac-muted">via group</small>}
          </label>
        ))}
        {!pl.length && (
          <p className="ac-muted" style={{ padding: 10, margin: 0 }}>
            No active students.
          </p>
        )}
      </div>
      <Err msg={err} />
      <div className="ac-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" onClick={send} disabled={busy || !ok}>
          {busy
            ? "Sending…"
            : recipients.size
              ? `Send to ${recipients.size} student${recipients.size === 1 ? "" : "s"}`
              : "Send"}
        </button>
      </div>
    </Modal>
  );
}
