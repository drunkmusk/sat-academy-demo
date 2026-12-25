"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Avatar, Err, Field, Modal, type Person } from "../account/lib";
import { Icon } from "../staff/icons";
import Layer from "./Layer";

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
  /** Left out where assignments are not offered (tests-only mode). */
  onAssign?: (groupId: number) => void;
}) {
  const [groups, setGroups] = useState<Group[] | null>(null),
    [err, setErr] = useState(""),
    [edit, setEdit] = useState<Group | "new" | null>(null);
  const load = useCallback(async () => {
    try {
      setGroups(await api<Group[]>(token, "/grp"));
      setErr("");
    } catch (e: any) {
      setErr(e instanceof TypeError ? "Could not reach the server. Check your connection and try again." : e.message);
      setGroups([]);
    }
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="gp">
      <div className="gp-head">
        <p className="ac-muted">
          Put students in a group once, then message them or give them homework together. A student can be in several
          groups.
        </p>
        <button type="button" className="primary pp-btn" onClick={() => setEdit("new")}>
          <Icon name="plus" size={18} />
          New group
        </button>
      </div>
      {err && (
        <div className="pp-error">
          <Err msg={err} />
          <button
            type="button"
            className="secondary pp-btn"
            onClick={() => {
              setGroups(null);
              load();
            }}
          >
            <Icon name="refresh" size={18} />
            Try again
          </button>
        </div>
      )}
      {groups === null && (
        <div className="gp-grid" aria-busy="true">
          <span className="pp-sr">Loading…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="gp-card gp-skel" aria-hidden>
              <i />
              <i />
              <i />
            </div>
          ))}
        </div>
      )}
      {groups && !groups.length && !err && (
        <div className="pp-empty">
          <Icon name="people" size={28} />
          <b>No groups yet</b>
          <p>Create one, for example “Saturday class”, and choose its students.</p>
        </div>
      )}
      {!!groups?.length && (
        <ul className="gp-grid">
          {groups.map((g) => (
            <li className="gp-card" key={g.id}>
              <header>
                <h3>{g.name}</h3>
                <p>
                  {g.count} student{g.count === 1 ? "" : "s"}
                  {isAdmin && ` · Owner: ${g.ownerName}`}
                </p>
              </header>
              {g.count ? (
                <ul className="gp-members" aria-label={`Students in ${g.name}`}>
                  {g.members.slice(0, 4).map((m) => (
                    <li key={m.id} className={m.active ? undefined : "off"}>
                      <Avatar name={m.name} size={24} />
                      <span>
                        {m.name}
                        {!m.active && " (inactive)"}
                      </span>
                    </li>
                  ))}
                  {g.members.length > 4 && (
                    <li
                      className="gp-more"
                      title={g.members
                        .slice(4)
                        .map((m) => m.name)
                        .join(", ")}
                    >
                      +{g.members.length - 4} more
                    </li>
                  )}
                </ul>
              ) : (
                <p className="gp-none">No students yet</p>
              )}
              <footer>
                {onAssign && (
                  <button
                    type="button"
                    className="secondary pp-btn"
                    onClick={() => onAssign(g.id)}
                    disabled={!g.count}
                    title={g.count ? undefined : "Add students first"}
                  >
                    <Icon name="assignments" size={18} />
                    Assign work
                  </button>
                )}
                {g.canEdit && (
                  <button
                    type="button"
                    className="secondary pp-btn"
                    aria-label={`Edit ${g.name}`}
                    onClick={() => setEdit(g)}
                  >
                    <Icon name="edit" size={18} />
                    Edit
                  </button>
                )}
              </footer>
            </li>
          ))}
        </ul>
      )}
      {edit && (
        <Layer>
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
        </Layer>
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
      {/* a fieldset, not a <label>: each row below is already a label of its own */}
      <fieldset className="gp-pickset">
        <legend>
          Students <span role="status">{sel.length} selected</span>
        </legend>
        <input
          className="gp-search"
          type="search"
          placeholder="Search students"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search students"
        />
        <div className="ac-picker gp-picker">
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
      </fieldset>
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
