"use client";
import { useSwipeReveal } from "../shared/motion";
/* The people table states its roles although they are the native ones: on narrow screens its cells are laid out as
   blocks, and Safari then drops table meaning from a table that does not say what it is. */
/* eslint-disable jsx-a11y/no-interactive-element-to-noninteractive-role */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CardModal, ContactModal } from "../attendance/Payments";
import { arrowNav } from "../shared/useDialog";
import { Icon } from "../staff/icons";
import GroupsPanel from "./Groups";
import Layer from "./Layer";
import {
  api,
  ago,
  Avatar,
  InviteSent,
  Err,
  Field,
  fmtDate,
  KINDS,
  Modal,
  Person,
  PREFS,
  RolePill,
  ScoreTable,
  ScoreTrend,
  StatusPill,
  useToast,
} from "../account/lib";
import "./people.css";
import { today } from "../shared/today";

type User = { id: number; name: string; roles: string[] };
type Tab = "STUDENT" | "TEACHER" | "ADMIN" | "GROUPS";
const TAB_NAME: Record<Tab, string> = { STUDENT: "Students", TEACHER: "Teachers", ADMIN: "Admins", GROUPS: "Groups" };

/** A failed connection surfaces as the browser's own "Failed to fetch"; say it in words instead. */
const plain = (e: unknown) =>
  e instanceof TypeError ? "Could not reach the server. Check your connection and try again." : (e as Error).message;

