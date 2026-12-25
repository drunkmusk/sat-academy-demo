"use client";
import { tr } from "../shared/ui-text";
import { useEffect, useState } from "react";
import { Modal } from "../account/lib";

const KEY = "install-hint-dismissed-v1";
export const SHOW_INSTALL = "show-install-hint";

/** True on an iPad or iPhone when the page is open in the browser (not yet installed). */
export const canInstall = () =>
  typeof document !== "undefined" &&
  document.documentElement.dataset.ios === "1" &&
  document.documentElement.dataset.standalone !== "1";

/** iPadOS has no install button, so this explains "Add to Home Screen" once, and again on request from the profile menu. */
export default function InstallHint() {
  const [bar, setBar] = useState(false),
    [steps, setSteps] = useState(false);
  useEffect(() => {
    if (canInstall() && !localStorage.getItem(KEY)) setBar(true);
    const h = () => setSteps(true);
    window.addEventListener(SHOW_INSTALL, h);
    return () => window.removeEventListener(SHOW_INSTALL, h);
  }, []);
  const dismiss = () => {
    setBar(false);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
  };
  return (
    <>
      {bar && (
        <div className="ih-bar" role="region" aria-label={tr("Install the app")}>
          <img src="/icon-192.png" alt="" width={44} height={44} />
          <div>
            <b>{tr("Use Sample Prep like an app")}</b>
            <small>{tr("Add it to your Home Screen for full screen and one-tap opening.")}</small>
          </div>
          <button className="ih-how" onClick={() => setSteps(true)}>
            {tr("Show me how")}
          </button>
          <button className="ih-x" onClick={dismiss} aria-label={tr("Not now")}>
            ×
          </button>
        </div>
      )}
      {steps && (
        <Modal
          title={tr("Add to Home Screen")}
          onClose={() => {
            setSteps(false);
            dismiss();
          }}
        >
          <ol className="ih-steps">
            <li>
              <span>1</span>
              <p>
                {tr("In Safari, tap the")} <b>{tr("Share")}</b> {tr("button")} <i aria-hidden>⎋</i>{" "}
                {tr("(a square with an arrow, in the toolbar at the top).")}
              </p>
            </li>
            <li>
              <span>2</span>
              <p>
                {tr("Scroll the menu and choose")} <b>{tr("Add to Home Screen")}</b>.
              </p>
            </li>
            <li>
              <span>3</span>
              <p>
                {tr("Tap")} <b>{tr("Add")}</b>. {tr("The Sample Prep icon appears on your Home Screen.")}
              </p>
            </li>
          </ol>
          <p className="ac-muted" style={{ margin: "4px 0 14px" }}>
            {tr("Open it from the Home Screen: it runs full screen, with no browser bars. Your login is kept.")}
          </p>
          <div className="ac-actions">
            <button
              className="primary"
              onClick={() => {
                setSteps(false);
                dismiss();
              }}
            >
              {tr("Got it")}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
