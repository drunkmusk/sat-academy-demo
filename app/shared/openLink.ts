"use client";

/**
 * Opens a link that leaves the app. On iPhone, iPad and Android a wa.me link opened with window.open inside the
 * installed app shows a blank in-app browser, so the WhatsApp app is opened directly; if it does not open (WhatsApp
 * not installed) the normal link is tried after a moment.
 */
export function openExternalLink(url: string) {
  const touch =
    /iphone|ipad|ipod|android/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const wa = url.match(/^https:\/\/wa\.me\/(\d+)\?(.*)$/);
  if (wa && touch) {
    window.location.href = `whatsapp://send?phone=${wa[1]}&${wa[2]}`;
    setTimeout(() => {
      if (!document.hidden) window.open(url, "_blank", "noopener,noreferrer");
    }, 1800);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
