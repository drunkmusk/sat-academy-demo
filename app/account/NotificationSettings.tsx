"use client";
import { tr } from "../shared/ui-text";
import { useEffect, useState } from "react";
import { api, Err } from "./lib";
import { copyFor, type Lang } from "../shell/student-copy";
import { disablePush, enablePush, pushState, type PushState } from "../shared/push";

/** The server's names for each kind of event are English; students also read Armenian or Russian. */
const EVENT: Record<string, Record<string, [string, string]>> = {
  HY: {
    MESSAGE: ["Հաղորդագրություններ", "Զրույցի հաղորդագրություններ, ֆայլեր և գրքեր ուսուցիչներից ու խմբի ընկերներից"],
    ASSIGNMENT: ["Նոր առաջադրանքներ", "Ուսուցիչը տնային աշխատանք է տալիս"],
  },
  RU: {
    MESSAGE: ["Сообщения", "Сообщения, файлы и книги от преподавателей и одногруппников"],
    ASSIGNMENT: ["Новые задания", "Преподаватель задаёт домашнее задание"],
  },
};

type Pref = { type: string; label: string; description: string; inApp: boolean; email: boolean; push: boolean };

/** Choose which kinds of events you are told about, and where. Saved as you tap. Sound and desktop pop-ups for this device live in the bell menu inside Messages. */
export default function NotificationSettings({ token, lang }: { token: string; lang?: Lang }) {
  const c = copyFor(lang ?? "EN").ac;
  const [prefs, setPrefs] = useState<Pref[] | null>(null),
    [err, setErr] = useState(""),
    [saved, setSaved] = useState(false),
    [dev, setDev] = useState<PushState | null>(null),
    [devBusy, setDevBusy] = useState(false),
    [devMsg, setDevMsg] = useState("");
  useEffect(() => {
    pushState().then(setDev);
  }, []);
  async function toggleDevice() {
    setDevBusy(true);
    setDevMsg("");
    try {
      setDev(dev === "on" ? await disablePush(token) : await enablePush(token));
    } catch (e: any) {
      setDevMsg(e.message || tr("Could not change this device."));
    } finally {
      setDevBusy(false);
    }
  }
  async function testDevice() {
    setDevMsg("");
    try {
      const r = await api<{ sent: number }>(token, "/notify/push-test", "POST", {});
      setDevMsg(
        r.sent
          ? tr("Sent. It should arrive in a few seconds.")
          : tr("Nothing was sent. Turn notifications off and on again on this device."),
      );
    } catch (e: any) {
      setDevMsg(e.message);
    }
  }
  useEffect(() => {
    api<{ prefs: Pref[] }>(token, "/notify/prefs")
      .then((r) => setPrefs(r.prefs))
      .catch((e) => setErr(e.message));
  }, [token]);
  async function toggle(type: string, key: "inApp" | "email" | "push", value: boolean) {
    if (!prefs) return;
    const next = prefs.map((p) => (p.type === type ? { ...p, [key]: value } : p));
    setPrefs(next);
    setErr("");
    try {
      await api(token, "/notify/prefs", "PUT", { prefs: next });
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch (e: any) {
      setErr(e.message);
      setPrefs(prefs);
    }
  }
  const shown = prefs?.map((p) => {
    const t = EVENT[lang ?? "EN"]?.[p.type];
    return t ? { ...p, label: t[0], description: t[1] } : p;
  });
  const setAll = (key: "inApp" | "email" | "push", value: boolean) => {
    if (!prefs) return;
    prefs.forEach((p) => {
      if (p[key] !== value) toggle(p.type, key, value);
    });
  };
  return (
    <section className="ac-card ns-card">
      <h2>
        {c.nsTitle} {saved && <small className="ns-saved">{c.nsSaved}</small>}
      </h2>
      <p className="sub">{c.nsSub}</p>
      <Err msg={err} />
      <div className="ns-device">
        <div>
          <b>{c.nsDevice}</b>
          <small>
            {dev === "on" && c.nsDevOn}
            {dev === "off" && c.nsDevOff}
            {dev === "blocked" && c.nsDevBlocked}
            {dev === "needs-install" && c.nsDevInstall}
            {dev === "unsupported" && c.nsDevUnsupported}
            {dev === null && c.nsChecking}
          </small>
        </div>
        {(dev === "on" || dev === "off") && (
          <span className="ns-dev-actions">
            <button type="button" className="primary" disabled={devBusy} onClick={toggleDevice}>
              {dev === "on" ? c.nsTurnOff : c.nsTurnOn}
            </button>
            {dev === "on" && (
              <button type="button" className="ac-link" onClick={testDevice}>
                {c.nsTest}
              </button>
            )}
          </span>
        )}
      </div>
      {devMsg && <p className="ac-muted">{devMsg}</p>}
      {!prefs && !err && <p className="ac-muted">{c.nsLoading}</p>}
      {prefs && (
        <div className="ns-grid" role="table">
          <div className="ns-row head" role="row">
            <span>{c.nsColWhat}</span>
            <span>{c.nsColPopup}</span>
            <span>{c.nsColEmail}</span>
            <span title={c.nsColPushHelp}>{c.nsColPush}</span>
          </div>
          {shown!.map((p) => (
            <div className="ns-row" role="row" key={p.type}>
              <span className="ns-what">
                <b>{p.label}</b>
                <small>{p.description}</small>
              </span>
              <label className="ct-sw ns-sw">
                <input
                  type="checkbox"
                  checked={p.inApp}
                  onChange={(e) => toggle(p.type, "inApp", e.target.checked)}
                  aria-label={tr("{label}: pop-up in the app", { label: p.label })}
                />
                <i />
                <em className="ns-lbl">{c.nsPopup}</em>
              </label>
              <label className="ct-sw ns-sw">
                <input
                  type="checkbox"
                  checked={p.email}
                  onChange={(e) => toggle(p.type, "email", e.target.checked)}
                  aria-label={tr("{label}: email if unseen", { label: p.label })}
                />
                <i />
                <em className="ns-lbl">{c.nsEmailShort}</em>
              </label>
              <label className="ct-sw ns-sw">
                <input
                  type="checkbox"
                  checked={p.push}
                  onChange={(e) => toggle(p.type, "push", e.target.checked)}
                  aria-label={tr("{label}: phone push", { label: p.label })}
                />
                <i />
                <em className="ns-lbl">{c.nsPushShort}</em>
              </label>
            </div>
          ))}
          <div className="ns-all">
            <button type="button" className="ac-link" onClick={() => setAll("inApp", false)}>
              {c.nsAllOff}
            </button>
            <button type="button" className="ac-link" onClick={() => setAll("inApp", true)}>
              {c.nsAllOn}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
