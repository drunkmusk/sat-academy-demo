"use client";
import { PickStack } from "../shared/motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CalendarPicker from "../shared/CalendarPicker";
import { api, Avatar, Err, Field, Modal, useToast, type Person } from "../account/lib";
import type { Group } from "../people/Groups";
import Layer from "../people/Layer";
import { Chips, Empty, Fail, SearchBox, Skeleton } from "../staff/assess";
import { Icon, type IconName } from "../staff/icons";
import { AssignmentLog, itemNote, type Hw, type HwItem } from "./Assignments";

/** The teacher and administrator side of Assignments. Students and chat cards use Assignments.tsx. */

type Go = (v: string, arg?: { id?: number; tab?: string }) => void;
type User = { id: number; name: string; roles: string[] };
type Kind = HwItem["kind"];
type Detail = {
  id: number;
  title: string;
  instructions: string;
  due: string | null;
  audience: string;
  items: HwItem[];
  students: { id: number; name: string; active: boolean; done: boolean; doneAt: number; items: HwItem[] }[];
};

const KIND: Record<Kind, { icon: IconName; word: string; many: string }> = {
  TEST: { icon: "practice", word: "Practice test", many: "Practice tests" },
  BANK: { icon: "qbank", word: "Question bank", many: "Question banks" },
  BOOK: { icon: "books", word: "Book", many: "Books" },
  REC: { icon: "recordings", word: "Recording", many: "Recordings" },
};
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Whole days from today to the due date; negative once it has passed. */
const daysLeft = (due: string) =>
  Math.round((new Date(due + "T00:00:00").getTime() - new Date(ymd(new Date()) + "T00:00:00").getTime()) / 864e5);
