"use client";
import { tr, uiLang } from "../shared/ui-text";
import UsageStats from "./UsageStats";
import { useCallback, useEffect, useMemo, useState } from "react";
import "../tests/tests.css";
import "./qbank.css";
import { API } from "../config";
import Practice, { type Session } from "./Practice";
import AccessRequests from "./AccessRequests";
import BankCards, { type Bank } from "./BankCards";
import BankManager from "./BankManager";
import StaffProgress from "./StaffProgress";
import StaffReports from "./StaffReports";
import "../staff/assess.css";
import { api as accApi } from "../account/lib";
import {
  type Taxonomy,
  type Summary,
  type Launch,
  type QItem,
  type Filters,
  type SectionNode,
  auth,
  pct,
  fmt,
  fmtLong,
  fetchQuestions,
  pausedText,
} from "./types";

import BackLayer from "../shared/BackLayer";
import { arrowNav } from "../shared/useDialog";
import { Icon } from "../staff/icons";
import "./qbank-student.css";
import { copyFor, fmt as fill, type Lang } from "../shell/student-copy";
type UserInfo = { id: number; name: string; roles: string[] };
type Mode =
  | { kind: "browse" }
  | { kind: "practice"; launch: Launch; queue: QItem[]; start: number }
  | { kind: "summary"; launch: Launch; queue: QItem[]; sessions: Session[] };
const DIFFS = ["Easy", "Medium", "Hard"] as const;
type Tab = "banks" | "practice" | "progress" | "reports" | "notebook" | "requests" | "usage";

