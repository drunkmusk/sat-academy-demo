"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Avatar, Err, Field, Modal, type Person } from "../account/lib";

export type Group = {
  id: number;
  name: string;
  ownerId: number;
  ownerName: string;
  members: { id: number; name: string; active: boolean }[];
  count: number;
  canEdit: boolean;
};

/** Group management inside People: create a group, choose its students, rename, delete, and start an assignment for it. */
export default function GroupsPanel({
  token,
  isAdmin,
  students,
  flash,
  onAssign,
}: {
  token: string;
  isAdmin: boolean;
  students: Person[];
  flash: (m: string) => void;
  onAssign: (groupId: number) => void;
}) {
  const [groups, setGroups] = useState<Group[] | null>(null),
    [err, setErr] = useState(""),
    [edit, setEdit] = useState<Group | "new" | null>(null);
  const load = useCallback(async () => {
    try {
      setGroups(await api<Group[]>(token, "/grp"));
      setErr("");
    } catch (e: any) {
      setErr(e.message);
      setGroups([]);
    }
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="gp">
      <div className="gp-head">
        <p className="ac-muted" style={{ margin: 0 }}>
          Put students in a group once, then message them or give them homework together. A student can be in several
          groups.
        </p>
        <button className="primary" onClick={() => setEdit("new")}>
          ＋ New group
        </button>
      </div>
      <Err msg={err} />
      {groups === null && <div className="ac-empty">Loading…</div>}
      {groups && !groups.length && !err && (
        <div className="ac-empty">
          <b>No groups yet</b>Create one, for example “Saturday class”, and choose its students.
        </div>
      )}
      <div className="gp-grid">
        {groups?.map((g) => (
          <article className="gp-card" key={g.id}>
            <header>
              <b>{g.name}</b>
              <span className="gp-count">
                {g.count} student{g.count === 1 ? "" : "s"}
              </span>
            </header>
            {isAdmin && <small className="ac-muted">Owner: {g.ownerName}</small>}
            <div className="gp-members">
              {g.members.slice(0, 6).map((m) => (
                <span key={m.id} title={m.name} className={m.active ? "" : "off"}>
                  <Avatar name={m.name} size={30} />
                </span>
              ))}
              {g.count > 6 && <span className="gp-more">+{g.count - 6}</span>}
              {!g.count && <em className="ac-muted">No students yet</em>}
            </div>
            <footer>
              <button className="secondary" onClick={() => onAssign(g.id)} disabled={!g.count}>
                Assign work
              </button>
              {g.canEdit && (
                <button className="secondary" onClick={() => setEdit(g)}>
                  Edit
                </button>
              )}
            </footer>
          </article>
        ))}
      </div>
      {edit && (
        <Editor
          token={token}
          group={edit === "new" ? null : edit}
          students={students}
          onClose={() => setEdit(null)}
          onSaved={(m) => {
            setEdit(null);
            flash(m);
            load();
          }}
        />
      )}
    </div>
  );
}

function Editor({
  token,
  group,
  students,
  onClose,
  onSaved,
}: {
  token: string;
  group: Group | null;
  students: Person[];
  onClose: () => void;
  onSaved: (m: string) => void;
}) {
  const [name, setName] = useState(group?.name ?? ""),
    [sel, setSel] = useState<number[]>(group?.members.filter((m) => m.active).map((m) => m.id) ?? []),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [sure, setSure] = useState(false);
  const list = students.filter(
    (s) => !q.trim() || `${s.name} ${s.email}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const toggle = (id: number) => setSel((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api(token, group ? `/grp/${group.id}` : "/grp", group ? "PUT" : "POST", { name, memberIds: sel });
      onSaved(group ? "Group saved" : "Group created");
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api(token, `/grp/${group!.id}`, "DELETE");
      onSaved("Group deleted");
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={group ? "Edit group" : "New group"} onClose={onClose} busy={busy}>
      <Field label="Group name">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Saturday class"
          maxLength={80}
          autoFocus
        />
      </Field>
      <Field label={`Students (${sel.length} selected)`}>
        <div>
          <input
            className="gp-search"
            type="search"
            placeholder="Search students"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search students"
          />
          <div className="ac-picker" style={{ background: "#fff", maxHeight: 280 }}>
            {list.map((s) => (
              <label className="ac-pick" key={s.id}>
                <input type="checkbox" checked={sel.includes(s.id)} onChange={() => toggle(s.id)} />
                <Avatar name={s.name} size={30} />
                <span>{s.name}</span>
              </label>
            ))}
            {!list.length && (
              <p className="ac-muted" style={{ padding: 10, margin: 0 }}>
                {students.length ? "No student matches." : "You have no active students yet."}
              </p>
            )}
          </div>
        </div>
      </Field>
      <Err msg={err} />
      <div className="ac-actions" style={{ justifyContent: "space-between" }}>
        {group ? (
          sure ? (
            <span className="gp-sure">
              Delete this group? Students keep their accounts.{" "}
              <button className="ac-link danger" onClick={remove} disabled={busy}>
                Yes, delete
              </button>{" "}
              <button className="ac-link" onClick={() => setSure(false)}>
                No
              </button>
            </span>
          ) : (
            <button className="ac-link danger" onClick={() => setSure(true)}>
              Delete group
            </button>
          )
        ) : (
          <span />
        )}
        <span style={{ display: "flex", gap: 10 }}>
          <button className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" onClick={save} disabled={busy || name.trim().length < 2}>
            {busy ? "Saving…" : "Save group"}
          </button>
        </span>
      </div>
    </Modal>
  );
}
