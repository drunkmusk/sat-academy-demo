"use client";
import { useBackLayer } from "./useBackLayer";

/** Render this while a full-screen screen is open: the browser Back button then calls `onBack` instead of leaving the site. */
export default function BackLayer({ onBack }: { onBack: () => void }) {
  useBackLayer(onBack);
  return null;
}