export default function QBank({
  token,
  user,
  auto,
  onAuto,
  lang,
}: {
  token: string;
  user: UserInfo;
  auto?: { skills?: string[]; status?: string[]; tab?: string } | null;
  onAuto?: () => void;
  lang?: Lang;
}) {
  const isStudent = user.roles.includes("STUDENT");
  // The signed-in app is English-only for staff; students see the Question Bank in their own language.
  const c = copyFor(isStudent ? (lang ?? "EN") : "EN").qb;
  const diffName = { Easy: c.easy, Medium: c.medium, Hard: c.hard } as const;
  const STATUS: [string, string][] = [
    ["", c.stAll],
    ["NEW", c.stNew],
    ["WRONG", c.stWrong],
    ["RIGHT", c.stRight],
    ["SAVED", c.stSaved],
  ];
  const [shut, setShut] = useState<Set<string>>(new Set());
  const toggleShut = (name: string) =>
    setShut((p) => {
      const n = new Set(p);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  // students start on practice; staff start on managing the banks
  const [tab, setTab] = useState<Tab>(isStudent ? "practice" : "banks"),
    [pending, setPending] = useState(0),
    [reports, setReports] = useState(0),
    [banksFailed, setBanksFailed] = useState(false);
  const [mode, setMode] = useState<Mode>({ kind: "browse" });
  const [tax, setTax] = useState<Taxonomy | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [section, setSection] = useState("MATH");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<Filters>({ difficulty: [], status: [], random: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [banks, setBanks] = useState<Bank[] | null>(null),
    [bank, setBank] = useState<number | null>(null);
  const copyLang: Lang = isStudent ? (lang ?? "EN") : "EN";
  const loadBanks = useCallback(async () => {
    try {
      const list = await accApi<Bank[]>(token, "/qb/banks");
      setBanks(list);
      setBanksFailed(false);
      const open = list.filter((b) => b.access === undefined || b.access === "APPROVED");
      const saved = Number(localStorage.getItem("qb-bank"));
      setBank((cur) =>
        cur && open.some((b) => b.id === cur) ? cur : open.some((b) => b.id === saved) ? saved : (open[0]?.id ?? null),
      );
    } catch (e) {
      setBanks([]);
      setBanksFailed(true);
      setError(e instanceof Error && e.message ? e.message : copyFor(copyLang).qb.loadError);
    }
  }, [token, copyLang]);
  useEffect(() => {
    loadBanks();
  }, [loadBanks]);
  // A teacher approves access while the student has the app open: pick it up when they come back to the tab, and
  // check every 15 seconds while a request is waiting, so nobody has to reload to see the unlocked bank.
  const waiting = !!banks?.some((b) => b.access === "PENDING");
  useEffect(() => {
    const again = () => {
      if (!document.hidden) loadBanks();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    const iv = waiting ? setInterval(again, 15000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      if (iv) clearInterval(iv);
    };
  }, [loadBanks, waiting]);
  const loadPending = useCallback(() => {
    if (!isStudent)
      accApi<unknown[]>(token, "/access/requests")
        .then((r) => setPending(r.length))
        .catch(() => {});
  }, [token, isStudent]);
  useEffect(() => {
    if (!isStudent)
      accApi<unknown[]>(token, "/qb/reports?status=OPEN")
        .then((r) => setReports(r.length))
        .catch(() => {});
  }, [token, isStudent]);
  useEffect(() => {
    loadPending();
  }, [loadPending, tab]);
  const pickBank = (id: number) => {
    setBank(id);
    setPicked(new Set());
    localStorage.setItem("qb-bank", String(id));
  };

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      filters.difficulty.forEach((d) => p.append("difficulty", d));
      if (bank) p.set("bank", String(bank));
      const [t, s] = await Promise.all([
        fetch(`${API}/qb/taxonomy?${p}`, { headers: auth(token) }),
        fetch(`${API}/qb/me/summary${bank ? `?bank=${bank}` : ""}`, { headers: auth(token) }),
      ]);
      if (!t.ok || !s.ok) throw new Error(await pausedText(t.ok ? s : t, ""));
      setTax(await t.json());
      setSummary(await s.json());
      setError("");
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : copyFor(copyLang).qb.loadError);
    }
  }, [token, filters.difficulty, bank, copyLang]);
  useEffect(() => {
    if (mode.kind === "browse" && (bank !== null || banks !== null)) load();
  }, [load, mode.kind, banks]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(l0: Launch, startAt?: number) {
    const l: Launch = { ...l0, bank: l0.bank ?? bank ?? undefined };
    setBusy(true);
    setError("");
    try {
      const queue = await fetchQuestions(token, l);
      if (!queue.length) {
        setError(c.noMatch);
        setBusy(false);
        return;
      }
      setMode({
        kind: "practice",
        launch: l,
        queue,
        start:
          startAt ??
          Math.max(
            0,
            queue.findIndex((q) => q.attempts === 0),
          ),
      });
    } catch {
      setError(c.startError);
    }
    setBusy(false);
  }
  useEffect(() => {
    if (auto?.tab) {
      setTab(auto.tab as Tab);
      onAuto?.();
    }
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (auto && !auto.tab && tax) {
      onAuto?.();
      start({
        skills: auto.skills ?? [],
        filters: { ...filters, status: auto.status ?? [] },
        title: auto.status?.includes("SAVED")
          ? c.savedTitle
          : auto.status?.includes("WRONG")
            ? c.retryTitle
            : (auto.skills?.[0] ?? "Practice"),
      });
    }
  }, [auto, tax]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tax) return;
    const cur = tax.sections.find((x) => x.key === section);
    const first = tax.sections.find((x) => x.total > 0);
    if (cur && cur.total === 0 && first) setSection(first.key);
  }, [tax]); // eslint-disable-line react-hooks/exhaustive-deps
  const sec: SectionNode | undefined = tax?.sections.find((s) => s.key === section);
  const toggle = (name: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  const toggleDomain = (skills: string[]) =>
    setPicked((p) => {
      const n = new Set(p),
        all = skills.every((s) => n.has(s));
      skills.forEach((s) => (all ? n.delete(s) : n.add(s)));
      return n;
    });
  const selectedTotal = useMemo(() => {
    let t = 0;
    tax?.sections.forEach((s) =>
      s.domains.forEach((d) =>
        d.skills.forEach((k) => {
          if (picked.has(k.name)) t += k.total;
        }),
      ),
    );
    return t;
  }, [tax, picked]);
  const toggleDiff = (d: string) =>
    setFilters((f) => ({
      ...f,
      difficulty: f.difficulty.includes(d) ? f.difficulty.filter((x) => x !== d) : [...f.difficulty, d],
    }));
  const anyFilter = filters.difficulty.length > 0 || filters.status.length > 0 || filters.random;
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : fill(many, { n }));
  const filterNote = [
    ...DIFFS.filter((d) => filters.difficulty.includes(d)).map((d) => diffName[d]),
    ...(filters.status[0] ? [STATUS.find(([v]) => v === filters.status[0])?.[1] ?? ""] : []),
  ].join(", ");

  if (mode.kind === "practice") {
    return (
      <>
        <BackLayer onBack={() => setMode({ kind: "browse" })} />
        <Practice
          token={token}
          isAdmin={user.roles.includes("ADMIN")}
          t={c}
          launch={mode.launch}
          queue={mode.queue}
          startIndex={mode.start}
          onExit={() => setMode({ kind: "browse" })}
          onFinish={(sessions) => setMode({ kind: "summary", launch: mode.launch, queue: mode.queue, sessions })}
        />
      </>
    );
  }
  if (mode.kind === "summary") {
    return (
      <>
        <BackLayer onBack={() => setMode({ kind: "browse" })} />
        <SessionSummary
          sessions={mode.sessions}
          queue={mode.queue}
          onAgain={() => start(mode.launch)}
          onReview={(i) => start(mode.launch, i)}
          onExit={() => setMode({ kind: "browse" })}
        />
      </>
    );
  }

  return (
    <div
      className={`page qb-page${isStudent ? "" : " qb-staff"}`}
      lang={isStudent ? { EN: "en", HY: "hy", RU: "ru" }[lang ?? "EN"] : undefined}
    >
      <div className="page-title">
        <div>
          <h1>{c.title}</h1>
          <p>{isStudent ? c.intro : "Manage the question banks, follow your students and deal with their requests."}</p>
        </div>
      </div>
      <div
        className="qb-tabs"
        role="tablist"
        onKeyDown={isStudent ? undefined : (e) => arrowNav(e, '[role="tab"]')?.click()}
      >
        {(isStudent
          ? ([
              ["practice", c.tabPractice],
              ["notebook", c.tabNotebook],
            ] as const)
          : ([
              ["banks", "Question banks"],
              ["progress", "Student progress"],
              ["reports", "Reported questions"],
              ["requests", "Access requests"],
              ["usage", "Books & recordings"],
              ["practice", "Practice preview"],
            ] as const)
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            tabIndex={isStudent || tab === k ? undefined : -1}
            className={tab === k ? "on" : ""}
            onClick={() => setTab(k)}
          >
            {l}
            {k === "requests" && pending > 0 && <span className="qb-badge">{pending}</span>}
            {k === "reports" && reports > 0 && <span className="qb-count-badge">{reports}</span>}
          </button>
        ))}
      </div>
      {isStudent && tab === "practice" && banks && banks.length > 1 && (
        <p className="qb-bankhead">
          <b>{c.banksTitle}</b>
          <span>{fill(c.banksHint, { name: banks.find((b) => b.id === bank)?.name ?? "—" })}</span>
        </p>
      )}
      {isStudent && banks && banks.length > 0 && (
        <BankCards
          token={token}
          banks={banks}
          active={bank}
          onPick={pickBank}
          onChanged={() => {
            loadBanks();
            load();
          }}
        />
      )}
      {isStudent && banks && banks.length === 0 && !error && <div className="qb-state">{c.noBanks}</div>}
      {error && (isStudent || tab === "practice") && (
        <div className="bb-banner-error qb-error" role="alert">
          <span>{error}</span>
          {!tax && (
            <button
              className="qb-retry"
              onClick={() => {
                setError("");
                loadBanks();
                load();
              }}
            >
              {c.retry}
            </button>
          )}
        </div>
      )}
      {!isStudent && (
        <div className="as">
          {tab === "banks" && (
            <BankManager
              token={token}
              banks={banks}
              failed={banksFailed}
              admin={user.roles.includes("ADMIN")}
              onRetry={() => {
                setBanks(null);
                setError("");
                loadBanks();
                load();
              }}
              onChanged={() => {
                loadBanks();
                load();
              }}
              onPreview={(id) => {
                pickBank(id);
                setTab("practice");
              }}
            />
          )}
          {tab === "practice" && (
            <p className="as-banner">
              <Icon name="alert" size={18} />
              <span>
                This is the practice screen your students use. Anything you answer here is saved under your own account
                only.{user.roles.includes("ADMIN") && " You can correct an answer key while viewing a question."}
              </span>
            </p>
          )}
          {(tab === "practice" || tab === "progress") && banks && banks.length > 0 && (
            <label className="as-select">
              Question bank
              <select value={bank ?? ""} onChange={(e) => pickBank(Number(e.target.value))}>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.total})
                  </option>
                ))}
              </select>
            </label>
          )}
          {tab === "progress" && <StaffProgress token={token} bank={bank} />}
          {tab === "reports" && (
            <StaffReports token={token} isAdmin={user.roles.includes("ADMIN")} onCount={setReports} />
          )}
          {tab === "requests" && (
            <AccessRequests token={token} onChanged={loadPending} isAdmin={user.roles.includes("ADMIN")} />
          )}
          {tab === "usage" && <UsageStats token={token} />}
        </div>
      )}
      {tab === "notebook" && isStudent && (
        <Notebook
          token={token}
          bank={bank}
          onPractice={(ids, title) =>
            start({ skills: [], filters: { ...filters, status: [], difficulty: [], random: false }, title, ids })
          }
        />
      )}
      {tab === "practice" && isStudent && bank === null && banks !== null && banks.length > 0 && (
        <div className="qb-locked-hint">{c.pickBank}</div>
      )}
      {tab === "practice" && !(isStudent && bank === null) && !tax && !error && (
        <div className="qb-skel" role="status" aria-busy="true" aria-label={c.loading}>
          <i />
          <i />
          <i />
        </div>
      )}
      {tab === "practice" && !(isStudent && bank === null) && tax && (
        <>
          {summary &&
            (summary.saved > 0 ||
              summary.wrong > 0 ||
              summary.weakest.length > 0 ||
              (summary.attempted > 0 && summary.attempted < summary.total)) && (
              <section className="qb-shortcuts" aria-label={c.quickTitle}>
                {summary.attempted > 0 && summary.attempted < summary.total && (
                  <button
                    disabled={busy}
                    onClick={() => start({ skills: [], filters: { ...filters, status: [] }, title: c.continueTitle })}
                  >
                    <b>{summary.total - summary.attempted}</b>
                    <span>
                      {c.continueTitle}
                      <small>{fill(c.continueSub, { n: summary.total - summary.attempted })}</small>
                    </span>
                  </button>
                )}
                {summary.wrong > 0 && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      start({ skills: [], filters: { ...filters, status: ["WRONG"] }, title: c.retryTitle })
                    }
                  >
                    <b>{summary.wrong}</b>
                    <span>
                      {c.retryTitle}
                      <small>{fill(c.retrySub, { n: summary.wrong })}</small>
                    </span>
                  </button>
                )}
                {summary.saved > 0 && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      start({ skills: [], filters: { ...filters, status: ["SAVED"] }, title: c.savedTitle })
                    }
                  >
                    <b>{summary.saved}</b>
                    <span>
                      {c.savedTitle}
                      <small>{fill(c.savedSub, { n: summary.saved })}</small>
                    </span>
                  </button>
                )}
                {summary.weakest[0] && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      start({ skills: [summary.weakest[0].skill], filters, title: summary.weakest[0].skill })
                    }
                  >
                    <b>{pct(summary.weakest[0].firstTryCorrect, summary.weakest[0].attempted)}%</b>
                    <span>
                      {c.weakTitle}
                      <small>
                        {fill(c.weakSub, {
                          skill: summary.weakest[0].skill,
                          pct: pct(summary.weakest[0].firstTryCorrect, summary.weakest[0].attempted),
                        })}
                      </small>
                    </span>
                  </button>
                )}
              </section>
            )}
          <div className="qb-sections" role="tablist" aria-label={c.section}>
            {tax.sections.map((x) => (
              <button
                key={x.key}
                role="tab"
                aria-selected={section === x.key}
                className={`${section === x.key ? "on" : ""} ${x.total ? "" : "soon"}`}
                onClick={() => setSection(x.key)}
              >
                <strong>{x.name}</strong>
                <span>{x.total ? fill(c.solvedOf, { a: x.solved, b: x.total }) : c.soon}</span>
                <div className="tp-bar">
                  <i style={{ width: `${pct(x.solved, x.total)}%` }} />
                </div>
              </button>
            ))}
          </div>
          <div className="qb-filters" role="group" aria-label={c.filters}>
            <div className="qb-fgroup">
              <span className="qb-flabel" id="qb-f-diff">
                {c.difficulty}
              </span>
              <div className="qb-chips" role="group" aria-labelledby="qb-f-diff">
                {DIFFS.map((d) => (
                  <button
                    key={d}
                    className={filters.difficulty.includes(d) ? "on" : ""}
                    onClick={() => toggleDiff(d)}
                    aria-pressed={filters.difficulty.includes(d)}
                  >
                    {diffName[d]}
                  </button>
                ))}
              </div>
            </div>
            <div className="qb-fgroup">
              <span className="qb-flabel" id="qb-f-status">
                {c.status}
              </span>
              <div className="qb-chips" role="radiogroup" aria-labelledby="qb-f-status">
                {STATUS.map(([v, l]) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={(filters.status[0] ?? "") === v}
                    className={(filters.status[0] ?? "") === v ? "on" : ""}
                    onClick={() => setFilters({ ...filters, status: v ? [v] : [] })}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <div className="qb-fgroup qb-fend">
              <label className="qb-switch">
                <input
                  type="checkbox"
                  checked={filters.random}
                  onChange={(e) => setFilters({ ...filters, random: e.target.checked })}
                />
                <span>{c.random}</span>
              </label>
              {anyFilter && (
                <button className="qb-clear" onClick={() => setFilters({ difficulty: [], status: [], random: false })}>
                  {c.reset}
                </button>
              )}
            </div>
          </div>
          {sec && sec.total > 0 && (
            <p className="qb-countline" role="status">
              {fill(
                filters.difficulty.length
                  ? sec.total === 1
                    ? c.inSectionLevelsOne
                    : c.inSectionLevels
                  : sec.total === 1
                    ? c.inSectionOne
                    : c.inSection,
                {
                  n: sec.total,
                  section: sec.name,
                  levels: DIFFS.filter((d) => filters.difficulty.includes(d))
                    .map((d) => diffName[d])
                    .join(", "),
                },
              )}
            </p>
          )}
          {sec && sec.total > 0 && filters.status[0] && (
            <p className="qb-statusnote">
              {fill(c.statusNote, { status: STATUS.find(([v]) => v === filters.status[0])?.[1] ?? "" })}
            </p>
          )}
          {sec && sec.total === 0 && <div className="qb-soon">{fill(c.emptySection, { name: sec.name })}</div>}
          {sec && sec.total > 0 && <p className="qb-legend">{c.legend}</p>}
          {sec &&
            (() => {
              const every = sec.domains.flatMap((d) => d.skills.filter((k) => k.total > 0).map((k) => k.name)),
                allSel = every.length > 0 && every.every((n) => picked.has(n));
              return every.length > 1 ? (
                <div className="qb-selectall">
                  <label className="qb-check">
                    <input
                      type="checkbox"
                      checked={allSel}
                      onChange={() =>
                        setPicked(
                          allSel
                            ? new Set([...picked].filter((n) => !every.includes(n)))
                            : new Set([...picked, ...every]),
                        )
                      }
                      aria-label={c.selectAll}
                    />
                    <span />
                  </label>
                  <b>{c.selectAll}</b>
                  <small>{fill(c.topicsN, { n: every.length })}</small>
                </div>
              ) : null;
            })()}
          {sec?.domains.map((d) => {
            const names = d.skills.filter((k) => k.total > 0).map((k) => k.name),
              allOn = names.length > 0 && names.every((n) => picked.has(n)),
              open = !shut.has(d.name),
              bodyId = `qb-dom-${d.name.replace(/\W+/g, "-")}`;
            return (
              <section className={`qb-domain ${open ? "open" : ""}`} key={d.name}>
                <header>
                  <label className="qb-check">
                    <input
                      type="checkbox"
                      disabled={!names.length}
                      checked={allOn}
                      onChange={() => toggleDomain(names)}
                      aria-label={`${c.selectAll}: ${d.name}`}
                    />
                    <span />
                  </label>
                  <h2>
                    <button
                      className="qb-dom-toggle"
                      aria-expanded={open}
                      aria-controls={bodyId}
                      aria-label={fill(open ? c.collapse : c.expand, { name: d.name })}
                      onClick={() => toggleShut(d.name)}
                    >
                      <span className="qb-dom-name">{d.name}</span>
                      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                        <path
                          d="m6 9 6 6 6-6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </h2>
                  <small>{d.total ? fill(c.domainSolved, { a: d.solved, b: d.total }) : c.noQuestions}</small>
                </header>
                <div id={bodyId} hidden={!open}>
                  {d.skills.map((k) => (
                    <div className={`qb-skill ${k.total ? "" : "empty"}`} key={k.name}>
                      <label className="qb-check">
                        <input
                          type="checkbox"
                          disabled={!k.total}
                          checked={picked.has(k.name)}
                          onChange={() => toggle(k.name)}
                          aria-label={k.name}
                        />
                        <span />
                      </label>
                      <button
                        className="qb-skill-name"
                        disabled={!k.total || busy}
                        onClick={() => start({ skills: [k.name], filters, title: k.name })}
                      >
                        {k.name}
                      </button>
                      <div className="tp-bar">
                        <i style={{ width: `${pct(k.solved, k.total)}%` }} />
                      </div>
                      <span className="qb-count">
                        {k.solved}/{k.total}
                      </span>
                      <span
                        className={`qb-acc ${k.attempted >= 1 ? (pct(k.firstTryCorrect, k.attempted) >= 70 ? "good" : pct(k.firstTryCorrect, k.attempted) >= 40 ? "mid" : "low") : ""}`}
                        title={c.accTitle}
                      >
                        {k.attempted ? `${pct(k.firstTryCorrect, k.attempted)}%` : "–"}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          {picked.size > 0 && (
            <div className="qb-startbar" role="region" aria-label={c.start}>
              <span className="qb-startinfo">
                <span>
                  <b>{plural(picked.size, c.topicOne, c.topicsN)}</b> ·{" "}
                  {filters.status[0]
                    ? fill(c.questionsUpTo, { n: selectedTotal })
                    : plural(selectedTotal, c.questionOne, c.questionsN)}
                </span>
                {filterNote && <small>{filterNote}</small>}
              </span>
              <button className="qb-clear dark" onClick={() => setPicked(new Set())}>
                {c.clear}
              </button>
              <button
                className="qb-start"
                disabled={busy}
                onClick={() =>
                  start({
                    skills: [...picked],
                    filters,
                    title: picked.size === 1 ? [...picked][0] : fill(c.topicsN, { n: picked.size }),
                  })
                }
              >
                {busy ? c.starting : c.start}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SessionSummary({
  sessions,
  queue,
  onAgain,
  onReview,
  onExit,
}: {
  sessions: Session[];
  queue: QItem[];
  onAgain: () => void;
  onReview: (i: number) => void;
  onExit: () => void;
}) {
  const answered = sessions.length,
    first = sessions.filter((s) => s.firstTry).length,
    solved = sessions.filter((s) => s.solved).length;
  const secs = sessions.reduce((a, s) => a + s.seconds, 0);
  const skills = useMemo(() => {
    const m = new Map<string, { n: number; ok: number }>();
    sessions.forEach((s) => {
      const e = m.get(s.skill) || { n: 0, ok: 0 };
      e.n++;
      if (s.firstTry) e.ok++;
      m.set(s.skill, e);
    });
    return [...m.entries()].sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
  }, [sessions]);
  const unsolved = queue.findIndex((q) => sessions.some((s) => s.id === q.id && !s.solved));
  return (
    <div className="page qb-page qb-summary">
      <button className="back" onClick={onExit}>
        {tr("← Question Bank")}
      </button>
      <div className="page-title">
        <div>
          <h1>{tr("Session complete")}</h1>
          <p>{answered ? tr("Here’s how this session went.") : tr("You didn’t check any answers this time.")}</p>
        </div>
        <div className="bb-summary-actions">
          {unsolved >= 0 && (
            <button className="secondary" onClick={() => onReview(unsolved)}>
              {tr("Retry unsolved")}
            </button>
          )}
          <button className="primary" onClick={onAgain}>
            {tr("Practice again")}
          </button>
        </div>
      </div>
      <div className="report-stats">
        <article>
          <small>{tr("FIRST-TRY ACCURACY")}</small>
          <strong>{answered ? `${pct(first, answered)}%` : "—"}</strong>
          <p>{tr("{a} of {b} right on the first attempt", { a: first, b: answered })}</p>
        </article>
        <article>
          <small>{tr("SOLVED")}</small>
          <strong>
            {solved} / {queue.length}
          </strong>
          <p>{tr("questions in this session")}</p>
        </article>
        <article>
          <small>{tr("TIME")}</small>
          <strong>{secs ? fmtLong(secs) : "—"}</strong>
          <p>{answered ? tr("{v} per question", { v: fmt(Math.round(secs / answered)) }) : tr("no answers checked")}</p>
        </article>
      </div>
      {skills.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{tr("By topic")}</h2>
              <p>{tr("Weakest first")}</p>
            </div>
          </div>
          {skills.map(([name, v]) => (
            <div className="bb-domain" key={name}>
              <span>{name}</span>
              <div className="tp-bar">
                <i style={{ width: `${pct(v.ok, v.n)}%` }} />
              </div>
              <b>
                {v.ok} / {v.n}
              </b>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

const WHY: Record<string, string> = {
  CONCEPT: "Didn’t know the concept",
  SLIP: "Knew it, slipped",
  MISREAD: "Misread the question",
  TIME: "Ran out of time",
};
/** The student's error notebook: wrong and marked questions of the selected bank, filterable, with a button to practise them. */
function Notebook({
  token,
  bank,
  onPractice,
}: {
  token: string;
  bank: number | null;
  onPractice: (ids: number[], title: string) => void;
}) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [view, setView] = useState<"all" | "retry" | "fixed" | "marked">("all"),
    [why, setWhy] = useState(""),
    [skill, setSkill] = useState("");
  useEffect(() => {
    setRows(null);
    fetch(`${API}/qb/notebook${bank ? `?bank=${bank}` : ""}`, { headers: auth(token) })
      .then((r) => (r.ok ? r.json() : []))
      .then(setRows)
      .catch(() => setRows([]));
  }, [token, bank]);
  const skills = useMemo(() => [...new Set((rows ?? []).map((r) => r.skill))].sort(), [rows]);
  const shown = (rows ?? []).filter(
    (r) =>
      (view === "all" ||
        (view === "retry" && !r.solved && r.wrongCount > 0) ||
        (view === "fixed" && r.solved && r.wrongCount > 0) ||
        (view === "marked" && r.saved)) &&
      (!why || r.mistake === why) &&
      (!skill || r.skill === skill),
  );
  const count = (f: (r: any) => boolean) => (rows ?? []).filter(f).length;
  return (
    <section className="panel qb-notebook">
      <div className="panel-head">
        <div>
          <h2>{tr("Error notebook")}</h2>
          <p>
            {tr("Every question you missed or marked, in one place. Fix them one by one and watch the list shrink.")}
          </p>
        </div>
        {shown.length > 0 && (
          <button
            className="primary"
            onClick={() =>
              onPractice(
                shown.map((r) => r.id),
                view === "retry" ? tr("Questions to retry") : tr("Error notebook"),
              )
            }
          >
            {tr("Practise these {n}", { n: shown.length })}
          </button>
        )}
      </div>
      <div className="qb-nb-filters">
        <div className="qb-chips" role="group" aria-label={tr("Show")}>
          {(
            [
              ["all", tr("All ({n})", { n: rows?.length ?? 0 })],
              ["retry", tr("To retry ({n})", { n: count((r) => !r.solved && r.wrongCount > 0) })],
              ["fixed", tr("Fixed ({n})", { n: count((r) => r.solved && r.wrongCount > 0) })],
              ["marked", tr("Marked ({n})", { n: count((r) => r.saved) })],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)} aria-pressed={view === k}>
              {l}
            </button>
          ))}
        </div>
        <label>
          {tr("Reason")}
          <select value={why} onChange={(e) => setWhy(e.target.value)}>
            <option value="">{tr("Any")}</option>
            {Object.entries(WHY).map(([k, l]) => (
              <option key={k} value={k}>
                {tr(l)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr("Topic")}
          <select value={skill} onChange={(e) => setSkill(e.target.value)}>
            <option value="">{tr("All topics")}</option>
            {skills.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      {rows === null ? (
        <p className="tp-empty">{tr("Loading…")}</p>
      ) : !shown.length ? (
        <p className="tp-empty">
          {rows.length
            ? tr("Nothing matches these filters.")
            : tr("Your notebook is empty. Questions you miss or mark will appear here.")}
        </p>
      ) : (
        shown.map((r) => (
          <button
            className="qb-nb-row"
            key={r.id}
            onClick={() => onPractice([r.id], tr("Question {n}", { n: r.ordinal }))}
            title={tr("Practise this question")}
          >
            <div>
              <strong>{tr("Question {n}", { n: r.ordinal })}</strong>
              <small>
                {r.skill} · {r.difficulty || "—"}
              </small>
            </div>
            <span className="qb-nb-tags">
              {r.solved ? <i className="ok">{tr("Fixed")}</i> : <i className="bad">{tr("To retry")}</i>}
              {r.saved && <i className="mark">{tr("Marked")}</i>}
              {r.mistake && <i>{tr(WHY[r.mistake])}</i>}
            </span>
            <small>
              {uiLang() === "EN"
                ? `${r.wrongCount} wrong attempt${r.wrongCount === 1 ? "" : "s"}`
                : tr("Wrong attempts: {n}", { n: r.wrongCount })}
            </small>
          </button>
        ))
      )}
    </section>
  );
}

/** Teacher view: one student's Question Bank statistics (used in the student report). */
export function StudentQBStats({ token, email }: { token: string; email: string }) {
  const [data, setData] = useState<any | null | false>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const list = await (await fetch(`${API}/qb/students`, { headers: auth(token) })).json();
        const me = list.find((s: any) => s.email.toLowerCase() === email.toLowerCase());
        if (!me) {
          if (live) setData(false);
          return;
        }
        const r = await fetch(`${API}/qb/students/${me.userId}/stats`, { headers: auth(token) });
        if (live) setData(r.ok ? await r.json() : false);
      } catch {
        if (live) setData(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [token, email]);
  if (data === null)
    return (
      <section className="panel sp-panel">
        <div className="panel-head">
          <div>
            <h2>Question Bank practice</h2>
          </div>
        </div>
        <p className="sp-empty">Loading…</p>
      </section>
    );
  if (data === false || !data.attempted)
    return (
      <section className="panel sp-panel">
        <div className="panel-head">
          <div>
            <h2>Question Bank practice</h2>
            <p>Per-topic accuracy, time and recent mistakes</p>
          </div>
        </div>
        <p className="sp-empty">
          {data === false ? "Could not load practice data." : "This student hasn’t practiced yet."}
        </p>
      </section>
    );
  const c = data.confidence || {};
  const rows = (data.skills || [])
    .filter((s: any) => s.attempted > 0)
    .sort((a: any, b: any) => a.firstTryCorrect / a.attempted - b.firstTryCorrect / b.attempted);
  return (
    <section className="panel sp-panel">
      <div className="panel-head">
        <div>
          <h2>Question Bank practice</h2>
          <p>Last active {data.lastActivity ? new Date(data.lastActivity).toLocaleDateString() : "never"}</p>
        </div>
      </div>
      <div className="qb-mini">
        <div>
          <b>{data.attempted}</b>
          <small>questions tried</small>
        </div>
        <div>
          <b>{pct(data.firstTryCorrect, data.attempted)}%</b>
          <small>first-try accuracy</small>
        </div>
        <div>
          <b>{data.solved}</b>
          <small>solved</small>
        </div>
        <div>
          <b>{fmtLong(data.seconds)}</b>
          <small>practice time</small>
        </div>
        <div>
          <b>{data.avgAttemptsPerQuestion ? data.avgAttemptsPerQuestion.toFixed(1) : "–"}</b>
          <small>attempts per question</small>
        </div>
      </div>
      <h3 className="qb-h3">
        Accuracy by topic <small>(weakest first)</small>
      </h3>
      {rows.map((s: any) => (
        <div className="bb-domain" key={s.skill}>
          <span>{s.skill}</span>
          <div className="tp-bar">
            <i style={{ width: `${pct(s.firstTryCorrect, s.attempted)}%` }} />
          </div>
          <b>
            {pct(s.firstTryCorrect, s.attempted)}% · {fmt(Math.round(s.seconds / Math.max(1, s.attempted)))}/q
          </b>
        </div>
      ))}
      <h3 className="qb-h3">
        Confidence <small>(first attempt)</small>
      </h3>
      <div className="qb-conf">
        <div>
          <b>{c.sureRight ?? 0}</b>
          <small>Sure and right</small>
        </div>
        <div className="bad">
          <b>{c.sureWrong ?? 0}</b>
          <small>Sure but wrong</small>
        </div>
        <div>
          <b>{c.unsureRight ?? 0}</b>
          <small>Unsure, lucky right</small>
        </div>
        <div>
          <b>{c.unsureWrong ?? 0}</b>
          <small>Unsure and wrong</small>
        </div>
      </div>
      {data.mistakes && Object.values<number>(data.mistakes).some((v) => v > 0) && (
        <>
          <h3 className="qb-h3">Why mistakes happen</h3>
          <div className="qb-why">
            {(
              [
                ["CONCEPT", "Didn’t know the concept"],
                ["SLIP", "Knew it, slipped"],
                ["MISREAD", "Misread the question"],
                ["TIME", "Ran out of time"],
              ] as const
            ).map(([k, l]) => (
              <div key={k}>
                <b>{data.mistakes[k] ?? 0}</b>
                <small>{l}</small>
              </div>
            ))}
          </div>
        </>
      )}
      {data.recentWrong?.length > 0 && (
        <>
          <h3 className="qb-h3">Recent mistakes</h3>
          {data.recentWrong.map((w: any, i: number) => (
            <div className="sp-row qb-wr" key={i}>
              <div>
                <strong>Question {w.ordinal}</strong>
                <small>{w.skill}</small>
              </div>
              <span>{w.difficulty || "—"}</span>
              <span>Answered “{w.answer}”</span>
              <small>
                attempt {w.attempt} · {new Date(w.at).toLocaleString()}
              </small>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
