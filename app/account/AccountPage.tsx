"use client";
import NotificationSettings from "./NotificationSettings";
import { useCallback, useEffect, useState } from "react";
import { CardModal, fmtCard } from "../attendance/Payments";
import {
  api,
  Avatar,
  Err,
  Field,
  fmtDate,
  ago,
  PREFS,
  RolePill,
  ScoreTable,
  ScoreTrend,
  StatusPill,
  useToast,
  type Person,
} from "./lib";

export default function AccountPage({
  token,
  go,
  testsOnly,
  onChanged,
}: {
  token: string;
  go: (v: string, arg?: { id?: number }) => void;
  testsOnly?: boolean;
  onChanged: () => void;
}) {
  const [me, setMe] = useState<Person | null>(null),
    [err, setErr] = useState("");
  const [form, setForm] = useState({
      name: "",
      phone: "",
      language: "EN",
      contactPref: "EMAIL",
      guardianName: "",
      guardianPhone: "",
      guardianEmail: "",
    }),
    [saving, setSaving] = useState(false),
    [pErr, setPErr] = useState("");
  const [cardOpen, setCardOpen] = useState(false),
    [pw, setPw] = useState({ current: "", next: "", again: "" }),
    [pwBusy, setPwBusy] = useState(false),
    [pwErr, setPwErr] = useState("");
  const { flash, toast } = useToast();

  const load = useCallback(async () => {
    try {
      const p = await api<Person>(token, "/acc/me");
      setMe(p);
      setForm({
        name: p.name,
        phone: p.phone,
        language: p.language,
        contactPref: p.contactPref,
        guardianName: p.guardianName,
        guardianPhone: p.guardianPhone,
        guardianEmail: p.guardianEmail,
      });
    } catch (e: any) {
      setErr(e.message);
    }
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);

  if (err)
    return (
      <div className="page ac-page">
        <div className="ac-err">{err}</div>
      </div>
    );
  if (!me)
    return (
      <div className="page ac-page">
        <div className="empty">Loading your account…</div>
      </div>
    );
  const dirty =
    form.name !== me.name ||
    form.phone !== me.phone ||
    form.language !== me.language ||
    form.contactPref !== me.contactPref ||
    form.guardianName !== me.guardianName ||
    form.guardianPhone !== me.guardianPhone ||
    form.guardianEmail !== me.guardianEmail;
  const student = me.role === "STUDENT";

  async function saveProfile() {
    setSaving(true);
    setPErr("");
    try {
      await api(token, "/acc/me", "PUT", form);
      await load();
      onChanged();
      flash("Profile saved");
    } catch (e: any) {
      setPErr(e.message);
    }
    setSaving(false);
  }
  async function changePassword() {
    setPwErr("");
    if (pw.next !== pw.again) {
      setPwErr("The two new passwords do not match");
      return;
    }
    setPwBusy(true);
    try {
      await api(token, "/acc/me/password", "PUT", { current: pw.current, next: pw.next });
      setPw({ current: "", next: "", again: "" });
      await load();
      onChanged();
      flash("Password changed");
    } catch (e: any) {
      setPwErr(e.message);
    }
    setPwBusy(false);
  }

  return (
    <div className="page ac-page">
      <div className="ac-hero">
        <Avatar name={me.name} size={72} />
        <div>
          <h1>{me.name}</h1>
          <div className="meta">
            <RolePill role={me.role} />
            <StatusPill status={me.status} />
            <span>{me.email}</span>
          </div>
        </div>
      </div>

      <div className="ac-grid2">
        <section className="ac-card">
          <h2>Profile</h2>
          <p className="sub">How your teachers and the academy reach you.</p>
          <Err msg={pErr} />
          <Field label="Full name" hint={student ? "Ask an admin to change it" : undefined}>
            <input
              value={form.name}
              disabled={student}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoComplete="name"
            />
          </Field>
          <Field label="Email" hint="Ask an admin to change it">
            <input value={me.email} disabled />
          </Field>
          <Field label="Phone / WhatsApp" hint="Used for lesson reminders">
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+1 555 010 1234"
              inputMode="tel"
              autoComplete="tel"
            />
          </Field>
          <div className="ac-field">
            <span>Preferred way to reach you</span>
            <div className="ac-seg block">
              {Object.entries(PREFS).map(([k, v]) => (
                <button
                  type="button"
                  key={k}
                  className={form.contactPref === k ? "on" : ""}
                  onClick={() => setForm({ ...form, contactPref: k })}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          <Field label="Language">
            <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
              <option value="EN">English</option>
              <option value="HY">Հայերեն</option>
              <option value="RU">Русский</option>
            </select>
          </Field>
          {student && (
            <>
              <h3 style={{ margin: "6px 0 10px", fontSize: 15 }}>
                Parent or guardian <small className="ac-muted">(optional)</small>
              </h3>
              <Field label="Name">
                <input value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
              </Field>
              <div className="ac-row2">
                <Field label="Phone">
                  <input
                    value={form.guardianPhone}
                    onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                    inputMode="tel"
                  />
                </Field>
                <Field label="Email">
                  <input
                    type="email"
                    value={form.guardianEmail}
                    onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })}
                  />
                </Field>
              </div>
            </>
          )}
          <div className="ac-actions">
            <button className="primary" disabled={!dirty || saving} onClick={saveProfile}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </section>

        {!testsOnly && <NotificationSettings token={token} />}
        <section className="ac-card">
          <h2>Password</h2>
          <p className="sub">Use at least 8 characters, with letters and a number.</p>
          <Err msg={pwErr} />
          <Field label="Current password">
            <input
              type="password"
              value={pw.current}
              onChange={(e) => setPw({ ...pw, current: e.target.value })}
              autoComplete="current-password"
            />
          </Field>
          <Field label="New password">
            <input
              type="password"
              value={pw.next}
              onChange={(e) => setPw({ ...pw, next: e.target.value })}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Repeat new password">
            <input
              type="password"
              value={pw.again}
              onChange={(e) => setPw({ ...pw, again: e.target.value })}
              autoComplete="new-password"
            />
          </Field>
          <div className="ac-actions">
            <button className="primary" disabled={pwBusy || !pw.current || !pw.next} onClick={changePassword}>
              {pwBusy ? "Saving…" : "Change password"}
            </button>
          </div>
          <p className="ac-muted" style={{ marginTop: 14 }}>
            Last sign-in: {ago(me.lastLoginAt)} · Member since {fmtDate(me.createdAt)}
          </p>
        </section>
      </div>

      {student && (
        <>
          <section className="ac-card">
            <h2>My teachers</h2>
            <p className="sub">Message them directly from here.</p>
            {me.teachers?.length ? (
              me.teachers.map((t) => (
                <div className="ac-teacher" key={t.id}>
                  <Avatar name={t.name} />
                  <div className="grow">
                    <b>{t.name}</b>
                    <small>
                      {t.email}
                      {t.phone ? ` · ${t.phone}` : ""}
                    </small>
                  </div>
                  {!testsOnly && (
                    <button className="secondary" onClick={() => go("inbox", { id: t.id })}>
                      Message
                    </button>
                  )}
                </div>
              ))
            ) : (
              <p className="ac-muted">
                No teacher is connected to your account yet. Your administrator will do this for you.
              </p>
            )}
          </section>
          <section className="ac-card">
            <h2>My scores</h2>
            <p className="sub">Every score your teachers recorded, newest first.</p>
            {me.scores && me.scores.length > 0 && <ScoreTrend scores={me.scores} />}
            <ScoreTable scores={me.scores ?? []} />
          </section>
        </>
      )}
      {!student && !testsOnly && (
        <section className="ac-card">
          <h2>Payment card</h2>
          <p className="sub">
            The card parents transfer lesson payments to. It is added to payment requests you send on WhatsApp.
          </p>
          {me.payCard ? (
            <div className="ac-teacher">
              <div className="grow">
                <b>•••• •••• •••• {me.payCard.slice(-4)}</b>
                <small>{me.payCardHolder || "No name on card"}</small>
              </div>
              <button className="secondary" onClick={() => setCardOpen(true)}>
                Edit
              </button>
            </div>
          ) : (
            <div className="ac-actions" style={{ justifyContent: "flex-start" }}>
              <button className="primary" onClick={() => setCardOpen(true)}>
                ＋ Add payment card
              </button>
            </div>
          )}
          {cardOpen && (
            <CardModal
              token={token}
              userId={me.id}
              self
              name={me.name}
              initial={{ number: me.payCard ?? "", holder: me.payCardHolder ?? "" }}
              onClose={() => setCardOpen(false)}
              onSaved={async () => {
                setCardOpen(false);
                await load();
                flash("Payment card saved");
              }}
            />
          )}
        </section>
      )}
      {!student && (
        <section className="ac-card">
          <h2>{me.role === "ADMIN" ? "Administration" : "My students"}</h2>
          <p className="sub">
            {me.role === "ADMIN"
              ? "Create accounts, connect students with teachers and manage who has access."
              : `You teach ${me.studentCount ?? 0} active student${me.studentCount === 1 ? "" : "s"}.`}
          </p>
          <div className="ac-actions" style={{ justifyContent: "flex-start" }}>
            <button className="primary" onClick={() => go("people")}>
              {me.role === "ADMIN" ? "Open People" : "Open My students"}
            </button>
            <button className="secondary" onClick={() => go("inbox")}>
              Open Messages
            </button>
          </div>
        </section>
      )}
      {toast}
    </div>
  );
}
