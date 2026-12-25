export type Mod = {
  id: number;
  name: string;
  section: string;
  sectionName: string;
  ordinal: number;
  durationSeconds: number;
  breakAfterSeconds?: number;
  questionCount: number;
  status?: string;
};
export type Attempt = { id: number; mode: "TIMED" | "UNTIMED"; status: string; startedAt: number; finishedAt: number };
export type TestInfo = {
  access?: "APPROVED" | "PENDING" | "DENIED" | "NONE";
  id: number;
  name: string;
  package: number;
  description: string;
  modules: Mod[];
  questionCount: number;
  totalSeconds: number;
  attempts: Attempt[];
};
import type { QContent } from "../shared/QContent";
export type PQuestion = {
  id: number;
  ordinal: number;
  answerType: "MULTIPLE_CHOICE" | "NUMERIC";
  problemImageUrl: string;
  content?: QContent;
  options: { choice: string; text: string; renderMode: "TEXT" | "IMAGE"; imageUrl: string }[];
};
export type Ans = { answer: string; marked: boolean; eliminated: string[] };
export type ExamState = {
  attempt: {
    id: number;
    testId: number;
    testName: string;
    mode: "TIMED" | "UNTIMED";
    status: string;
    phase: "COUNTDOWN" | "MODULE" | "BETWEEN" | "DONE";
    currentIndex: number;
    breakUntil: number;
    now: number;
  };
  modules: Mod[];
  current?: {
    moduleId: number;
    startedAt: number;
    deadlineAt: number;
    questions: PQuestion[];
    answers: Record<string, Ans>;
  };
};
export type ModuleResult = {
  moduleId: number;
  name: string;
  section: string;
  sectionName: string;
  correct: number;
  total: number;
  answered: number;
  submitted: boolean;
  seconds?: number | null;
  questions?: {
    ordinal: number;
    questionId: number;
    skill: string;
    difficulty: string;
    yourAnswer: string;
    correct: boolean;
    correctAnswer: string;
    marked: boolean;
    hasExplanation?: boolean;
  }[];
};
export type ScoreReport = {
  /** scaled is the midpoint of low–high; all of these are missing when the section does not qualify. */
  sections: {
    section: string;
    sectionName: string;
    correct: number;
    total: number;
    scaled?: number;
    low?: number;
    high?: number;
    percentileLow?: string;
    percentileHigh?: string;
  }[];
  total?: number;
  totalLow?: number;
  totalHigh?: number;
  percentileLow?: string;
  percentileHigh?: string;
  estimated: boolean;
  /** False when no section has both modules answered and submitted: only raw counts are shown. */
  eligible?: boolean;
  reason?: string;
};
export type Results = {
  attemptId: number;
  testId: number;
  scores?: ScoreReport;
  testName: string;
  mode: string;
  status: string;
  startedAt: number;
  finishedAt: number;
  student: string;
  modules: ModuleResult[];
};

export const hm = (s: number) => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m ? `${m} min` : ""}`.trim() : `${m} min`;
};
export const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
export const sectionNo = (s: string) => (s === "READING_WRITING" ? 1 : 2);
