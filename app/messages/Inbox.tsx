"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ago, Avatar, Err } from "../account/lib";

type Conv = {
  id: number;
  withId: number;
  withName: string;
  withRole: string;
  withStatus: string;
  unread: number;
  lastBody: string;
  lastAt: number;
  lastMine: boolean;
};
type Msg = { id: number; mine: boolean; body: string; sentAt: number };
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dayLabel = (ms: number) => {
  const d = new Date(ms),
    t = new Date();
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const y = new Date();
  y.setDate(t.getDate() - 1);
  return same(d, t) ? "Today" : same(d, y) ? "Yesterday" : d.toLocaleDateString([], { day: "numeric", month: "long" });
};

export default function Inbox({
  token,
  user,
  withId,
  onRead,
}: {
  token: string;
  user: { roles: string[] };
  withId?: number;
  onRead: () => void;
}) {
  const student = user.roles.includes("STUDENT");
  const [convs, setConvs] = useState<Conv[]>([]),
    [loaded, setLoaded] = useState(false),
    [sel, setSel] = useState<number | null>(null),
    [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]),
    [readOnly, setReadOnly] = useState(false),
    [text, setText] = useState(""),
    [err, setErr] = useState(""),
    [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null),
    picked = useRef(false);

  const loadList = useCallback(async () => {
    try {
      setConvs(await api<Conv[]>(token, "/acc/conversations"));
    } catch {
      /* keep the last list */
    }
    setLoaded(true);
  }, [token]);
  const loadThread = useCallback(
    async (id: number) => {
      try {
        const r = await api<{ messages: Msg[]; readOnly: boolean }>(token, `/acc/conversations/${id}/messages`);
        setMsgs((m) =>
          m.length === r.messages.length && m[m.length - 1]?.id === r.messages[r.messages.length - 1]?.id
            ? m
            : r.messages,
        );
        setReadOnly(r.readOnly);
        onRead();
        loadList();
      } catch (e: any) {
        setErr(e.message);
      }
    },
    [token, onRead, loadList],
  );

  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 10000);
    return () => clearInterval(t);
  }, [loadList]);
  // open the requested conversation (deep link) or, on desktop, the most recent one
  useEffect(() => {
    if (picked.current || !convs.length) return;
    const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 861px)").matches;
    const want = withId ? convs.find((c) => c.withId === withId) : undefined;
    if (want) {
      picked.current = true;
      setSel(want.id);
      setOpen(true);
    } else if (wide || convs.length === 1) {
      picked.current = true;
      setSel(convs[0].id);
      setOpen(convs.length === 1);
    }
  }, [convs, withId]);
  useEffect(() => {
    if (sel === null) return;
    setMsgs([]);
    setErr("");
    loadThread(sel);
    const t = setInterval(() => loadThread(sel), 6000);
    return () => clearInterval(t);
  }, [sel, loadThread]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length, sel]);

  const cur = convs.find((c) => c.id === sel) ?? null;
  async function send() {
    if (!cur || !text.trim() || sending) return;
    setSending(true);
    setErr("");
    try {
      const r = await api<{ messages: Msg[] }>(token, `/acc/conversations/${cur.id}/messages`, "POST", {
        body: text.trim(),
      });
      setMsgs(r.messages);
      setText("");
      loadList();
    } catch (e: any) {
      setErr(e.message);
    }
    setSending(false);
  }

  let lastDay = "";
  return (
    <div className={`page ac-page ${open ? "tm" : ""}`}>
      <div className="page-title">
        <div>
          <h1>Messages</h1>
          <p>
            {student
              ? "A private line to your teachers. Ask about a question, a test, or your schedule."
              : "One private conversation for each of your students."}
          </p>
        </div>
      </div>
      <div className={`ac-inbox ${open ? "thread-open" : ""}`}>
        <div className="ac-convs" role="list">
          {convs.map((c) => (
            <button
              key={c.id}
              role="listitem"
              className={`ac-conv ${c.id === sel ? "on" : ""}`}
              onClick={() => {
                setSel(c.id);
                setOpen(true);
              }}
            >
              <Avatar name={c.withName} size={42} />
              <span className="grow">
                <b>
                  <span>{c.withName}</span>
                  {c.lastAt > 0 && <time>{ago(c.lastAt)}</time>}
                </b>
                <p>
                  {c.lastBody
                    ? `${c.lastMine ? "You: " : ""}${c.lastBody}`
                    : c.withStatus === "ACTIVE"
                      ? "No messages yet"
                      : "Inactive"}
                </p>
              </span>
              {c.unread > 0 && (
                <span className="ac-dot" aria-label={`${c.unread} unread`}>
                  {c.unread}
                </span>
              )}
            </button>
          ))}
          {loaded && !convs.length && (
            <div className="ac-nobody">
              <div>
                <b>{student ? "No teacher connected yet" : "No students yet"}</b>
                {student
                  ? "Your administrator will connect you with your teacher. Your conversation will appear here."
                  : "Students attached to you by an admin will appear here."}
              </div>
            </div>
          )}
        </div>
        <div className="ac-thread">
          {!cur ? (
            <div className="ac-nobody">
              <div>
                <b>Select a conversation</b>Pick a name on the left to read and reply.
              </div>
            </div>
          ) : (
            <>
              <div className="ac-thead">
                <button className="ac-back-btn" onClick={() => setOpen(false)} aria-label="Back to conversations">
                  ‹
                </button>
                <Avatar name={cur.withName} size={40} />
                <div>
                  <b>{cur.withName}</b>
                  <small>
                    {cur.withRole}
                    {cur.withStatus !== "ACTIVE" ? " · inactive" : ""}
                  </small>
                </div>
              </div>
              <div className="ac-msgs" aria-live="polite">
                {!msgs.length && (
                  <div className="ac-nobody">
                    <div>
                      <b>Say hello 👋</b>Your messages here are private between you and {cur.withName.split(" ")[0]}.
                    </div>
                  </div>
                )}
                {msgs.map((m) => {
                  const d = dayLabel(m.sentAt),
                    head = d !== lastDay;
                  lastDay = d;
                  return (
                    <div key={m.id} style={{ display: "contents" }}>
                      {head && <div className="ac-day">{d}</div>}
                      <div className={`ac-msg ${m.mine ? "mine" : ""}`}>
                        {m.body}
                        <time>{clock(m.sentAt)}</time>
                      </div>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>
              {readOnly ? (
                <div className="ac-ro">This conversation is read-only because an account is inactive.</div>
              ) : (
                <div>
                  {err && (
                    <div style={{ padding: "8px 16px 0" }}>
                      <Err msg={err} />
                    </div>
                  )}
                  <div className="ac-compose">
                    <textarea
                      rows={1}
                      value={text}
                      placeholder={`Message ${cur.withName.split(" ")[0]}…`}
                      aria-label="Write a message"
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          send();
                        }
                      }}
                      maxLength={4000}
                    />
                    <button className="primary" onClick={send} disabled={!text.trim() || sending}>
                      Send
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
