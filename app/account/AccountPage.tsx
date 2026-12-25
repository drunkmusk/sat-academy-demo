"use client";
import NotificationSettings from "./NotificationSettings";
import { copyFor, fmt, LOCALE, type Lang } from "../shell/student-copy";
import { useCallback, useEffect, useState } from "react";
import { CardModal } from "../attendance/Payments";
import "./account-staff.css";
import Layer from "../people/Layer";
import { Fail, Skeleton } from "../staff/assess";
import { arrowNav } from "../shared/useDialog";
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
  lang,
}: {
  token: string;
  go: (v: string, arg?: { id?: number }) => void;
  testsOnly?: boolean;
  onChanged: () => void;
  /** Set for students only; staff always see English. */
  lang?: Lang;
}) {
  const c = copyFor(lang ?? "EN").ac;
  const loc = lang && LOCALE[lang];
  const prefLabel: Record<string, string> = { EMAIL: c.acPrefEmail, WHATSAPP: c.acPrefWhatsapp, PHONE: c.acPrefPhone };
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
  const [tab, setTab] = useState("profile");
  const { flash, toast } = useToast();

  const load = useCallback(async () => {
    try {
      setErr("");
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

  if (err && !lang)
    return (
      <div className="page as stf-acc">
        <Fail message={err} onRetry={() => void load()} />
      </div>
    );
  if (!me && !lang)
    return (
      <div className="page as stf-acc">
        <Skeleton label="Loading your account" />
      </div>
    );
  if (err)
    return (
      <div className="page ac-page">
        <div className="ac-err">{err}</div>
      </div>
    );
  if (!me)
    return (
      <div className="page ac-page">
        <div className="empty">{c.acLoading}</div>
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
      flash(c.acSaved);
    } catch (e: any) {
      setPErr(e.message);
    }
    setSaving(false);
  }
  async function changePassword() {
    setPwErr("");
    if (pw.next !== pw.again) {
      setPwErr(c.acPwMismatch);
      return;
    }
    setPwBusy(true);
    try {
      await api(token, "/acc/me/password", "PUT", { current: pw.current, next: pw.next });
      setPw({ current: "", next: "", again: "" });
      await load();
      onChanged();
      flash(c.acPwChanged);
    } catch (e: any) {
      setPwErr(e.message);
    }
    setPwBusy(false);
  }

  const hero = (
    <div className="ac-hero">
      <Avatar name={me.name} size={72} />
      <div>
        <h1>{me.name}</h1>
        <div className="meta">
          {lang && me.status === "ACTIVE" ? (
            // The student platform is translated; these two labels follow the chosen language.
            <>
              <span className="ac-role student">{copyFor(lang).student}</span>
              <span className="ac-pill on">{c.acActive}</span>
            </>
          ) : (
            <>
              <RolePill role={me.role} />
              <StatusPill status={me.status} />
            </>
          )}
          <span>{me.email}</span>
        </div>
      </div>
    </div>
  );
  const profile = (
    <section className="ac-card">
      <h2>{c.acProfile}</h2>
      <p className="sub">{c.acProfileSub}</p>
      <Err msg={pErr} />
      <Field label={c.acFullName} hint={student ? c.acAskAdmin : undefined}>
        <input
          value={form.name}
          disabled={student}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          autoComplete="name"
        />
      </Field>
      <Field label={c.acEmail} hint={c.acAskAdmin}>
        <input value={me.email} disabled />
      </Field>
      <Field label={c.acPhone} hint={c.acPhoneHint}>
        <input
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          placeholder="+1 555 010 1234"
          inputMode="tel"
          autoComplete="tel"
        />
      </Field>
      <div className="ac-field">
        <span>{c.acPrefer}</span>
        <div className="ac-seg block">
          {Object.entries(PREFS).map(([k, v]) => (
            <button
              type="button"
              key={k}
              className={form.contactPref === k ? "on" : ""}
              aria-pressed={form.contactPref === k}
              onClick={() => setForm({ ...form, contactPref: k })}
            >
              {prefLabel[k] ?? v}
            </button>
          ))}
        </div>
      </div>
      <Field label={c.acLanguage}>
        <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
          <option value="EN">English</option>
          <option value="HY">Հայերեն</option>
          <option value="RU">Русский</option>
        </select>
      </Field>
      {student && (
        <>
          <h3 style={{ margin: "6px 0 10px", fontSize: 15 }}>
            {c.acGuardian} <small className="ac-muted">{c.acOptional}</small>
          </h3>
          <Field label={c.acName}>
            <input value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
          </Field>
          <div className="ac-row2">
            <Field label={c.acGPhone}>
              <input
                value={form.guardianPhone}
                onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                inputMode="tel"
              />
            </Field>
            <Field label={c.acEmail}>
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
          {saving ? c.acSaving : c.acSave}
        </button>
      </div>
    </section>
  );
  const password = (
    <section className="ac-card">
      <h2>{c.acPassword}</h2>
      <p className="sub">{c.acPasswordSub}</p>
      <Err msg={pwErr} />
      <Field label={c.acPwCurrent}>
        <input
          type="password"
          value={pw.current}
          onChange={(e) => setPw({ ...pw, current: e.target.value })}
          autoComplete="current-password"
        />
      </Field>
      <Field label={c.acPwNew}>
        <input
          type="password"
          value={pw.next}
          onChange={(e) => setPw({ ...pw, next: e.target.value })}
          autoComplete="new-password"
        />
      </Field>
      <Field label={c.acPwRepeat}>
        <input
          type="password"
          value={pw.again}
          onChange={(e) => setPw({ ...pw, again: e.target.value })}
          autoComplete="new-password"
        />
      </Field>
      <div className="ac-actions">
        <button className="primary" disabled={pwBusy || !pw.current || !pw.next} onClick={changePassword}>
          {pwBusy ? c.acSaving : c.acPwChange}
        </button>
      </div>
      <p className="ac-muted" style={{ marginTop: 14 }}>
        {fmt(c.acLastSignIn, { ago: ago(me.lastLoginAt, loc), date: fmtDate(me.createdAt, loc) })}
      </p>
    </section>
  );

  if (student)
    return (
      <div className="page ac-page">
        {hero}

        <div className="ac-grid2">
          {profile}

          {!testsOnly && <NotificationSettings token={token} lang={lang} />}
          {password}
        </div>

        <section className="ac-card">
          <h2>{c.acTeachers}</h2>
          <p className="sub">{c.acTeachersSub}</p>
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
                    {c.acMessage}
                  </button>
                )}
              </div>
            ))
          ) : (
            <p className="ac-muted">{c.acNoTeacher}</p>
          )}
        </section>
        <section className="ac-card">
          <h2>{c.acScores}</h2>
          <p className="sub">{c.acScoresSub}</p>
          {me.scores && me.scores.length > 0 && <ScoreTrend scores={me.scores} loc={loc} />}
          <ScoreTable scores={me.scores ?? []} loc={loc} />
        </section>
        {toast}
      </div>
    );

  const tabs = [
    { key: "profile", label: "Profile" },
    ...(testsOnly ? [] : [{ key: "notifications", label: "Notifications" }]),
    { key: "security", label: "Security" },
    ...(testsOnly ? [] : [{ key: "card", label: "Payment card" }]),
  ] as const;

  return (
    <div className="page ac-page as stf-acc">
      {hero}
      <div
        className="stf-acc-tabs"
        role="tablist"
        aria-label="Account sections"
        tabIndex={-1}
        onKeyDown={(e) => arrowNav(e, "[role=tab]")?.click()}
      >
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            id={`acc-tab-${x.key}`}
            aria-selected={tab === x.key}
            aria-controls="acc-panel"
            tabIndex={tab === x.key ? 0 : -1}
            onClick={() => setTab(x.key)}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div id="acc-panel" role="tabpanel" aria-labelledby={`acc-tab-${tab}`} className={`stf-acc-panel ${tab}`}>
        {tab === "profile" && (
          <>
            {profile}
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
          </>
        )}
        {tab === "notifications" && <NotificationSettings token={token} lang={lang} />}
        {tab === "security" && password}
        {tab === "card" && (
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
                <button className="secondary" aria-label="Edit payment card" onClick={() => setCardOpen(true)}>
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
              <Layer>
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
              </Layer>
            )}
          </section>
        )}
      </div>
      {toast}
    </div>
  );
}
