"use client";
// Every stylesheet is imported here, in this order, so that loading screens later cannot change which rule wins.
// app-glass.css stays last: it layers the Charcoal Glass look over the shell and page styles above.
import "./account/account.css";
import "./tests/tests.css";
import "./qbank/qbank.css";
import "./shared/qcontent.css";
import "./practice/practice.css";
import "./practice/leaderboard.css";
import "./books/books.css";
import "./recordings/recordings.css";
import "./landing/landing.css";
import "./fonts.css";
import "./tokens.css";
import "./landing/home.css";
import "./auth/login.css";
import "./messages/chat.css";
import "./shared/calendar.css";
import "./assignments/assignments.css";
import "./finance/finance.css";
import "./overview/overview.css";
import "./attendance/attendance.css";
import "./home/home.css";
import "./shell/shell.css";
import "./app-glass.css";
import { resetSessionKey } from "./shared/http";
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { API } from "./config";
import Landing from "./landing/Landing";
import Login from "./auth/Login";
import screen from "./shared/screen";
import Logo from "./brand/Logo";
import ProfileMenu from "./shell/ProfileMenu";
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
const AccountPage = screen(() => import("./account/AccountPage"));
const People = screen(() => import("./people/PeopleApp"));
const Chat = screen(() => import("./messages/Chat"));
const HomeworkApp = screen(() => import("./assignments/Assignments"));
const FinancePage = screen(() => import("./finance/Finance"));
const OverviewPage = screen(() => import("./overview/Overview"));
const AttendancePage = screen(() => import("./attendance/Attendance"));
const CompleteProfile = screen(() => import("./account/CompleteProfile"));
const StudentHome = screen(() => import("./home/Home").then((m) => ({ default: m.StudentHome })));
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
    [notices, setNotices] = useState(false),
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
        /another device/i.test(why)
          ? why + " Log in again to continue here."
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
  function goHome() {
    setPublicPage(true);
    setNotices(false);
  }
  if (publicPage)
    return (
      <>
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
  const badge = (v: string) =>
    v === "inbox" && unread > 0 ? (
      <b className="nav-badge" aria-label={`${unread} unread`}>
        {unread > 9 ? "9+" : unread}
      </b>
    ) : null;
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
  const icons: any = {
    finance: "◐",
    people: "☺",
    inbox: "✉",
    home: "⌂",
    overview: "▦",
    students: "◉",
    groups: "◎",
    files: "⌁",
    messages: "✦",
    attendance: "✓",
    assignments: "▱",
    qbank: "◇",
    practice: "◔",
    books: "▤",
    recordings: "▶",
  };
  // Where a notification takes you. Submissions go to Assignments, access requests to the Question Bank, everything else about a student to People.
  function openNotification(n: Notification) {
    setNotices(false);
    if (n.type === "ACCESS") goTo("qbank", { tab: data?.user.roles.includes("STUDENT") ? "practice" : "requests" });
    else if (n.type === "SUBMISSION") goTo("assignments");
    else if (n.targetId) goTo("people", { id: Number(n.targetId) });
  }
  const views = (
    <>
      <Suspense fallback={<div className="empty">Loading…</div>}>
        {view === "home" &&
          (studentOnly ? (
            <StudentHome token={token} name={data.user.name} go={goTo} testsOnly={data.testsOnly} />
          ) : (
            <OverviewPage token={token} user={data.user} go={goTo} />
          ))}
        {view === "account" && (
          <AccountPage
            token={token}
            go={goTo}
            testsOnly={data.testsOnly}
            onChanged={() => {
              load();
              refreshMe();
            }}
          />
        )}
        {view === "people" && !studentOnly && (
          <People token={token} user={data.user} go={goTo} openReq={deep?.view === "people" ? deep : null} />
        )}
        {view === "inbox" && (
          <Chat
            token={token}
            user={data.user}
            withId={deep?.view === "inbox" ? deep.id : undefined}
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
          <HomeworkApp token={token} user={data.user} go={goTo} auto={deep?.view === "assignments" ? deep : null} />
        )}{" "}
        {view === "qbank" && (
          <QBank
            token={token}
            user={data.user}
            auto={deep?.view === "qbank" ? deep : null}
            onAuto={() => setDeep(null)}
          />
        )}
        {view === "practice" && (
          <Practice
            token={token}
            user={data.user}
            auto={deep?.view === "practice" ? deep : null}
            onAuto={() => setDeep(null)}
          />
        )}
        {view === "books" && (
          <Books
            token={token}
            user={data.user}
            autoOpen={deep?.view === "books" ? deep.id : undefined}
            onOpened={() => setDeep(null)}
          />
        )}
        {view === "recordings" && <Recordings token={token} user={data.user} />}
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
  const mobileNav = (
    <nav className="mobile-nav" aria-label="Main navigation">
      {visibleNav.map(([v, label]) => (
        <button
          className={view === v || (v === "students" && view === "student") ? "active" : ""}
          key={v}
          onClick={() => goTo(v)}
        >
          <span>{icons[v]}</span>
          <small>{label}</small>
          {badge(v)}
        </button>
      ))}
    </nav>
  );
  // a button, not a #main link: the address after # belongs to the screen router
  const skip = (
    <button className="skip-link" onClick={() => document.getElementById("main")?.focus()}>
      Skip to content
    </button>
  );
  if (studentOnly)
    return (
      <div className="stu-shell">
        {skip}
        <header className="stu-top">
          <button className="stu-logo" onClick={() => goTo("home")} aria-label="Home">
            <Logo compact />
          </button>
          <nav className="stu-nav" aria-label="Main navigation">
            {visibleNav.map(([v, label]) => (
              <button className={view === v ? "active" : ""} key={v} onClick={() => goTo(v)}>
                {label}
                {badge(v)}
              </button>
            ))}
          </nav>
          <div className="stu-right">
            <ProfileMenu
              name={data.user.name}
              role={roleLabel}
              onAccount={() => goTo("account")}
              onWebsite={goHome}
              onLogout={logout}
            />
          </div>
        </header>
        <main className="stu-main" id="main" tabIndex={-1}>
          {views}
        </main>
        {mobileNav}
      </div>
    );
  return (
    <main className="app-shell">
      {skip}
      <aside className="sidebar">
        <button className="brand" onClick={() => goTo("home")} aria-label="Home">
          <Logo />
        </button>
        <nav>
          <p className="nav-label">WORKSPACE</p>
          {visibleNav.map(([v, label]) => (
            <Fragment key={v}>
              <button
                className={`nav-item ${view === v ? "active" : ""}`}
                title={label}
                aria-label={label}
                onClick={() => goTo(v)}
              >
                <span>{icons[v]}</span>
                {label}
                {badge(v)}
              </button>
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <ProfileMenu
            name={data.user.name}
            role={roleLabel}
            onAccount={() => goTo("account")}
            onWebsite={goHome}
            onLogout={logout}
            placement="up"
          />
        </div>
      </aside>
      {mobileNav}
      <section className="workspace" id="main" tabIndex={-1}>
        <header className="topbar">
          <button className="mobile-brand" onClick={() => goTo("home")}>
            <Logo compact />
          </button>
          <div className="top-actions">
            <button className="icon-btn" onClick={() => setNotices(!notices)} aria-label={t.notifications}>
              ♢{data.notifications.some((n) => !n.read) && <span />}
            </button>
            {/* The sidebar (and its profile menu) is hidden on phones, so staff get the menu here */}
            <span className="top-pm">
              <ProfileMenu
                name={data.user.name}
                role={roleLabel}
                onAccount={() => goTo("account")}
                onWebsite={goHome}
                onLogout={logout}
              />
            </span>
          </div>
          {notices && (
            <NotificationPanel
              items={data.notifications}
              token={token}
              reload={() => load()}
              close={() => setNotices(false)}
              open={openNotification}
            />
          )}
        </header>
        {views}
      </section>
    </main>
  );
}
function NotificationPanel({ items, token, reload, close, open }: any) {
  async function read() {
    await post("/notifications/read", {}, token);
    await reload();
    close();
  }
  async function choose(n: Notification) {
    if (!n.read) {
      await post(`/notifications/${n.id}/read`, {}, token);
      await reload();
    }
    open(n);
  }
  const unread = items.filter((n: any) => !n.read).length;
  return (
    <aside className="notification-panel">
      <div className="notification-head">
        <span>
          <h3>Notifications</h3>
          <small>{unread ? `${unread} unread` : "You're all caught up"}</small>
        </span>
        <button onClick={close} aria-label="Close notifications">
          ×
        </button>
      </div>
      <div className="notification-list">
        {items.map((n: Notification) => (
          <button className={`notification-item ${n.read ? "" : "unread"}`} onClick={() => choose(n)} key={n.id}>
            <i />
            <span>
              <b>{n.body}</b>
              <small>
                {n.type === "ACCESS"
                  ? "Open"
                  : n.type === "SUBMISSION"
                    ? "Open conversation"
                    : n.type === "INVITED"
                      ? "Open student report"
                      : "Open payment report"}{" "}
                →
              </small>
            </span>
          </button>
        ))}
        {!items.length && <Empty text="No notifications" />}
      </div>
      {items.length > 0 && (
        <div className="notification-footer">
          <button className="secondary" disabled={!unread} onClick={read}>
            {unread ? "Mark all as read" : "All notifications read"}
          </button>
        </div>
      )}
    </aside>
  );
}
function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}
async function post(path: string, body: any, token: string) {
  const r = await fetch(API + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(await r.text());
  return r.json();
}
