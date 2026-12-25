"use client";
// Every stylesheet is imported here, in this order, so that loading screens later cannot change which rule wins.
import "./account/account.css";
import "./staff/assess.css";
import "./tests/tests.css";
import "./qbank/qbank.css";
import "./shared/qcontent.css";
import "./qbank/qbank-student.css";
import "./practice/practice.css";
import "./practice/practice-student.css";
import "./practice/leaderboard.css";
import "./practice/score-view.css";
import "./books/books.css";
import "./shared/learning-student.css";
import "./staff/resources.css";
import "./recordings/recordings.css";
import "./landing/landing.css";
import "./fonts.css";
import "./tokens.css";
import "./landing/home.css";
import "./motion.css";
import "./auth/login.css";
import "./shell/glass.css";
import "./shell/student.css";
import "./shared/student-extras.css";
import "./staff/staff.css";
import "./attendance/payments.css";
import "./account/account-staff.css";
import "./people/people.css";
import "./messages/chat.css";
import "./messages/chat-staff.css";
import "./assignments/assignments.css";
import "./shared/calendar.css";
import "./finance/finance.css";
import "./overview/overview.css";
import "./attendance/attendance.css";
import "./home/dashboard.css";
import "./shared/ui.css";
import "./shell/shell.css";
import "./app-glass.css";
import { setUiLang } from "./shared/ui-text";
import { resetSessionKey } from "./shared/http";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { API } from "./config";
import Landing from "./landing/Landing";
import Login from "./auth/Login";
import screen from "./shared/screen";
import { langOf } from "./shell/student-copy";
import InstallHint from "./shell/InstallHint";
import { ChatToasts, chatState, openRoomEvent, useChatAlerts } from "./messages/alerts";
import { api, type Person } from "./account/lib";
import { resyncPush, registerWorker } from "./shared/push";
import { isOwnBack } from "./shared/useBackLayer";
// The signed-in screens are downloaded only when someone opens them, so the home page stays small.
const QBank = screen(() => import("./qbank/QBankApp"));
const Practice = screen(() => import("./practice/PracticeApp"));
const Books = screen(() => import("./books/BooksApp"));
const Recordings = screen(() => import("./recordings/RecordingsApp"));
const StudentShell = screen(() => import("./shell/StudentShell"));
const StaffShell = screen(() => import("./staff/StaffShell"));
const AccountPage = screen(() => import("./account/AccountPage"));
const People = screen(() => import("./people/PeopleApp"));
const Chat = screen(() => import("./messages/Chat"));
const HomeworkApp = screen(() => import("./assignments/Assignments"));
const FinancePage = screen(() => import("./finance/Finance"));
const OverviewPage = screen(() => import("./overview/Overview"));
const AttendancePage = screen(() => import("./attendance/Attendance"));
const CompleteProfile = screen(() => import("./account/CompleteProfile"));
const StudentDashboard = screen(() => import("./home/StudentDashboard").then((m) => ({ default: m.StudentDashboard })));
type User = {
  id: number;
  name: string;
  email: string;
  roles: string[];
  language: string;
};
type Student = {
  id: number;
  name: string;
  email: string;
  group: string;
  teacher: string;
  schedule: string;
  price?: number;
  count: number;
  target: number;
  status: "ACTIVE" | "PASSIVE";
  startDate: string;
  endDate?: string;
  finalScore?: string;
  phone?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  archiveNotes?: string;
};
type Group = {
  id: number;
  name: string;
  schedule: string;
  room: string;
  teacher: string;
};
type Message = {
  id: number;
  conversation: string;
  sender: string;
  body: string;
  fileId?: number;
  fileName?: string;
  sentAt: string;
};
type Notification = {
  id: number;
  body: string;
  type: "INVITED" | "SUBMISSION" | "PAYMENT_THRESHOLD" | "ACCESS";
  targetId?: number;
  targetRef?: string;
  read: boolean;
  createdAt: string;
};
type Boot = {
  testsOnly?: boolean;
  user: User;
  students: Student[];
  groups: Group[];
  chats: any[];
  messages: Message[];
  notifications: Notification[];
  assignments: any[];
  files: any[];
  attendance: any[];
  payments: any[];
  stats: any;
};
type View =
  | "home"
  | "overview"
  | "students"
  | "student"
  | "groups"
  | "files"
  | "messages"
  | "attendance"
  | "assignments"
  | "finance"
  | "qbank"
  | "practice"
  | "books"
  | "recordings"
  | "people"
  | "inbox"
  | "account";