export default function People({
  token,
  user,
  go,
  openReq,
  can = () => true,
}: {
  token: string;
  user: User;
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  openReq?: { id?: number; tab?: string } | null;
  /** False for pages this installation does not offer (tests-only mode), so their shortcuts are not shown. */
  can?: (v: string) => boolean;
}) {
  const isAdmin = user.roles.includes("ADMIN");
  const [all, setAll] = useState<Person[]>([]),
    [loaded, setLoaded] = useState(false),
    [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("STUDENT"),
    [status, setStatus] = useState<"ACTIVE" | "INACTIVE" | "ALL">("ACTIVE"),
    [q, setQ] = useState("");
  const swipe = useSwipeReveal();
  const [open, setOpen] = useState<number | null>(null),
    [creating, setCreating] = useState(false),
    [outbox, setOutbox] = useState(false);
  const { flash, toast } = useToast();

  const load = useCallback(async () => {
    try {
      setAll(await api<Person[]>(token, "/acc/users"));
      setErr("");
    } catch (e: any) {
      setErr(plain(e));
    }
    setLoaded(true);
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (openReq?.id) {
      setStatus("ALL");
      setOpen(openReq.id);
    } else if (openReq?.tab === "create" && isAdmin) setCreating(true);
  }, [openReq]); // eslint-disable-line react-hooks/exhaustive-deps

  const teachers = all.filter((p) => p.role !== "STUDENT");
  const counts = {
    students: all.filter((p) => p.role === "STUDENT" && p.status === "ACTIVE").length,
    teachers: all.filter((p) => p.role === "TEACHER" && p.status === "ACTIVE").length,
    inactive: all.filter((p) => p.status === "INACTIVE").length,
    unassigned: all.filter((p) => p.role === "STUDENT" && p.status === "ACTIVE" && !p.teachers?.length).length,
  };
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter(
      (p) =>
        (isAdmin ? p.role === tab : true) &&
        (status === "ALL" || p.status === status) &&
        (!needle || `${p.name} ${p.email} ${p.phone}`.toLowerCase().includes(needle)),
    );
  }, [all, tab, status, q, isAdmin]);
  const showStudents = !isAdmin || tab === "STUDENT";
  const tabs = (isAdmin ? ["STUDENT", "TEACHER", "ADMIN", "GROUPS"] : ["STUDENT", "GROUPS"]) as Tab[];
  const stat = (n: number) => (loaded && !(err && !all.length) ? n : "–");
  const stats: { label: string; value: number; warn?: boolean }[] = [
    { label: "Active students", value: counts.students },
    isAdmin
      ? { label: "Teachers", value: counts.teachers }
      : { label: "With a score", value: all.filter((p) => p.status === "ACTIVE" && p.scoreCount).length },
    { label: "Inactive", value: counts.inactive },
    isAdmin
      ? { label: "No teacher yet", value: counts.unassigned, warn: counts.unassigned > 0 }
      : {
          label: "No practice, 7 days",
          value: all.filter((p) => p.status === "ACTIVE" && Date.now() - (p.lastPracticeAt || 0) > 7 * 864e5).length,
        },
  ];

  return (
    <div className="page ac-page pp">
      <div className="page-title">
        <div>
          <h1>{isAdmin ? "People" : "My students"}</h1>
          <p>
            {isAdmin
              ? "Create accounts, connect students with teachers, and keep a record of every score. Inactive people cannot sign in, but nothing about them is lost."
              : "The students connected to you. Open one to record scores or send a message."}
          </p>
        </div>
        {isAdmin && (
          <div className="pp-head-actions">
            <button className="secondary pp-btn" onClick={() => setOutbox(true)}>
              <Icon name="mail" size={18} />
              Test-mode emails
            </button>
            <button className="primary pp-btn" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} />
              Add person
            </button>
          </div>
        )}
      </div>
      <dl className="pp-stats">
        {stats.map((s) => (
          <div key={s.label} className={s.warn ? "warn" : undefined}>
            <dt>{s.label}</dt>
            <dd>{stat(s.value)}</dd>
          </div>
        ))}
      </dl>

      <div className="pp-tools">
        <div
          className="pp-tabs"
          role="tablist"
          aria-label="People lists"
          tabIndex={-1}
          onKeyDown={(e) => arrowNav(e, "[role=tab]")?.click()}
        >
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`pp-tab-${t}`}
              aria-selected={tab === t}
              aria-controls="pp-panel"
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
            >
              {TAB_NAME[t]}
            </button>
          ))}
        </div>
        {tab !== "GROUPS" && (
          <div className="pp-filters">
            <div className="pp-search">
              <Icon name="search" size={18} />
              <input
                type="search"
                placeholder="Search name, email or phone"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Search people"
              />
            </div>
            <div className="pp-status" role="group" aria-label="Account status">
              {(["ACTIVE", "INACTIVE", "ALL"] as const).map((s) => (
                <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                  {s === "ACTIVE" ? "Active" : s === "INACTIVE" ? "Inactive" : "All"}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div id="pp-panel" role="tabpanel" aria-labelledby={`pp-tab-${tab}`}>
        {tab === "GROUPS" ? (
          <GroupsPanel
            token={token}
            isAdmin={isAdmin}
            students={all.filter((p) => p.role === "STUDENT" && p.status === "ACTIVE")}
            flash={flash}
            onAssign={can("assignments") ? (gid) => go("assignments", { id: gid, tab: "group" }) : undefined}
          />
        ) : (
          <>
            {err && (
              <div className="pp-error">
                <Err msg={err} />
                <button type="button" className="secondary pp-btn" onClick={load}>
                  <Icon name="refresh" size={18} />
                  Try again
                </button>
              </div>
            )}
            <p className="pp-count" role="status">
              {loaded && (all.length > 0 || !err) ? `${rows.length} ${rows.length === 1 ? "person" : "people"}` : ""}
            </p>
            {!loaded ? (
              <Skeleton />
            ) : rows.length > 0 ? (
              <div className="pp-list">
                <table className="pp-table" role="table">
                  <caption className="pp-sr">{isAdmin ? TAB_NAME[tab] : "My students"}</caption>
                  <colgroup>
                    <col className="w-who" />
                    <col className="w-teach" />
                    <col className="w-score" />
                    {showStudents && <col className="w-act" />}
                    <col className="w-status" />
                    <col className="w-go" />
                  </colgroup>
                  <thead>
                    <tr role="row">
                      <th role="columnheader" scope="col">
                        Name
                      </th>
                      <th role="columnheader" scope="col">
                        {showStudents ? "Teacher" : "Students"}
                      </th>
                      <th role="columnheader" scope="col">
                        {showStudents ? "Latest score" : "Last sign-in"}
                      </th>
                      {showStudents && (
                        <th role="columnheader" scope="col">
                          Last practice
                        </th>
                      )}
                      <th role="columnheader" scope="col">
                        Status
                      </th>
                      <td aria-hidden />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr
                        role="row"
                        key={p.id}
                        className={p.status === "INACTIVE" ? "inactive" : undefined}
                        onClick={() => setOpen(p.id)}
                        {...swipe}
                      >
                        <td role="cell" className="c-who">
                          <div className="pp-who">
                            <Avatar name={p.name} />
                            <div>
                              <button type="button" className="pp-name" aria-haspopup="dialog">
                                {p.name}
                              </button>
                              <small title={p.email}>{p.email}</small>
                            </div>
                          </div>
                        </td>
                        <td role="cell" className="c-teach" data-label={p.role === "STUDENT" ? "Teacher" : "Students"}>
                          {p.role === "STUDENT" ? (
                            p.teachers?.length ? (
                              p.teachers.map((t) => t.name).join(", ")
                            ) : (
                              <span className="pp-flag">
                                <Icon name="alert" size={15} />
                                Not assigned
                              </span>
                            )
                          ) : (
                            `${p.studentCount ?? 0} active student${p.studentCount === 1 ? "" : "s"}`
                          )}
                        </td>
                        {p.role === "STUDENT" ? (
                          <td role="cell" className="c-score" data-label="Score">
                            {p.latestScore ? (
                              <span className="pp-score">
                                <b>{p.latestScore.total}</b>
                                <small>{fmtDate(p.latestScore.takenOn)}</small>
                              </span>
                            ) : (
                              <span className="pp-none">No score yet</span>
                            )}
                          </td>
                        ) : (
                          <td role="cell" className="c-score" data-label="Sign-in">
                            {ago(p.lastLoginAt)}
                          </td>
                        )}
                        {showStudents && (
                          <td role="cell" className="c-act" data-label="Practised">
                            {ago(p.lastPracticeAt || 0)}
                          </td>
                        )}
                        <td role="cell" className="c-status">
                          <StatusPill status={p.status} activated={p.activated} />
                        </td>
                        <td className="c-go" aria-hidden>
                          <Icon name="right" size={18} />
                        </td>
                        <td role="cell" className="c-swipe">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              go("inbox", { id: p.id });
                            }}
                          >
                            Message
                          </button>
                          {p.phone && (
                            <a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`} onClick={(e) => e.stopPropagation()}>
                              Call
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : err && !all.length ? null : (
              <div className="pp-empty">
                <Icon name={q ? "search" : "people"} size={28} />
                <b>{q ? `No one matches “${q}”` : status === "INACTIVE" ? "No inactive people" : "No one here yet"}</b>
                <p>
                  {q
                    ? "Check the spelling, or search by email or phone."
                    : isAdmin && status === "ACTIVE"
                      ? "Use “Add person” to create the first account."
                      : "Try changing the filters."}
                </p>
                {q ? (
                  <button type="button" className="secondary pp-btn" onClick={() => setQ("")}>
                    Clear search
                  </button>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>

      {open !== null && (
        <Drawer
          id={open}
          token={token}
          isAdmin={isAdmin}
          teacherChoices={teachers.filter((t) => t.role === "TEACHER" || t.role === "ADMIN")}
          onClose={() => setOpen(null)}
          onChanged={load}
          go={go}
          flash={flash}
          can={can}
        />
      )}
      {creating && (
        <Layer>
          <CreateDialog
            token={token}
            teachers={teachers.filter((t) => t.status === "ACTIVE")}
            onClose={() => setCreating(false)}
            onCreated={() => {
              load();
            }}
          />
        </Layer>
      )}
      {outbox && (
        <Layer>
          <Outbox token={token} onClose={() => setOutbox(false)} />
        </Layer>
      )}
      {toast}
    </div>
  );
}

const Skeleton = () => (
  <div className="pp-list pp-skel" aria-busy="true">
    <span className="pp-sr">Loading…</span>
    {[0, 1, 2, 3, 4].map((i) => (
      <div key={i} aria-hidden>
        <i />
        <i />
        <i />
      </div>
    ))}
  </div>
);

/* ---------- test-mode emails ---------- */
function Outbox({ token, onClose }: { token: string; onClose: () => void }) {
  const [mails, setMails] = useState<{ id: number; to: string; subject: string; body: string; at: number }[] | null>(
      null,
    ),
    [err, setErr] = useState("");
  useEffect(() => {
    api(token, "/acc/outbox")
      .then(setMails)
      .catch((e) => setErr(e.message));
  }, [token]);
  return (
    <Modal title="Test-mode emails" onClose={onClose} wide>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        No mail server is connected yet, so emails the system would send are kept here for review. Connecting real
        sending is a one-class change.
      </p>
      <Err msg={err} />
      {mails === null && !err && <p className="ac-muted">Loading…</p>}
      {mails?.length === 0 && <p className="ac-muted">No emails yet. Create a person to see an invitation.</p>}
      {mails?.map((m) => (
        <div className="ac-mail" key={m.id}>
          <b>{m.subject}</b>
          <small>
            To {m.to} · {ago(m.at)}
          </small>
          <pre>{m.body}</pre>
        </div>
      ))}
    </Modal>
  );
}

/* ---------- create ---------- */
function CreateDialog({
  token,
  teachers,
  onClose,
  onCreated,
}: {
  token: string;
  teachers: Person[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [f, setF] = useState({
      role: "STUDENT" as Tab,
      name: "",
      email: "",
      phone: "",
      price: "",
      currency: "AMD",
      startingCount: "",
    }),
    [tids, setTids] = useState<number[]>([]);
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [done, setDone] = useState<{ email: string; code?: string } | null>(null);
  async function submit() {
    setBusy(true);
    setErr("");
    try {
      const r = await api(token, "/acc/users", "POST", {
        ...f,
        price: f.role === "STUDENT" ? f.price.trim() : "",
        startingCount: f.role === "STUDENT" ? f.startingCount.trim() : "",
        teacherIds: f.role === "STUDENT" ? tids : undefined,
      });
      setDone({ email: r.person.email, code: r.invite.devCode });
      onCreated();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }
  return (
    <Modal title={done ? "Invitation sent" : "Add person"} onClose={onClose} busy={busy}>
      {done ? (
        <InviteSent title="Invitation sent" kind="invite" email={done.email} devCode={done.code} onDone={onClose} />
      ) : (
        <>
          <div className="ac-field">
            <span>Role</span>
            <div className="ac-seg">
              {(["STUDENT", "TEACHER", "ADMIN"] as Tab[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={f.role === r ? "on" : ""}
                  onClick={() => setF({ ...f, role: r })}
                >
                  {r === "STUDENT" ? "Student" : r === "TEACHER" ? "Teacher" : "Admin"}
                </button>
              ))}
            </div>
          </div>
          <Err msg={err} />
          <Field label="Full name">
            <input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" />
          </Field>
          <div className="ac-row2">
            <Field label="Email" hint="Used to sign in">
              <input
                type="email"
                value={f.email}
                onChange={(e) => setF({ ...f, email: e.target.value })}
                autoComplete="off"
              />
            </Field>
            <Field label="Phone / WhatsApp" hint="Optional">
              <input
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
                placeholder="+1 555 010 1234"
                inputMode="tel"
              />
            </Field>
          </div>
          {f.role === "STUDENT" && (
            <div className="ac-field">
              <span>
                Price of one class <small>Optional · can be changed later</small>
              </span>
              <div className="ac-price">
                <input
                  inputMode="numeric"
                  value={f.price}
                  onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d]/g, "") })}
                  placeholder={f.currency === "USD" ? "e.g. 15" : "e.g. 6000"}
                  aria-label="Price of one class"
                />
                <select
                  value={f.currency}
                  onChange={(e) => setF({ ...f, currency: e.target.value })}
                  aria-label="Currency"
                >
                  <option value="AMD">AMD</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>
          )}
          {f.role === "STUDENT" && (
            <div className="ac-field">
              <span>
                Classes already attended{" "}
                <small>
                  Optional · for a student who has already started the current package; counting continues from this
                  number
                </small>
              </span>
              <input
                inputMode="numeric"
                value={f.startingCount}
                maxLength={2}
                onChange={(e) => setF({ ...f, startingCount: e.target.value.replace(/[^\d]/g, "") })}
                placeholder="e.g. 4 (leave empty to start from 0)"
                aria-label="Classes already attended"
              />
            </div>
          )}
          {f.role === "STUDENT" && (
            <div className="ac-field">
              <span>
                Teacher(s) <small>You can change this later</small>
              </span>
              <TeacherPicker teachers={teachers} value={tids} onChange={setTids} />
            </div>
          )}
          <p className="ac-muted">
            We email them an activation code. They choose their own password and confirm their phone and contact details
            at first login.
          </p>
          <div className="ac-actions">
            <button className="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="primary" onClick={submit} disabled={busy || !f.name.trim() || !f.email.trim()}>
              {busy ? "Sending…" : "Create and send invitation"}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function TeacherPicker({
  teachers,
  value,
  onChange,
}: {
  teachers: { id: number; name: string; role?: string }[];
  value: number[];
  onChange: (v: number[]) => void;
}) {
  if (!teachers.length) return <p className="ac-muted">No teachers yet. Create a teacher first.</p>;
  return (
    <div className="ac-picker">
      {teachers.map((t) => (
        <label className="ac-pick" key={t.id}>
          <input
            type="checkbox"
            checked={value.includes(t.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, t.id] : value.filter((x) => x !== t.id))}
          />
          {t.name}
          {t.role === "ADMIN" && <small>Admin</small>}
        </label>
      ))}
    </div>
  );
}

/* ---------- detail drawer ---------- */
function Drawer({
  id,
  token,
  isAdmin,
  teacherChoices,
  onClose,
  onChanged,
  go,
  flash,
  can,
}: {
  id: number;
  token: string;
  isAdmin: boolean;
  teacherChoices: Person[];
  onClose: () => void;
  onChanged: () => void;
  go: (v: string, arg?: { id?: number }) => void;
  flash: (m: string) => void;
  can: (v: string) => boolean;
}) {
  const [p, setP] = useState<Person | null>(null),
    [err, setErr] = useState("");
  const [edit, setEdit] = useState<{ name: string; email: string; phone: string } | null>(null),
    [busy, setBusy] = useState(false);
  const [cardOpen, setCardOpen] = useState(false),
    [contactOpen, setContactOpen] = useState(false),
    [confirm, setConfirm] = useState<"off" | "reset" | "teachers" | null>(null),
    [doomed, setDoomed] = useState<NonNullable<Person["scores"]>[number] | null>(null),
    [creds, setCreds] = useState<{ email: string; code?: string; kind: "invite" | "reset" } | null>(null);
  const [tsel, setTsel] = useState<number[]>([]);
  const [sc, setSc] = useState({
      takenOn: today(),
      kind: "PRACTICE",
      math: "",
      rw: "",
      total: "",
      note: "",
    }),
    [scOpen, setScOpen] = useState(false),
    [scErr, setScErr] = useState("");

  const load = useCallback(async () => {
    try {
      setP(await api<Person>(token, `/acc/users/${id}`));
    } catch (e: any) {
      setErr(plain(e));
    }
  }, [token, id]);
  useEffect(() => {
    load();
  }, [load]);
  // the page behind the panel stays where it was while the panel scrolls
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, []);

  async function run<T>(fn: () => Promise<T>, ok?: string) {
    setBusy(true);
    setErr("");
    try {
      const r = await fn();
      await load();
      onChanged();
      if (ok) flash(ok);
      return r;
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  const student = p?.role === "STUDENT";
  const latest = p?.scores?.[0];
  const facts: { label: string; value: string; note?: string }[] = !p
    ? []
    : student
      ? [
          {
            label: "Latest score",
            value: latest ? String(latest.total) : "—",
            note: latest ? fmtDate(latest.takenOn) : "No score yet",
          },
          { label: "Scores recorded", value: String(p.scores?.length ?? 0) },
          { label: "Last practice", value: ago(p.lastPracticeAt || 0) },
          { label: "Last sign-in", value: p.activated ? ago(p.lastLoginAt) : "Not activated yet" },
        ]
      : [
          { label: "Active students", value: String(p.studentCount ?? 0) },
          { label: "Last sign-in", value: p.activated ? ago(p.lastLoginAt) : "Not activated yet" },
        ];

  const contact = p && (
    <section className="ac-sec">
      <h3>
        Contact
        {isAdmin && (
          <button
            type="button"
            className="pp-link"
            aria-label="Edit contact details"
            onClick={() => setEdit({ name: p.name, email: p.email, phone: p.phone })}
          >
            <Icon name="edit" size={16} />
            Edit
          </button>
        )}
      </h3>
      <dl className="ac-kv">
        <dt>Email</dt>
        <dd>{p.email}</dd>
        <dt>Phone</dt>
        <dd>{p.phone || <span className="ac-muted">Not provided</span>}</dd>
        <dt>Prefers</dt>
        <dd>{PREFS[p.contactPref] ?? "Email"}</dd>
        <dt>Member since</dt>
        <dd>{fmtDate(p.createdAt)}</dd>
      </dl>
    </section>
  );

  return (
    <Layer onEscape={onClose}>
      <div
        className="ac-drawer-back"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <aside className="ac-drawer pp-drawer" role="dialog" aria-modal="true" aria-label="Person details">
          {!p ? (
            <>
              <header className="ac-dhead">
                <div className="grow">
                  <h2>{err ? "Could not open this profile" : "Loading…"}</h2>
                </div>
                <button type="button" className="pp-close" onClick={onClose} aria-label="Close">
                  <Icon name="close" />
                </button>
              </header>
              <div className="ac-dbody">
                {err ? (
                  <div className="pp-error">
                    <Err msg={err} />
                    <button
                      type="button"
                      className="secondary pp-btn"
                      onClick={() => {
                        setErr("");
                        load();
                      }}
                    >
                      <Icon name="refresh" size={18} />
                      Try again
                    </button>
                  </div>
                ) : (
                  <Skeleton />
                )}
              </div>
            </>
          ) : (
            <>
              <header className="ac-dhead">
                <Avatar name={p.name} size={48} />
                <div className="grow">
                  <h2>{p.name}</h2>
                  <div className="meta">
                    <RolePill role={p.role} />
                    <StatusPill status={p.status} activated={p.activated} />
                  </div>
                </div>
                <button type="button" className="pp-close" onClick={onClose} aria-label="Close">
                  <Icon name="close" />
                </button>
              </header>
              <div className="ac-dbody">
                <Err msg={err} />
                {p.status === "INACTIVE" && (
                  <div className="ac-banner pp-banner">
                    <span>
                      Inactive since {fmtDate(p.deactivatedAt)}. They cannot sign in. Contact details
                      {student ? ", scores" : ""} and messages are kept.
                    </span>
                  </div>
                )}

                <dl className="pp-facts">
                  {facts.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>
                        {f.value}
                        {f.note && <small>{f.note}</small>}
                      </dd>
                    </div>
                  ))}
                </dl>

                {p.status === "ACTIVE" && student && can("inbox") && (
                  <button
                    type="button"
                    className="secondary pp-btn pp-message"
                    onClick={() => {
                      onClose();
                      go("inbox", { id: p.id });
                    }}
                  >
                    <Icon name="inbox" size={18} />
                    Message {p.name.split(" ")[0]}
                  </button>
                )}

                {student && (
                  <section className="ac-sec">
                    <h3>
                      Scores
                      <button
                        type="button"
                        className="pp-link"
                        aria-expanded={scOpen}
                        onClick={() => setScOpen(!scOpen)}
                      >
                        {!scOpen && <Icon name="plus" size={16} />}
                        {scOpen ? "Cancel" : "Add score"}
                      </button>
                    </h3>
                    {scOpen && (
                      <div className="pp-scoreform">
                        <Err msg={scErr} />
                        <div className="ac-row2">
                          <Field label="Date taken">
                            <input
                              type="date"
                              value={sc.takenOn}
                              max={today()}
                              onChange={(e) => setSc({ ...sc, takenOn: e.target.value })}
                            />
                          </Field>
                          <Field label="Type">
                            <select value={sc.kind} onChange={(e) => setSc({ ...sc, kind: e.target.value })}>
                              {Object.entries(KINDS).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </Field>
                        </div>
                        <div className="ac-row2">
                          <Field label="Math" hint="200–800">
                            <input
                              inputMode="numeric"
                              value={sc.math}
                              onChange={(e) => setSc({ ...sc, math: e.target.value })}
                            />
                          </Field>
                          <Field label="Reading & Writing" hint="200–800">
                            <input
                              inputMode="numeric"
                              value={sc.rw}
                              onChange={(e) => setSc({ ...sc, rw: e.target.value })}
                            />
                          </Field>
                        </div>
                        <Field label="Total" hint="Leave empty to add the sections">
                          <input
                            inputMode="numeric"
                            value={sc.total}
                            onChange={(e) => setSc({ ...sc, total: e.target.value })}
                          />
                        </Field>
                        <Field label="Note" hint="Optional">
                          <input
                            value={sc.note}
                            onChange={(e) => setSc({ ...sc, note: e.target.value })}
                            placeholder="e.g. Bluebook practice test 5"
                          />
                        </Field>
                        <div className="ac-actions">
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={async () => {
                              setScErr("");
                              try {
                                await api(token, `/acc/students/${p.id}/scores`, "POST", sc);
                                setSc({ ...sc, math: "", rw: "", total: "", note: "" });
                                setScOpen(false);
                                await load();
                                onChanged();
                                flash("Score added");
                              } catch (e: any) {
                                setScErr(e.message);
                              }
                            }}
                          >
                            Save score
                          </button>
                        </div>
                      </div>
                    )}
                    {p.scores && p.scores.length > 1 && <ScoreTrend scores={p.scores} />}
                    <ScoreTable
                      scores={p.scores ?? []}
                      onDelete={(s) => {
                        setErr("");
                        setDoomed(s);
                      }}
                    />
                  </section>
                )}

                <div className="pp-pair">
                  {contact}
                  {student && (
                    <section className="ac-sec">
                      <h3>
                        Parent / guardian
                        <button
                          type="button"
                          className="pp-link"
                          aria-label={`${p.guardianPhone || p.guardianName ? "Edit" : "Add"} parent or guardian`}
                          onClick={() => setContactOpen(true)}
                        >
                          <Icon name={p.guardianPhone || p.guardianName ? "edit" : "plus"} size={16} />
                          {p.guardianPhone || p.guardianName ? "Edit" : "Add"}
                        </button>
                      </h3>
                      {p.guardianName || p.guardianPhone || p.guardianEmail ? (
                        <dl className="ac-kv">
                          <dt>Name</dt>
                          <dd>{p.guardianName || <span className="ac-muted">Not set</span>}</dd>
                          <dt>Phone</dt>
                          <dd>{p.guardianPhone || <span className="ac-muted">Not set</span>}</dd>
                          <dt>Email</dt>
                          <dd>{p.guardianEmail || <span className="ac-muted">Not set</span>}</dd>
                        </dl>
                      ) : (
                        <p className="ac-muted">No parent contact yet. It is used for payment reminders on WhatsApp.</p>
                      )}
                    </section>
                  )}
                  {!student && isAdmin && can("finance") && (
                    <section className="ac-sec">
                      <h3>
                        Payment card
                        <button
                          type="button"
                          className="pp-link"
                          aria-label={`${p.payCard ? "Edit" : "Add"} payment card`}
                          onClick={() => setCardOpen(true)}
                        >
                          <Icon name={p.payCard ? "edit" : "plus"} size={16} />
                          {p.payCard ? "Edit" : "Add"}
                        </button>
                      </h3>
                      {p.payCard ? (
                        <p style={{ margin: 0 }}>
                          <b>•••• •••• •••• {p.payCard.slice(-4)}</b>
                          <br />
                          <span className="ac-muted">
                            {p.payCardHolder || "No name on card"} · used in payment requests
                          </span>
                        </p>
                      ) : (
                        <p className="ac-muted">No card yet. It is added to the payment requests this person sends.</p>
                      )}
                    </section>
                  )}
                </div>

                {student && (
                  <section className="ac-sec">
                    <h3>
                      Teachers
                      {isAdmin && (
                        <button
                          type="button"
                          className="pp-link"
                          aria-label="Change teachers"
                          onClick={() => {
                            setTsel((p.teachers ?? []).map((t) => t.id));
                            setConfirm("teachers");
                          }}
                        >
                          <Icon name="edit" size={16} />
                          Change
                        </button>
                      )}
                    </h3>
                    {p.teachers?.length ? (
                      <div className="ac-chips">
                        {p.teachers.map((t) => (
                          <span className="ac-chip ro" key={t.id}>
                            {t.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="ac-muted">
                        Not connected to a teacher yet.{isAdmin ? " Use “Change” to attach one." : ""}
                      </p>
                    )}
                  </section>
                )}
                {!student && (
                  <section className="ac-sec">
                    <h3>Students ({p.students?.length ?? 0})</h3>
                    {p.students?.length ? (
                      <div className="ac-chips">
                        {p.students.map((t) => (
                          <span className={`ac-chip ro ${t.status === "INACTIVE" ? "pp-off" : ""}`} key={t.id}>
                            {t.name}
                            {t.status === "INACTIVE" && " (inactive)"}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="ac-muted">No students attached. Attach students from a student’s profile.</p>
                    )}
                  </section>
                )}

                {isAdmin && (
                  <section className="ac-sec">
                    <h3>Account</h3>
                    <div className="pp-account">
                      {p.activated ? (
                        <button type="button" className="secondary pp-btn" onClick={() => setConfirm("reset")}>
                          Send password reset
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="secondary pp-btn"
                          disabled={busy}
                          onClick={async () => {
                            const r: any = await run(() => api(token, `/acc/users/${p.id}/invite`, "POST"));
                            if (r) setCreds({ email: p.email, code: r.devCode, kind: "invite" });
                          }}
                        >
                          Resend invitation
                        </button>
                      )}
                      {p.status === "ACTIVE" ? (
                        <button type="button" className="secondary pp-btn pp-danger" onClick={() => setConfirm("off")}>
                          Deactivate…
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary pp-btn"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => api(token, `/acc/users/${p.id}/status`, "POST", { active: true }),
                              "Account reactivated",
                            )
                          }
                        >
                          Reactivate
                        </button>
                      )}
                    </div>
                  </section>
                )}
              </div>

              {cardOpen && (
                <Layer>
                  <CardModal
                    token={token}
                    userId={p.id}
                    self={false}
                    name={p.name}
                    initial={{ number: p.payCard ?? "", holder: p.payCardHolder ?? "" }}
                    onClose={() => setCardOpen(false)}
                    onSaved={async () => {
                      setCardOpen(false);
                      await load();
                      onChanged();
                      flash("Payment card saved");
                    }}
                  />
                </Layer>
              )}
              {contactOpen && (
                <Layer>
                  <ContactModal
                    token={token}
                    studentId={p.id}
                    name={p.name}
                    initial={{
                      guardianName: p.guardianName,
                      guardianPhone: p.guardianPhone,
                      guardianEmail: p.guardianEmail,
                      phone: p.phone,
                    }}
                    onClose={() => setContactOpen(false)}
                    onSaved={async () => {
                      setContactOpen(false);
                      await load();
                      onChanged();
                      flash("Contact details saved");
                    }}
                  />
                </Layer>
              )}
              {edit && (
                <Layer>
                  <Modal title="Edit details" onClose={() => setEdit(null)} busy={busy}>
                    <Field label="Full name">
                      <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                    </Field>
                    <Field label="Email">
                      <input value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
                    </Field>
                    <Field label="Phone / WhatsApp">
                      <input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
                    </Field>
                    <Err msg={err} />
                    <div className="ac-actions">
                      <button className="secondary" onClick={() => setEdit(null)}>
                        Cancel
                      </button>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={async () => {
                          const ok = await run(() => api(token, `/acc/users/${p.id}`, "PUT", edit), "Details saved");
                          if (ok) setEdit(null);
                        }}
                      >
                        Save
                      </button>
                    </div>
                  </Modal>
                </Layer>
              )}
              {doomed && (
                <Layer>
                  <Modal title="Delete this score?" onClose={() => setDoomed(null)} busy={busy}>
                    <dl className="pp-doomed">
                      <dt>Student</dt>
                      <dd>{p.name}</dd>
                      <dt>Test</dt>
                      <dd>
                        {KINDS[doomed.kind] ?? doomed.kind}, {fmtDate(doomed.takenOn)}
                      </dd>
                      <dt>Score</dt>
                      <dd>
                        {doomed.total}
                        {doomed.math != null && ` · Math ${doomed.math}`}
                        {doomed.rw != null && ` · R&W ${doomed.rw}`}
                      </dd>
                    </dl>
                    <p className="ac-muted">The score is removed permanently. This cannot be undone.</p>
                    <Err msg={err} />
                    <div className="ac-actions">
                      <button type="button" className="secondary" autoFocus onClick={() => setDoomed(null)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="primary"
                        style={{ background: "var(--danger)", color: "#fff" }}
                        disabled={busy}
                        onClick={async () => {
                          const ok = await run(() => api(token, `/acc/scores/${doomed.id}`, "DELETE"), "Score deleted");
                          if (ok) setDoomed(null);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </Modal>
                </Layer>
              )}
              {confirm === "off" && (
                <Layer>
                  <Modal title={`Deactivate ${p.name}?`} onClose={() => setConfirm(null)} busy={busy}>
                    <p className="ac-muted" style={{ fontSize: 15, lineHeight: 1.55 }}>
                      They will be signed out and cannot log in.{" "}
                      {student
                        ? "Their contact details, all scores, practice history and messages are kept, and you can reactivate them at any time."
                        : "Their students stay attached; reassign them if needed."}
                    </p>
                    <Err msg={err} />
                    <div className="ac-actions">
                      <button className="secondary" onClick={() => setConfirm(null)}>
                        Keep active
                      </button>
                      <button
                        className="primary"
                        style={{ background: "var(--danger)" }}
                        disabled={busy}
                        onClick={async () => {
                          const ok = await run(
                            () => api(token, `/acc/users/${p.id}/status`, "POST", { active: false }),
                            "Account deactivated",
                          );
                          if (ok) setConfirm(null);
                        }}
                      >
                        Deactivate
                      </button>
                    </div>
                  </Modal>
                </Layer>
              )}
              {confirm === "reset" && (
                <Layer>
                  <Modal title="Send a password reset?" onClose={() => setConfirm(null)} busy={busy}>
                    <p className="ac-muted" style={{ fontSize: 15, lineHeight: 1.55 }}>
                      This signs {p.name.split(" ")[0]} out and emails them a 6-digit code to choose a new password.
                    </p>
                    <div className="ac-actions">
                      <button className="secondary" onClick={() => setConfirm(null)}>
                        Cancel
                      </button>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={async () => {
                          const r: any = await run(() => api(token, `/acc/users/${p.id}/reset-password`, "POST"));
                          if (r) {
                            setConfirm(null);
                            setCreds({ email: p.email, code: r.devCode, kind: "reset" });
                          }
                        }}
                      >
                        Send reset email
                      </button>
                    </div>
                  </Modal>
                </Layer>
              )}
              {confirm === "teachers" && (
                <Layer>
                  <Modal title={`Teachers for ${p.name}`} onClose={() => setConfirm(null)} busy={busy}>
                    <p className="ac-muted">
                      Choose everyone who teaches this student. They will each get a private conversation with them.
                    </p>
                    <TeacherPicker
                      teachers={teacherChoices.filter((t) => t.status === "ACTIVE")}
                      value={tsel}
                      onChange={setTsel}
                    />
                    <Err msg={err} />
                    <div className="ac-actions" style={{ marginTop: 14 }}>
                      <button className="secondary" onClick={() => setConfirm(null)}>
                        Cancel
                      </button>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={async () => {
                          const ok = await run(
                            () => api(token, `/acc/users/${p.id}/teachers`, "PUT", { teacherIds: tsel }),
                            "Teachers updated",
                          );
                          if (ok) setConfirm(null);
                        }}
                      >
                        Save
                      </button>
                    </div>
                  </Modal>
                </Layer>
              )}
              {creds && (
                <Layer>
                  <Modal
                    title={creds.kind === "invite" ? "Invitation sent" : "Reset email sent"}
                    onClose={() => setCreds(null)}
                  >
                    <InviteSent
                      title={creds.kind === "invite" ? "Invitation sent" : "Reset email sent"}
                      kind={creds.kind}
                      email={creds.email}
                      devCode={creds.code}
                      onDone={() => setCreds(null)}
                    />
                  </Modal>
                </Layer>
              )}
            </>
          )}
        </aside>
      </div>
    </Layer>
  );
}
