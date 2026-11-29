"use client";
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
        <div className="ih-bar" role="region" aria-label="Install the app">
          <img src="/icon-192.png" alt="" width={44} height={44} />
          <div>
            <b>Use SAT Academy like an app</b>
            <small>Add it to your Home Screen for full screen and one-tap opening.</small>
          </div>
          <button className="ih-how" onClick={() => setSteps(true)}>
            Show me how
          </button>
          <button className="ih-x" onClick={dismiss} aria-label="Not now">
            ×
          </button>
        </div>
      )}
      {steps && (
        <Modal
          title="Add to Home Screen"
          onClose={() => {
            setSteps(false);
            dismiss();
          }}
        >
          <ol className="ih-steps">
            <li>
              <span>1</span>
              <p>
                In Safari, tap the <b>Share</b> button <i aria-hidden>⎋</i> (a square with an arrow, in the toolbar at
                the top).
              </p>
            </li>
            <li>
              <span>2</span>
              <p>
                Scroll the menu and choose <b>Add to Home Screen</b>.
              </p>
            </li>
            <li>
              <span>3</span>
              <p>
                Tap <b>Add</b>. The SAT Academy icon appears on your Home Screen.
              </p>
            </li>
          </ol>
          <p className="ac-muted" style={{ margin: "4px 0 14px" }}>
            Open it from the Home Screen: it runs full screen, with no browser bars. Your login is kept.
          </p>
          <div className="ac-actions">
            <button
              className="primary"
              onClick={() => {
                setSteps(false);
                dismiss();
              }}
            >
              Got it
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