const dueDate = (due: string) => new Date(due + "T00:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
const finished = (h: Hw) => (h.done as number) >= (h.total ?? 0);
const overdue = (h: Hw) => !!h.due && !finished(h) && daysLeft(h.due) < 0;

function DuePill({ due, done }: { due: string | null; done: boolean }) {
  if (done) return <span className="as-pill ok">All done</span>;
  if (!due) return <span className="as-pill">No due date</span>;
  const d = daysLeft(due);
  if (d < 0) return <span className="as-pill bad">Overdue · {dueDate(due)}</span>;
  if (d <= 2)
    return (
      <span className="as-pill warn">{d === 0 ? "Due today" : d === 1 ? "Due tomorrow" : `Due in ${d} days`}</span>
    );
  return <span className="as-pill">Due {dueDate(due)}</span>;
}

const Meter = ({ done, total }: { done: number; total: number }) => (
  <span className="as-meter">
    <span aria-hidden>
      <i style={{ width: `${total ? Math.round((100 * done) / total) : 0}%` }} />
    </span>
    {done} of {total} done
  </span>
);

const Materials = ({ items }: { items: HwItem[] }) => (
  <span className="as-materials">
    {items.map((i, k) => (
      <span key={k}>
        <Icon name={KIND[i.kind].icon} size={15} />
        <span className="as-sr">{KIND[i.kind].word}: </span>
        {i.title}
      </span>
    ))}
    {!items.length && <span className="none">Instructions only</span>}
  </span>
);

type Filter = "all" | "open" | "late" | "done";

export default function StaffAssignments({
  token,
  user,
  go,
  auto,
}: {
  token: string;
  user: User;
  go: Go;
  auto?: { id?: number; tab?: string } | null;
}) {
  const [list, setList] = useState<Hw[] | null>(null),
    [failed, setFailed] = useState(false),
    [filter, setFilter] = useState<Filter>("all"),
    [q, setQ] = useState(""),
    [creating, setCreating] = useState(false),
    [pre, setPre] = useState<number | null>(null),
    [openId, setOpenId] = useState<number | null>(null),
    { flash, toast } = useToast();
  const newButton = useRef<HTMLButtonElement>(null);
  const load = useCallback(async () => {
    try {
      setList(await api<Hw[]>(token, "/hw"));
      setFailed(false);
    } catch {
      setFailed(true);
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
  const admin = user.roles.includes("ADMIN");
  const all = list ?? [];
  const test: Record<Filter, (h: Hw) => boolean> = {
    all: () => true,
    open: (h) => !finished(h),
    late: overdue,
    done: finished,
  };
  const matched = all.filter((h) =>
    `${h.title} ${h.audience ?? ""} ${h.createdBy ?? ""} ${h.items.map((i) => i.title).join(" ")}`
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const shown = matched.filter(test[filter]);
  const create = () => {
    setPre(null);
    setCreating(true);
  };
  return (
    <div className="page hw-page">
      <div className="page-title">
        <div>
          <h1>Assignments</h1>
          <p>Send practice tests, question banks, books or recordings as homework, and see who has finished.</p>
        </div>
        <button className="primary" ref={newButton} onClick={create}>
          <Icon name="plus" size={18} /> New assignment
        </button>
      </div>
      <div className="as">
        {failed && (
          <Fail
            message={list ? "Could not refresh. The list may be out of date." : "Could not load assignments."}
            onRetry={load}
          />
        )}
        {!list ? (
          failed ? null : (
            <Skeleton label="Loading assignments" />
          )
        ) : !list.length ? (
          <Empty
            title="No assignments yet"
            action={
              <button type="button" className="as-btn gold" onClick={create}>
                New assignment
              </button>
            }
          >
            Pick materials, choose a group or students, and send. Each student gets it in Messages.
          </Empty>
        ) : (
          <>
            <div className="as-bar">
              <SearchBox value={q} onChange={setQ} label="Search title, student, group or material" />
            </div>
            <Chips
              label="Status"
              value={filter}
              onChange={setFilter}
              options={[
                { key: "all", label: "All", count: matched.length },
                { key: "open", label: "Open", count: matched.filter(test.open).length },
                { key: "late", label: "Overdue", count: matched.filter(test.late).length },
                { key: "done", label: "Finished by all", count: matched.filter(test.done).length },
              ]}
            />
            {!shown.length ? (
              <Empty
                title="No assignment matches"
                action={
                  <button
                    type="button"
                    className="as-btn"
                    onClick={() => {
                      setQ("");
                      setFilter("all");
                    }}
                  >
                    Show all assignments
                  </button>
                }
              />
            ) : (
              <div className="as-card">
                <ul className="as-list" aria-label="Assignments">
                  {shown.map((h) => (
                    <li key={h.id}>
                      <button type="button" className="as-hw" onClick={() => setOpenId(h.id)}>
                        <span className="main">
                          <span className="t">
                            <b>{h.title}</b>
                            <DuePill due={h.due} done={finished(h)} />
                          </span>
                          <span className="who">
                            {h.audience}
                            {admin && h.createdBy ? ` · by ${h.createdBy}` : ""}
                          </span>
                          <Materials items={h.items} />
                        </span>
                        <Meter done={h.done as number} total={h.total ?? 0} />
                        <Icon name="right" size={18} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
      {creating && (
        <Layer>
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
        </Layer>
      )}
      {openId !== null && (
        <Layer>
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
              // take the row out now, so focus is not handed back to something about to disappear
              setList((now) => now?.filter((h) => h.id !== openId) ?? null);
              load();
              requestAnimationFrame(() => newButton.current?.focus({ preventScroll: true }));
            }}
          />
        </Layer>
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
  go: Go;
  onClose: () => void;
  onChanged: (m?: string) => void;
  onDeleted: () => void;
}) {
  const [d, setD] = useState<Detail | null>(null),
    [failed, setFailed] = useState(false),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [sure, setSure] = useState(false),
    [who, setWho] = useState<"all" | "todo" | "done">("all"),
    [logOf, setLogOf] = useState<{ id: number; name: string } | null>(null);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setD(await api<Detail>(token, `/hw/${id}`));
    } catch {
      setFailed(true);
    }
  }, [token, id]);
  useEffect(() => {
    load();
  }, [load]);
  const pending = d?.students.filter((s) => !s.done && s.active).length ?? 0;
  const done = d?.students.filter((s) => s.done).length ?? 0;
  async function remind() {
    setBusy(true);
    setErr("");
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
    setErr("");
    try {
      await api(token, `/hw/${id}`, "DELETE");
      onDeleted();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const rows = d?.students.filter((s) => who === "all" || (who === "done") === s.done) ?? [];
  return (
    // Escape reaches every open dialog: while the activity log is on top, only the log may close
    <Modal title={d?.title ?? "Assignment"} onClose={() => logOf || onClose()} wide busy={busy}>
      <div className="as as-detail-body">
        <Err msg={err} />
        {failed && <Fail message="Could not load this assignment." onRetry={load} />}
        {!d && !failed && <Skeleton label="Loading assignment" rows={2} />}
        {d && (
          <>
            <div className="as-bar">
              <DuePill due={d.due} done={done >= d.students.length} />
              <p className="as-note">{d.audience}</p>
              <span className="as-end">
                <Meter done={done} total={d.students.length} />
              </span>
            </div>
            {d.instructions && <p className="hw-instr">{d.instructions}</p>}
            <Materials items={d.items} />
            <Chips
              label="Which students"
              value={who}
              onChange={setWho}
              options={[
                { key: "all", label: "All", count: d.students.length },
                { key: "todo", label: "Not done", count: d.students.length - done },
                { key: "done", label: "Done", count: done },
              ]}
            />
            <div className="as-card">
              {!rows.length ? (
                <Empty title={who === "done" ? "Nobody has finished yet" : "Everyone has finished"} />
              ) : (
                <table className="as-table" aria-label="Student progress">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Progress</th>
                      <th>Status</th>
                      <th aria-label="Activity" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <span className="as-person">
                            <Avatar name={s.name} size={28} />
                            <b>{s.name}</b>
                          </span>
                        </td>
                        <td className="wide">
                          {s.items.map((i, k) => (
                            <span key={k} className={`as-progress${i.done ? " ok" : ""}`}>
                              <Icon name={i.done ? "check" : KIND[i.kind].icon} size={15} />
                              <span>
                                <span className="as-sr">{i.title}: </span>
                                {itemNote(i)}
                              </span>
                              {i.kind === "TEST" && i.attemptId ? (
                                <button
                                  type="button"
                                  className="as-link"
                                  onClick={() => go("practice", { id: i.attemptId, tab: "result" })}
                                >
                                  Results
                                </button>
                              ) : null}
                            </span>
                          ))}
                          {!s.items.length && <span className="as-note">Instructions only</span>}
                        </td>
                        <td data-label="Status">
                          <span className={`as-pill ${s.done ? "ok" : "warn"}`}>{s.done ? "Done" : "To do"}</span>
                        </td>
                        <td className="actions">
                          <button
                            type="button"
                            className="as-btn"
                            onClick={() => setLogOf(s)}
                            aria-label={`Activity log of ${s.name}`}
                          >
                            Activity
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <p className="as-note">A sent assignment can’t be edited. To change it, delete it and send a new one.</p>
            <div className="as-bar as-foot">
              {sure ? (
                <span className="as-confirm" role="group" aria-label="Confirm deletion">
                  <b>Delete for every student?</b>
                  <button type="button" className="as-btn" autoFocus onClick={() => setSure(false)} disabled={busy}>
                    Keep it
                  </button>
                  <button type="button" className="as-btn danger solid" onClick={del} disabled={busy}>
                    Yes, delete
                  </button>
                </span>
              ) : (
                <button type="button" className="as-btn danger" onClick={() => setSure(true)}>
                  Delete assignment
                </button>
              )}
              <button type="button" className="as-btn gold as-end" onClick={remind} disabled={busy || !pending}>
                <Icon name="bell" size={16} />
                {pending ? `Remind ${pending} student${pending === 1 ? "" : "s"}` : "Everyone is done"}
              </button>
            </div>
          </>
        )}
      </div>
      {logOf && d && (
        <Layer>
          <AssignmentLog
            token={token}
            hwId={id}
            studentId={logOf.id}
            title={`${logOf.name} · ${d.title}`}
            onClose={() => setLogOf(null)}
          />
        </Layer>
      )}
    </Modal>
  );
}

type Option = { id: number; title: string; sub: string };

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
    [touched, setTouched] = useState(false),
    [due, setDue] = useState(""),
    [instr, setInstr] = useState("");
  const [options, setOptions] = useState<Partial<Record<Kind, Option[]>>>({}),
    [groups, setGroups] = useState<Group[] | null>(null),
    [people, setPeople] = useState<Person[] | null>(null),
    [failed, setFailed] = useState(false);
  const [items, setItems] = useState<{ kind: Kind; refId: number }[]>([]),
    [gsel, setGsel] = useState<number[]>(pre ? [pre] : []),
    [ssel, setSsel] = useState<number[]>([]);
  const [mat, setMat] = useState<Kind>("TEST"),
    [q, setQ] = useState(""),
    [sq, setSq] = useState(""),
    [busy, setBusy] = useState(false),
    [discard, setDiscard] = useState(false),
    [err, setErr] = useState("");

  const load = useCallback(() => {
    setFailed(false);
    const fail = () => setFailed(true);
    const put = (kind: Kind, list: Option[]) => setOptions((o) => ({ ...o, [kind]: list }));
    api<{ id: number; name: string; questionCount: number; totalSeconds: number }[]>(token, "/pt/tests")
      .then((l) =>
        put(
          "TEST",
          l.map((t) => ({
            id: t.id,
            title: t.name,
            sub: `${t.questionCount} questions · ${Math.round(t.totalSeconds / 60)} min`,
          })),
        ),
      )
      .catch(fail);
    api<{ id: number; name: string; total: number; hidden?: boolean }[]>(token, "/qb/banks")
      .then((l) =>
        put(
          "BANK",
          l.filter((b) => !b.hidden).map((b) => ({ id: b.id, title: b.name, sub: `${b.total} questions` })),
        ),
      )
      .catch(fail);
    api<{ id: number; title: string; pageCount?: number | null }[]>(token, "/books")
      .then((l) =>
        put(
          "BOOK",
          l.map((b) => ({ id: b.id, title: b.title, sub: b.pageCount ? `${b.pageCount} pages` : "PDF" })),
        ),
      )
      .catch(fail);
    api<{ id: number; title: string }[]>(token, "/recordings")
      .then((l) =>
        put(
          "REC",
          l.map((r) => ({ id: r.id, title: r.title, sub: "Class recording" })),
        ),
      )
      .catch(fail);
    api<Group[]>(token, "/grp").then(setGroups).catch(fail);
    api<Person[]>(token, "/acc/users")
      .then((p) => setPeople(p.filter((x) => x.role === "STUDENT" && x.status === "ACTIVE")))
      .catch(fail);
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);

  const nameOf = useCallback(
    (i: { kind: Kind; refId: number }) => options[i.kind]?.find((o) => o.id === i.refId)?.title,
    [options],
  );
  // the title is optional: it starts as a suggestion made from the chosen materials, and changes freely until the teacher types their own
  const suggestion = useMemo(() => {
    const names = items.map(nameOf).filter(Boolean) as string[];
    return !names.length
      ? `Homework · ${new Date().toLocaleDateString([], { day: "numeric", month: "short" })}`
      : names.length === 1
        ? names[0]
        : `${names[0]} + ${names.length - 1} more`;
  }, [items, nameOf]);
  useEffect(() => {
    if (!touched) setTitle(suggestion);
  }, [suggestion, touched]);
  const has = (k: Kind, id: number) => items.some((i) => i.kind === k && i.refId === id);
  const toggleItem = (kind: Kind, refId: number) =>
    setItems((v) =>
      has(kind, refId) ? v.filter((i) => !(i.kind === kind && i.refId === refId)) : [...v, { kind, refId }],
    );
  const recipients = useMemo(() => {
    const s = new Set<number>(ssel);
    (groups ?? [])
      .filter((g) => gsel.includes(g.id))
      .forEach((g) => g.members.filter((m) => m.active).forEach((m) => s.add(m.id)));
    return s;
  }, [ssel, gsel, groups]);
  const list = options[mat];
  const shownItems = (list ?? []).filter((x) => x.title.toLowerCase().includes(q.trim().toLowerCase()));
  const shownPeople = (people ?? []).filter((p) => p.name.toLowerCase().includes(sq.trim().toLowerCase()));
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
  const dirty = touched || !!instr.trim() || !!due || items.length > 0 || ssel.length > 0;
  const tryClose = () => (dirty ? setDiscard(true) : onClose());
  const students = `${recipients.size} student${recipients.size === 1 ? "" : "s"}`;
  if (discard)
    return (
      <Modal title="Discard this assignment?" onClose={() => setDiscard(false)}>
        <p style={{ marginTop: 0 }}>It has not been sent.</p>
        <div className="ac-actions">
          <button className="secondary" autoFocus onClick={() => setDiscard(false)}>
            Keep editing
          </button>
          <button className="confirm-delete-chat" onClick={onClose}>
            Discard
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title="New assignment" onClose={tryClose} wide busy={busy}>
      <div className="as as-compose">
        {failed && <Fail message="Some lists could not be loaded." onRetry={load} />}
        <div className="cols">
          <div className="col">
            <div className="hw-form">
              <Field label="Title" hint="optional">
                <input
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setTouched(e.target.value.trim() !== "");
                  }}
                  placeholder="e.g. Week 3: Algebra practice"
                  maxLength={200}
                />
              </Field>
              <div className="ac-field">
                <span>
                  Due date<small>optional</small>
                </span>
                <CalendarPicker
                  value={due}
                  onChange={setDue}
                  min={ymd(new Date())}
                  field="No due date"
                  clearable
                  label="Pick a due date"
                />
              </div>
            </div>
            <Field label="Instructions" hint="optional">
              <textarea
                rows={3}
                value={instr}
                onChange={(e) => setInstr(e.target.value)}
                placeholder="What should the students do?"
                maxLength={2000}
              />
            </Field>
          </div>

          <div className="col">
            <h3>Materials</h3>
            <Chips
              label="Kind of material"
              value={mat}
              onChange={(k) => {
                setMat(k);
                setQ("");
              }}
              options={(["TEST", "BANK", "BOOK", "REC"] as const).map((k) => ({
                key: k,
                label: KIND[k].many,
                count: items.filter((i) => i.kind === k).length || undefined,
              }))}
            />
            <SearchBox value={q} onChange={setQ} label={`Search ${KIND[mat].many.toLowerCase()}`} />
            <div className="ac-picker as-picker">
              {!list ? (
                <p className="as-note">{failed ? "Not loaded." : "Loading…"}</p>
              ) : !shownItems.length ? (
                <p className="as-note">
                  {list.length ? "Nothing matches." : `No ${KIND[mat].many.toLowerCase()} yet.`}
                </p>
              ) : (
                shownItems.map((x) => (
                  <label className="ac-pick" key={x.id}>
                    <input type="checkbox" checked={has(mat, x.id)} onChange={() => toggleItem(mat, x.id)} />
                    <span>
                      <b>{x.title}</b>
                      <small>{x.sub}</small>
                    </span>
                  </label>
                ))
              )}
            </div>
            <p className="as-note">
              {KIND[mat].many} you assign are {mat === "TEST" || mat === "BANK" ? "opened for" : "shared with"} those
              students automatically.
            </p>
          </div>

          <div className="col">
            <h3>Who gets it</h3>
            {!!groups?.length && (
              <div className="as-groups" role="group" aria-label="Groups">
                {groups.map((g) => (
                  <button
                    type="button"
                    key={g.id}
                    aria-pressed={gsel.includes(g.id)}
                    onClick={() => setGsel((v) => (v.includes(g.id) ? v.filter((x) => x !== g.id) : [...v, g.id]))}
                  >
                    {gsel.includes(g.id) && <Icon name="check" size={15} />}
                    {g.name} <small>{g.members.filter((m) => m.active).length}</small>
                  </button>
                ))}
              </div>
            )}
            <SearchBox value={sq} onChange={setSq} label="Search students" />
            <div className="ac-picker as-picker">
              {!people ? (
                <p className="as-note">{failed ? "Not loaded." : "Loading…"}</p>
              ) : !shownPeople.length ? (
                <p className="as-note">{people.length ? "No student matches." : "No active students."}</p>
              ) : (
                shownPeople.map((p) => {
                  const viaGroup = recipients.has(p.id) && !ssel.includes(p.id);
                  return (
                    <label className="ac-pick" key={p.id}>
                      <input
                        type="checkbox"
                        checked={ssel.includes(p.id)}
                        onChange={() => setSsel((v) => (v.includes(p.id) ? v.filter((x) => x !== p.id) : [...v, p.id]))}
                      />
                      <Avatar name={p.name} size={28} />
                      <span>
                        <b>{p.name}</b>
                        {viaGroup && <small>Already included by a group</small>}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>
        {items.length > 0 && (
          <div className="as-chosen" aria-label="Chosen materials">
            {items.map((i) => (
              <button
                type="button"
                key={`${i.kind}-${i.refId}`}
                onClick={() => toggleItem(i.kind, i.refId)}
                aria-label={`Remove ${nameOf(i)}`}
              >
                <Icon name={KIND[i.kind].icon} size={15} />
                <span>{nameOf(i)}</span>
                <Icon name="close" size={14} />
              </button>
            ))}
          </div>
        )}
        <Err msg={err} />
        {ssel.length > 0 && <PickStack names={(people ?? []).filter((p) => ssel.includes(p.id)).map((p) => p.name)} />}
        <div className="as-bar as-send">
          <p className="as-note" role="status">
            {items.length} material{items.length === 1 ? "" : "s"} · {students}
            {!ok && ` · ${recipients.size ? "add a material or instructions" : "choose who gets it"}`}
          </p>
          <button type="button" className="as-btn as-end" onClick={tryClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="as-btn gold" onClick={send} disabled={busy || !ok}>
            {busy ? "Sending…" : recipients.size ? `Send to ${students}` : "Send"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
