import { API } from "../config";
import type { QContent } from "../shared/QContent";

export type QItem = {
  id: number;
  ordinal: number;
  domain: string;
  skill: string;
  difficulty: string;
  answerType: "MULTIPLE_CHOICE" | "NUMERIC";
  attempts: number;
  solved: boolean;
  firstTry: boolean;
  saved: boolean;
  seconds: number;
  confidence?: string | null;
  status: "NEW" | "WRONG" | "RIGHT";
};
export type QOption = { choice: string; text: string; renderMode: "TEXT" | "IMAGE"; imageUrl: string };
export type QState = {
  attempts: number;
  solved: boolean;
  lastAnswer?: string | null;
  lastCorrect?: boolean | null;
  wrongAnswers: string[];
  seconds: number;
  saved: boolean;
  confidence?: "SURE" | "UNSURE" | null;
  correctAnswer?: string | null;
  explanationAnswer?: string | null;
  explanationUnlocked: boolean;
};
export type QDetail = {
  id: number;
  ordinal: number;
  domain: string;
  skill: string;
  section: string;
  difficulty: string;
  answerType: "MULTIPLE_CHOICE" | "NUMERIC";
  problemImageUrl: string;
  options: QOption[];
  content?: QContent;
  state: QState;
};
export type SkillNode = { name: string; total: number; solved: number; attempted: number; firstTryCorrect: number };
export type DomainNode = SkillNode & { skills: SkillNode[] };
export type SectionNode = SkillNode & { key: string; domains: DomainNode[] };
export type Taxonomy = { sections: SectionNode[]; saved: number; wrong: number };
export type Summary = {
  total: number;
  attempted: number;
  firstTryCorrect: number;
  solved: number;
  seconds: number;
  saved: number;
  wrong: number;
  skills: {
    skill: string;
    total: number;
    attempted: number;
    firstTryCorrect: number;
    solved: number;
    seconds: number;
  }[];
  weakest: { skill: string; attempted: number; firstTryCorrect: number }[];
  lastActivity?: string | null;
};
export type Filters = { difficulty: string[]; status: string[]; random: boolean };
export type Launch = { skills: string[]; filters: Filters; title: string; bank?: number; ids?: number[] };

export const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
export const jsonHeaders = (t: string) => ({ ...auth(t), "Content-Type": "application/json" });
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
export const fmtLong = (s: number) =>
  s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;

/** The server pauses an account that reads questions too fast and says so in the 429 answer; show that text. */
export async function pausedText(r: Response, fallback: string): Promise<string> {
  if (r.status !== 429) return fallback;
  try {
    return (await r.json())?.message || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchQuestions(token: string, l: Launch): Promise<QItem[]> {
  const p = new URLSearchParams();
  l.skills.forEach((s) => p.append("skill", s));
  l.filters.difficulty.forEach((d) => p.append("difficulty", d));
  l.filters.status.forEach((s) => p.append("status", s));
  if (l.filters.random) p.set("random", "true");
  if (l.bank) p.set("bank", String(l.bank));
  l.ids?.forEach((i) => p.append("id", String(i)));
  const r = await fetch(`${API}/qb/questions?${p}`, { headers: auth(token) });
  if (!r.ok) throw new Error(await pausedText(r, "Could not load questions"));
  return r.json();
}
