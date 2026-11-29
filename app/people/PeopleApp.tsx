"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CardModal, ContactModal } from "../attendance/Payments";
import GroupsPanel from "./Groups";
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
  Teacher,
  useToast,
} from "../account/lib";

type User = { id: number; name: string; roles: string[] };
type Tab = "STUDENT" | "TEACHER" | "ADMIN" | "GROUPS";

export default function People({
  token,
  user,
  go,
  openReq,
}: {
  token: string;
  user: User;
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  openReq?: { id?: number; tab?: string } | null;
}) {
  const isAdmin = user.roles.includes("ADMIN");
  const [all, setAll] = useState<Person[]>([]),
    [loaded, setLoaded] = useState(false),
    [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("STUDENT"),
    [status, setStatus] = useState<"ACTIVE" | "INACTIVE" | "ALL">("ACTIVE"),
    [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null),
    [creating, setCreating] = useState(false),
    [outbox, setOutbox] = useState(false);
  const { flash, toast } = useToast();

  const load = useCallback(async () => {
    try {
      setAll(await api<Person[]>(token, "/acc/users"));
      setErr("");
    } catch (e: any) {
      setErr(e.message);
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

  return (
    <div className="page ac-page">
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
          <div style={{ display: "flex", gap: 10 }}>
            <button className="secondary" onClick={() => setOutbox(true)}>
              Test-mode emails
            </button>
            <button className="primary" onClick={() => setCreating(true)}>
              ＋ Add person
            </button>
          </div>
        )}
      </div>
      {err && <Err msg={err} />}
      <div className="ac-stats">
        <div className="ac-stat">
          <small>ACTIVE STUDENTS</small>
          <strong>{counts.students}</strong>
        </div>
        {isAdmin ? (
          <div className="ac-stat">
            <small>TEACHERS</small>
            <strong>{counts.teachers}</strong>
          </div>
        ) : (
          <div className="ac-stat">
            <small>WITH A SCORE</small>
            <strong>{all.filter((p) => p.status === "ACTIVE" && p.scoreCount).length}</strong>
          </div>
        )}
        <div className="ac-stat">
          <small>INACTIVE</small>
          <strong>{counts.inactive}</strong>
        </div>
        {isAdmin ? (
          <div className="ac-stat">
            <small>NO TEACHER YET</small>
            <strong style={{ color: counts.unassigned ? "var(--accent-ink)" : undefined }}>{counts.unassigned}</strong>
          </div>
        ) : (
          <div className="ac-stat">
            <small>NO PRACTICE 7 DAYS</small>
            <strong>
              {all.filter((p) => p.status === "ACTIVE" && Date.now() - (p.lastPracticeAt || 0) > 7 * 864e5).length}
            </strong>
          </div>
        )}
      </div>

      <div className="ac-tools">
        <div className="ac-seg" role="tablist">
          {((isAdmin ? ["STUDENT", "TEACHER", "ADMIN", "GROUPS"] : ["STUDENT", "GROUPS"]) as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : ""}
              onClick={() => setTab(t)}
            >
              {t === "STUDENT" ? "Students" : t === "TEACHER" ? "Teachers" : t === "ADMIN" ? "Admins" : "Groups"}
            </button>
          ))}
        </div>
        {tab !== "GROUPS" && (
          <input
            className="search"
            type="search"
            placeholder="Search by name, email or phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search people"
          />
        )}
        {tab !== "GROUPS" && (
          <div className="ac-seg">
            {(["ACTIVE", "INACTIVE", "ALL"] as const).map((s) => (
              <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
                {s === "ACTIVE" ? "Active" : s === "INACTIVE" ? "Inactive" : "All"}
              </button>
            ))}
          </div>
        )}
      </div>
      {tab === "GROUPS" && (
        <GroupsPanel
          token={token}
          isAdmin={isAdmin}
          students={all.filter((p) => p.role === "STUDENT" && p.status === "ACTIVE")}
          flash={flash}
          onAssign={(gid) => go("assignments", { id: gid, tab: "group" })}
        />
      )}

      {tab !== "GROUPS" && (
        <div className="ac-list">
          {rows.length > 0 && (
            <div className="ac-prow head" aria-hidden>
              <span>NAME</span>
              <span>{showStudents ? "TEACHER" : "STUDENTS"}</span>
              <span>{showStudents ? "LATEST SCORE" : "LAST SIGN-IN"}</span>
              <span>{showStudents ? "LAST PRACTICE" : ""}</span>
              <span>STATUS</span>
            </div>
          )}
          {rows.map((p) => (
            <button
              className={`ac-prow ${p.status === "INACTIVE" ? "inactive" : ""}`}
              key={p.id}
              onClick={() => setOpen(p.id)}
            >
              <span className="who">
                <Avatar name={p.name} />
                <span>
                  <b>{p.name}</b>
                  <small>{p.email}</small>
                </span>
              </span>
              <span className="sub c-teach">
                {p.role === "STUDENT" ? (
                  p.teachers?.length ? (
                    p.teachers.map((t) => t.name).join(", ")
                  ) : (
                    <i style={{ color: "var(--accent-ink)" }}>Not assigned</i>
                  )
                ) : (
                  `${p.studentCount ?? 0} active student${p.studentCount === 1 ? "" : "s"}`
                )}
              </span>
              <span className="score c-score">
                {p.role === "STUDENT" ? (
                  p.latestScore ? (
                    <>
                      {p.latestScore.total}
                      <small>{fmtDate(p.latestScore.takenOn)}</small>
                    </>
                  ) : (
                    <small>No score yet</small>
                  )
                ) : (
                  <span className="sub" style={{ fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 400 }}>
                    {ago(p.lastLoginAt)}
                  </span>
                )}
              </span>
              <span className="sub c-act">{p.role === "STUDENT" ? ago(p.lastPracticeAt || 0) : ""}</span>
              <span>
                <StatusPill status={p.status} activated={p.activated} />
              </span>
            </button>
          ))}
          {loaded && !rows.length && (
            <div className="ac-empty">
              <b>
                {q ? "No one matches your search" : status === "INACTIVE" ? "No inactive people" : "No one here yet"}
              </b>
              {isAdmin && !q && status === "ACTIVE"
                ? "Use “Add person” to create the first account."
                : "Try changing the filters."}
            </div>
          )}
          {!loaded && <div className="ac-empty">Loading…</div>}
        </div>
      )}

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
        />
      )}
      {creating && (
        <CreateDialog
          token={token}
          teachers={teachers.filter((t) => t.status === "ACTIVE")}
          onClose={() => setCreating(false)}
          onCreated={() => {
            load();
          }}
        />
      )}
      {outbox && <Outbox token={token} onClose={() => setOutbox(false)} />}
      {toast}
    </div>
  );
}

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
}: {
  id: number;
  token: string;
  isAdmin: boolean;
  teacherChoices: Person[];
  onClose: () => void;
  onChanged: () => void;
  go: (v: string, arg?: { id?: number }) => void;
  flash: (m: string) => void;
}) {
  const [p, setP] = useState<Person | null>(null),
    [err, setErr] = useState("");
  const [edit, setEdit] = useState<{ name: string; email: string; phone: string } | null>(null),
    [busy, setBusy] = useState(false);
  const [cardOpen, setCardOpen] = useState(false),
    [contactOpen, setContactOpen] = useState(false),
    [confirm, setConfirm] = useState<"off" | "reset" | "teachers" | null>(null),
    [creds, setCreds] = useState<{ email: string; code?: string; kind: "invite" | "reset" } | null>(null);
  const [tsel, setTsel] = useState<number[]>([]);
  const [sc, setSc] = useState({
      takenOn: new Date().toISOString().slice(0, 10),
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
      setErr(e.message);
    }
  }, [token, id]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirm && !edit && !creds) onClose();
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose, confirm, edit, creds]);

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
  return (
    <div
      className="ac-drawer-back"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="ac-drawer" role="dialog" aria-label="Person details">
        {!p ? (
          <div className="ac-dbody">
            <div className="ac-empty">{err || "Loading…"}</div>
          </div>
        ) : (
          <>
            <header className="ac-dhead">
              <Avatar name={p.name} size={52} />
              <div className="grow">
                <h2>{p.name}</h2>
                <div className="meta">
                  <RolePill role={p.role} />
                  <StatusPill status={p.status} activated={p.activated} />
                </div>
              </div>
              <button className="ac-x" onClick={onClose} aria-label="Close">
                ×
              </button>
            </header>
            <div className="ac-dbody">
              <Err msg={err} />
              {p.status === "INACTIVE" && (
                <div className="ac-banner" style={{ marginTop: 14 }}>
                  <span>
                    Inactive since {fmtDate(p.deactivatedAt)}. They cannot sign in. Contact details
                    {student ? ", scores" : ""} and messages are kept.
                  </span>
                </div>
              )}

              <section className="ac-sec">
                <h3>
                  Contact{" "}
                  {isAdmin && (
                    <button
                      className="ac-link"
                      onClick={() => setEdit({ name: p.name, email: p.email, phone: p.phone })}
                    >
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
                  <dt>Last sign-in</dt>
                  <dd>{p.activated ? ago(p.lastLoginAt) : "Not activated yet"}</dd>
                  <dt>Member since</dt>
                  <dd>{fmtDate(p.createdAt)}</dd>
                </dl>
                {p.status === "ACTIVE" && student && (
                  <div className="ac-actions" style={{ justifyContent: "flex-start", marginTop: 14 }}>
                    <button
                      className="secondary"
                      onClick={() => {
                        onClose();
                        go("inbox", { id: p.id });
                      }}
                    >
                      Message {p.name.split(" ")[0]}
                    </button>
                  </div>
                )}
              </section>

              {student && (
                <section className="ac-sec">
                  <h3>
                    Parent / guardian{" "}
                    <button className="ac-link" onClick={() => setContactOpen(true)}>
                      {p.guardianPhone || p.guardianName ? "Edit" : "＋ Add"}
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
              {student && (
                <section className="ac-sec">
                  <h3>
                    Teachers{" "}
                    {isAdmin && (
                      <button
                        className="ac-link"
                        onClick={() => {
                          setTsel((p.teachers ?? []).map((t) => t.id));
                          setConfirm("teachers");
                        }}
                      >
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
              {!student && isAdmin && (
                <section className="ac-sec">
                  <h3>
                    Payment card{" "}
                    <button className="ac-link" onClick={() => setCardOpen(true)}>
                      {p.payCard ? "Edit" : "＋ Add"}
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
              {!student && (
                <section className="ac-sec">
                  <h3>Students ({p.students?.length ?? 0})</h3>
                  {p.students?.length ? (
                    <div className="ac-chips">
                      {p.students.map((t) => (
                        <span
                          className={`ac-chip ro`}
                          key={t.id}
                          style={t.status === "INACTIVE" ? { opacity: 0.55 } : undefined}
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="ac-muted">No students attached. Attach students from a student’s profile.</p>
                  )}
                </section>
              )}

              {student && (
                <section className="ac-sec">
                  <h3>
                    Scores{" "}
                    <button className="ac-link" onClick={() => setScOpen(!scOpen)}>
                      {scOpen ? "Cancel" : "＋ Add score"}
                    </button>
                  </h3>
                  {scOpen && (
                    <div style={{ background: "var(--bg-soft)", borderRadius: 12, padding: 14, marginBottom: 14 }}>
                      <Err msg={scErr} />
                      <div className="ac-row2">
                        <Field label="Date taken">
                          <input
                            type="date"
                            value={sc.takenOn}
                            max={new Date().toISOString().slice(0, 10)}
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
                    onDelete={(s) => run(() => api(token, `/acc/scores/${s.id}`, "DELETE"), "Score deleted")}
                  />
                </section>
              )}

              {isAdmin && (
                <section className="ac-sec">
                  <h3>Account</h3>
                  <div className="ac-actions" style={{ justifyContent: "flex-start" }}>
                    {p.activated ? (
                      <button className="secondary" onClick={() => setConfirm("reset")}>
                        Send password reset
                      </button>
                    ) : (
                      <button
                        className="secondary"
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
                      <button
                        className="secondary"
                        style={{ color: "var(--danger)", borderColor: "#e8c4be" }}
                        onClick={() => setConfirm("off")}
                      >
                        Deactivate…
                      </button>
                    ) : (
                      <button
                        className="primary"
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
            )}
            {contactOpen && (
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
            )}
            {edit && (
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
            )}
            {confirm === "off" && (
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
            )}
            {confirm === "reset" && (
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
            )}
            {confirm === "teachers" && (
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
            )}
            {creds && (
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
            )}
          </>
        )}
      </aside>
    </div>
  );
}
