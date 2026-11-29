"use client";
import { useEffect, useState } from "react";
import { api, Err } from "./lib";
import { disablePush, enablePush, pushState, type PushState } from "../shared/push";

type Pref = { type: string; label: string; description: string; inApp: boolean; email: boolean; push: boolean };

/** Choose which kinds of events you are told about, and where. Saved as you tap. Sound and desktop pop-ups for this device live in the bell menu inside Messages. */
export default function NotificationSettings({ token }: { token: string }) {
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
      setDevMsg(e.message || "Could not change this device.");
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
          ? "Sent. It should arrive in a few seconds."
          : "Nothing was sent. Turn notifications off and on again on this device.",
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
  const setAll = (key: "inApp" | "email" | "push", value: boolean) => {
    if (!prefs) return;
    prefs.forEach((p) => {
      if (p[key] !== value) toggle(p.type, key, value);
    });
  };
  return (
    <section className="ac-card ns-card">
      <h2>Notifications {saved && <small className="ns-saved">Saved ✓</small>}</h2>
      <p className="sub">
        Choose what you want to hear about. Your messages are always kept in Messages, whatever you switch off here.
      </p>
      <Err msg={err} />
      <div className="ns-device">
        <div>
          <b>This device</b>
          <small>
            {dev === "on" && "Notifications are on. You will be told about new messages even when the app is closed."}
            {dev === "off" &&
              "Get a notification on this phone or tablet when something new arrives and the app is closed."}
            {dev === "blocked" &&
              "Notifications are blocked for this site. Allow them in your browser or phone settings, then come back."}
            {dev === "needs-install" &&
              "On iPhone and iPad, first add this app to your Home Screen (Share → Add to Home Screen), open it from there, and then turn notifications on here."}
            {dev === "unsupported" && "This browser cannot show notifications when the app is closed."}
            {dev === null && "Checking…"}
          </small>
        </div>
        {(dev === "on" || dev === "off") && (
          <span className="ns-dev-actions">
            <button type="button" className="primary" disabled={devBusy} onClick={toggleDevice}>
              {dev === "on" ? "Turn off" : "Turn on"}
            </button>
            {dev === "on" && (
              <button type="button" className="ac-link" onClick={testDevice}>
                Send a test
              </button>
            )}
          </span>
        )}
      </div>
      {devMsg && <p className="ac-muted">{devMsg}</p>}
      {!prefs && !err && <p className="ac-muted">Loading…</p>}
      {prefs && (
        <div className="ns-grid" role="table">
          <div className="ns-row head" role="row">
            <span>WHAT</span>
            <span>Pop-up in the app</span>
            <span>Email if unseen 30 min</span>
            <span title="Phone and iPad notifications when the app is closed. Turn them on for each device above.">
              Phone push
            </span>
          </div>
          {prefs.map((p) => (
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
                  aria-label={`${p.label}: pop-up in the app`}
                />
                <i />
                <em className="ns-lbl">Pop-up</em>
              </label>
              <label className="ct-sw ns-sw">
                <input
                  type="checkbox"
                  checked={p.email}
                  onChange={(e) => toggle(p.type, "email", e.target.checked)}
                  aria-label={`${p.label}: email if unseen`}
                />
                <i />
                <em className="ns-lbl">Email</em>
              </label>
              <label className="ct-sw ns-sw">
                <input
                  type="checkbox"
                  checked={p.push}
                  onChange={(e) => toggle(p.type, "push", e.target.checked)}
                  aria-label={`${p.label}: phone push`}
                />
                <i />
                <em className="ns-lbl">Push</em>
              </label>
            </div>
          ))}
          <div className="ns-all">
            <button type="button" className="ac-link" onClick={() => setAll("inApp", false)}>
              Turn all pop-ups off
            </button>
            <button type="button" className="ac-link" onClick={() => setAll("inApp", true)}>
              Turn all on
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