const VIEWS = [
  "home",
  "qbank",
  "practice",
  "books",
  "recordings",
  "assignments",
  "people",
  "attendance",
  "finance",
  "inbox",
  "account",
];
const hashView = () => location.hash.replace(/^#\/?/, "").split("/")[0];
const words: any = {
  EN: {
    home: "Home",
    about: "About us",
    tutors: "Our tutors",
    contact: "Contact",
    login: "Log in",
    headline: "Learning continues beyond the classroom.",
    sub: "One calm place for tutoring, homework, files, feedback and progress.",
    start: "Open workspace",
    overview: "Overview",
    students: "Students",
    groups: "Groups",
    messages: "Messages",
    attendance: "Attendance",
    assignments: "Assignments",
    tests: "Tests",
    save: "Save",
    notifications: "Notifications",
    logout: "Log out",
  },
  HY: {
    home: "Գլխավոր",
    about: "Մեր մասին",
    tutors: "Դասավանդողներ",
    contact: "Կապ",
    login: "Մուտք",
    headline: "Ուսուցումը շարունակվում է դասասենյակից դուրս։",
    sub: "Միասնական հարթակ դասերի, տնային աշխատանքի, ֆայլերի և առաջընթացի համար։",
    start: "Բացել աշխատանքային էջը",
    overview: "Ամփոփում",
    students: "Աշակերտներ",
    groups: "Խմբեր",
    messages: "Հաղորդագրություններ",
    attendance: "Հաճախումներ",
    assignments: "Առաջադրանքներ",
    tests: "Թեստեր",
    save: "Պահպանել",
    notifications: "Ծանուցումներ",
    logout: "Դուրս գալ",
  },
  RU: {
    home: "Главная",
    about: "О нас",
    tutors: "Преподаватели",
    contact: "Контакты",
    login: "Войти",
    headline: "Обучение продолжается за пределами класса.",
    sub: "Единое пространство для занятий, домашних заданий, файлов и прогресса.",
    start: "Открыть кабинет",
    overview: "Обзор",
    students: "Ученики",
    groups: "Группы",
    messages: "Сообщения",
    attendance: "Посещаемость",
    assignments: "Задания",
    tests: "Тесты",
    save: "Сохранить",
    notifications: "Уведомления",
    logout: "Выйти",
  },
};
export default function Home() {
  const [lang, setLang] = useState("EN"),
    [publicPage, setPublicPage] = useState(true),
    [login, setLogin] = useState(false),
    [token, setToken] = useState(""),
    [data, setData] = useState<Boot | null>(null),
    [view, setView] = useState<View>("home"),
    [deep, setDeep] = useState<{
      view: string;
      id?: number;
      skills?: string[];
      status?: string[];
      tab?: string;
    } | null>(null);
  const t = words[lang];
  const [unread, setUnread] = useState(0),
    [meInfo, setMeInfo] = useState<Person | null>(null);
  const [sessionMsg, setSessionMsg] = useState("");
  // Any API call answered with 401 means the session ended (for example the server restarted): return to login with a clear message.
  useEffect(() => {
    const orig = window.fetch;
    window.fetch = async (...a: Parameters<typeof fetch>) => {
      const r = await orig(...a);
      const url = typeof a[0] === "string" ? a[0] : a[0] instanceof Request ? a[0].url : String(a[0]);
      if (r.status === 401 && url.startsWith(API) && !/\/(auth\/login|acc\/activate|acc\/password)/.test(url)) {
        let msg = "";
        try {
          msg = (await r.clone().json()).message || "";
        } catch {
          /* no body */
        }
        window.dispatchEvent(new CustomEvent("session-expired", { detail: msg }));
      }
      return r;
    };
    const h = (e: Event) => {
      const why = String((e as CustomEvent).detail || "");
      setData(null);
      setToken("");
      setMeInfo(null);
      setPublicPage(false);
      setSessionMsg(
        /another device|այլ սարքում|другом устройстве/i.test(why) // the message arrives in the page's language
          ? "You were signed out because your account was opened on another device. Log in again to continue here."
          : "Your session ended. Please log in again.",
      );
    };
    window.addEventListener("session-expired", h);
    return () => {
      window.fetch = orig;
      window.removeEventListener("session-expired", h);
    };
  }, []);
  const refreshUnread = useCallback(() => {
    if (!token || data?.testsOnly) return;
    api<{ count: number }>(token, "/chat/unread")
      .then((r) => setUnread(r.count))
      .catch(() => {});
  }, [token, data?.testsOnly]);
  useEffect(() => {
    if (!data || data.testsOnly) return;
    refreshUnread();
    const i = setInterval(refreshUnread, 8000);
    return () => clearInterval(i);
  }, [data?.user.id, refreshUnread]); // eslint-disable-line react-hooks/exhaustive-deps
  const { toasts, dismiss } = useChatAlerts(token, !!data && !data.testsOnly, unread, refreshUnread);
  // Phone push: keep this device registered, and open the right chat when a notification is tapped
  // (either the page was opened with ?room=ID, or the open app is told by the service worker).
  const goToRef = useRef<(v: string) => void>(() => {});
  useEffect(() => {
    if (!data || !token) return;
    registerWorker();
    resyncPush(token);
    const openRoom = (id: number) => {
      if (!id) return;
      chatState.pendingRoom = id;
      goToRef.current("inbox");
      setTimeout(() => window.dispatchEvent(new CustomEvent(openRoomEvent, { detail: id })), 50);
    };
    const fromUrl = (u: string) => {
      try {
        const room = Number(new URL(u, location.origin).searchParams.get("room"));
        if (room) openRoom(room);
      } catch {
        /* ignore */
      }
    };
    if (new URLSearchParams(location.search).get("room")) {
      fromUrl(location.href);
      history.replaceState(null, "", location.pathname);
    }
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "open-url") fromUrl(String(e.data.url));
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, [data?.user.id, token]); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshMe = useCallback(() => {
    if (token)
      api<Person>(token, "/acc/me")
        .then(setMeInfo)
        .catch(() => {});
  }, [token]);
  useEffect(() => {
    if (data) refreshMe();
  }, [data?.user.id, refreshMe]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data) return;
    const h = hashView(),
      v = VIEWS.includes(h) ? h : "home";
    setView(v as View);
    // keep what a screen put after its name (for example #/practice/results/12)
    const rest = v === h ? location.hash.replace(/^#\/?[^/]*/, "") : "";
    history.replaceState({ v }, "", `#/${v}${rest}`);
  }, [data?.user.id]);
  // The browser/phone Back and Forward buttons move between the screens you opened.
  const allowedRef = useRef<(v: string) => boolean>(() => true);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (isOwnBack()) return;
      const h = hashView();
      if (!VIEWS.includes(h) || !allowedRef.current(h)) return;
      setView(h as View);
      setDeep(e.state?.arg ? { view: h, ...e.state.arg } : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  async function load() {
    const r = await fetch(`${API}/bootstrap`);
    if (!r.ok) throw Error();
    setData(await r.json());
  }
  // The Armenian and Russian home pages send visitors here to log in: /?login=1&lang=HY opens the login dialog in that language.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const lg = q.get("lang");
    if (lg === "EN" || lg === "HY" || lg === "RU") setLang(lg);
    if (q.get("login") === "1") setLogin(true);
    if (lg || q.has("login")) {
      q.delete("lang");
      q.delete("login");
      const rest = q.toString();
      history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
    }
  }, []);
  // The cookie is the session: ask the server whether we are still signed in.
  // /auth/session always answers 200, so visitors who are not signed in cause no error and no flash.
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    // If the server is slow, show the Log in button after a few seconds instead of hiding it for good.
    const giveUp = setTimeout(() => setChecking(false), 6000);
    fetch(`${API}/auth/session`)
      .then((r) => (r.ok ? r.json() : { signedIn: false }))
      .then((s) => (s.signedIn ? fetch(`${API}/bootstrap`).then((r) => (r.ok ? r.json() : Promise.reject())) : null))
      .then((d) => {
        // Someone who only took the free website test has no workspace: they see the public home page.
        if (d && !d.user?.roles?.includes("TRIAL")) {
          setToken("session");
          setData(d);
          setPublicPage(false); // a reload keeps you inside the workspace
        }
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(giveUp);
        setChecking(false);
      });
    return () => clearTimeout(giveUp);
  }, []);
  // The reload splash (see shell/student.css) hides the public page while a signed-in reload is being checked. Lift it as soon as
  // the check is over, whichever page then shows.
  useEffect(() => {
    if (!publicPage || !checking) document.documentElement.removeAttribute("data-resume");
  }, [publicPage, checking]);
  function goHome() {
    setPublicPage(true);
  }
  if (publicPage) setUiLang(lang);
  else if (data) setUiLang(data.user.roles.includes("STUDENT") ? langOf(data.user.language) : "EN");
  if (publicPage)
    return (
      <>
        {/* Runs while the page is parsed, before first paint: an address like /#/home means a signed-in reload, so the public page stays hidden until the session check ends. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `if(location.hash.indexOf("#/")===0)document.documentElement.setAttribute("data-resume","1")`,
          }}
        />
        <Landing
          checking={checking}
          lang={lang}
          setLang={setLang}
          user={data?.user}
          open={() => (data ? setPublicPage(false) : setLogin(true))}
        />
        {login && (
          <Login
            close={() => setLogin(false)}
            done={(tok, d) => {
              setToken(tok);
              setData(d);
              setLogin(false);
              setPublicPage(false);
            }}
          />
        )}
      </>
    );
  if (!data)
    return (
      <Login
        notice={sessionMsg}
        done={(tok, d) => {
          setToken(tok);
          setData(d);
          setSessionMsg("");
        }}
      />
    );
  const nav: [View, string][] = [
    ["home", "Home"],
    ["qbank", "Question Bank"],
    ["practice", "Practice Tests"],
    ["books", "Books"],
    ["recordings", "Recordings"],
    ["assignments", "Assignments"],
    ["people", data.user.roles.includes("ADMIN") ? "People" : "My students"],
    ["attendance", t.attendance],
    ["finance", "Finance"],
    ["inbox", "Messages"],
  ];
  const studentOnly = data.user.roles.includes("STUDENT");
  const unavailable = (v: string) =>
    data.testsOnly && ["books", "recordings", "assignments", "attendance", "finance", "inbox"].includes(v);
  const visibleNav = nav.filter(
    ([v]) =>
      !unavailable(v) &&
      (!studentOnly || ["home", "qbank", "practice", "books", "recordings", "assignments", "inbox"].includes(v)),
  );
  allowedRef.current = (v) => v === "account" || visibleNav.some(([x]) => x === v);
  const roleLabel = data.user.roles.includes("ADMIN") ? "Admin" : studentOnly ? "Student" : "Teacher";
  const logout = () => {
    fetch(`${API}/auth/logout`, { method: "POST" }).catch(() => {});
    resetSessionKey();
    setData(null);
    setToken("");
    setPublicPage(true);
    setView("home");
    history.replaceState(null, "", location.pathname);
  };
  if (meInfo && !meInfo.profileComplete)
    return (
      <Suspense fallback={null}>
        <CompleteProfile
          token={token}
          me={meInfo}
          onDone={() => {
            load();
            refreshMe();
          }}
          onLogout={logout}
        />
      </Suspense>
    );
  const goTo = (v: string, arg?: { id?: number; skills?: string[]; status?: string[]; tab?: string }) => {
    if (v === "overview") v = "home";
    if (unavailable(v)) return;
    if (v !== view || arg) {
      const st = { v, arg };
      // From inside a full-screen screen the new entry replaces its layer instead of stacking on it.
      if (history.state?.__layer) history.replaceState(st, "", `#/${v}`);
      else history.pushState(st, "", `#/${v}`);
    }
    setView(v as View);
    setDeep(arg ? { view: v, ...arg } : null);
  };
  goToRef.current = goTo;
  // Where a notification takes you. Submissions go to Assignments, access requests to the Question Bank, everything else about a student to People.
  function openNotification(n: Notification) {
    if (n.type === "ACCESS") goTo("qbank", { tab: data?.user.roles.includes("STUDENT") ? "practice" : "requests" });
    else if (n.type === "SUBMISSION") goTo("assignments");
    else if (n.targetId) goTo("people", { id: Number(n.targetId) });
  }
  const views = (
    <>
      <Suspense fallback={<div className="empty">Loading…</div>}>
        {view === "home" &&
          (studentOnly ? (
            <StudentDashboard
              token={token}
              name={data.user.name}
              go={goTo}
              testsOnly={data.testsOnly}
              lang={langOf(data.user.language)}
            />
          ) : (
            <OverviewPage token={token} user={data.user} go={goTo} can={(v) => !unavailable(v)} />
          ))}
        {view === "account" && (
          <AccountPage
            token={token}
            go={goTo}
            testsOnly={data.testsOnly}
            lang={studentOnly ? langOf(data.user.language) : undefined}
            onChanged={() => {
              load();
              refreshMe();
            }}
          />
        )}
        {view === "people" && !studentOnly && (
          <People
            token={token}
            user={data.user}
            go={goTo}
            openReq={deep?.view === "people" ? deep : null}
            can={(v) => !unavailable(v)}
          />
        )}
        {view === "inbox" && (
          <Chat
            token={token}
            user={data.user}
            withId={deep?.view === "inbox" ? deep.id : undefined}
            lang={studentOnly ? langOf(data.user.language) : undefined}
            onRead={refreshUnread}
            onOpenBook={(id: number) => goTo("books", { id })}
            onOpenTest={(id: number) => goTo("practice", { id })}
            onOpenResult={(id: number) => goTo("practice", { id, tab: "result" })}
          />
        )}
        {view === "attendance" && !studentOnly && (
          <AttendancePage
            token={token}
            user={data.user}
            go={goTo}
            openReq={deep?.view === "attendance" ? deep : null}
          />
        )}{" "}
        {view === "finance" && !studentOnly && (
          <FinancePage token={token} user={data.user} go={goTo} auto={deep?.view === "finance" ? deep : null} />
        )}{" "}
        {view === "assignments" && (
          <HomeworkApp
            token={token}
            user={data.user}
            go={goTo}
            auto={deep?.view === "assignments" ? deep : null}
            lang={langOf(data.user.language)}
          />
        )}{" "}
        {view === "qbank" && (
          <QBank
            token={token}
            user={data.user}
            auto={deep?.view === "qbank" ? deep : null}
            onAuto={() => setDeep(null)}
            lang={langOf(data.user.language)}
          />
        )}
        {view === "practice" && (
          <Practice
            token={token}
            user={data.user}
            auto={deep?.view === "practice" ? deep : null}
            onAuto={() => setDeep(null)}
            lang={langOf(data.user.language)}
          />
        )}
        {view === "books" && (
          <Books
            token={token}
            user={data.user}
            autoOpen={deep?.view === "books" ? deep.id : undefined}
            onOpened={() => setDeep(null)}
            lang={langOf(data.user.language)}
          />
        )}
        {view === "recordings" && <Recordings token={token} user={data.user} lang={langOf(data.user.language)} />}
      </Suspense>
      <InstallHint />
      <ChatToasts
        toasts={toasts}
        dismiss={dismiss}
        open={(t) => {
          chatState.pendingRoom = t.roomId;
          goTo("inbox");
          setTimeout(() => window.dispatchEvent(new CustomEvent(openRoomEvent, { detail: t.roomId })), 50);
        }}
      />
    </>
  );
  if (studentOnly)
    return (
      <Suspense fallback={null}>
        <StudentShell
          lang={langOf(data.user.language)}
          view={view}
          nav={visibleNav.map(([v]) => v)}
          unread={unread}
          name={data.user.name}
          go={(v) => goTo(v)}
          onWebsite={goHome}
          onLogout={logout}
        >
          {views}
        </StudentShell>
      </Suspense>
    );
  return (
    <Suspense fallback={null}>
      <StaffShell
        items={visibleNav.map(([id, label]) => ({ id, label: id === "home" ? "Overview" : label }))}
        view={view}
        go={(v) => goTo(v)}
        token={token}
        userId={data.user.id}
        name={data.user.name}
        role={roleLabel}
        isAdmin={data.user.roles.includes("ADMIN")}
        unread={unread}
        notifications={data.notifications}
        reload={load}
        openNotification={openNotification}
        onAccount={() => goTo("account")}
        onWebsite={goHome}
        onLogout={logout}
      >
        {views}
      </StaffShell>
    </Suspense>
  );
}
