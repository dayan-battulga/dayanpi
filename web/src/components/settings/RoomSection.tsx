import { useEffect, useState, type FormEvent } from "react";
import { CopyField } from "@/components/settings/CopyField";
import { RoomNames } from "@/components/settings/RoomNames";
import { Field } from "@/components/shared/Field";
import { FormNote, buildErrorNote, type Note } from "@/components/shared/FormNote";
import { ACCOUNTS_MAX, NAME_MAX } from "@/lib/account";
import { formatShortDate } from "@/lib/format";
import { fetchJson, request } from "@/lib/http";
import type { Account, Invite, RecordId, ResetLink, Room } from "@/lib/types";

const DAY_S = 86400;

function describeDaysLeft(expiresAt: number): string {
  const days = Math.max(0, Math.ceil((expiresAt - Date.now() / 1000) / DAY_S));
  const text = `${days} ${days === 1 ? "day" : "days"} left`;
  return text;
}

function buildLink(kind: "join" | "reset", code: string): string {
  const link = `${window.location.origin}/${kind}/${code}`;
  return link;
}

interface FreshInvite {
  link: string;
  invite: Invite;
}

interface FreshReset {
  link: string;
  accountId: RecordId;
  username: string;
}

// The owner's rooms and people (People.dc.html): invites, each for one named person (their join page says hi and fills
// in the name; it works once, within a week, and its link shows only right after it's made), everyone with an account,
// with a reset link for a forgotten password (there's no email, so the owner sends it) and a two-step remove, and the
// four rooms' names.
export function RoomSection({ room, now }: { room: Room | null | undefined; now: number }) {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [label, setLabel] = useState("");
  const [fresh, setFresh] = useState<FreshInvite | null>(null);
  const [reset, setReset] = useState<FreshReset | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [confirming, setConfirming] = useState<RecordId | null>(null);
  const [cancelled, setCancelled] = useState<RecordId | null>(null);
  const full = accounts != null && accounts.length >= ACCOUNTS_MAX;

  useEffect(() => {
    let current = true;
    fetchJson<{ invites: Invite[] }>("/api/invites").then((reply) => current && setInvites(reply?.invites ?? []));
    fetchJson<{ accounts: Account[] }>("/api/accounts").then((reply) => current && setAccounts(reply?.accounts ?? []));
    return () => {
      current = false;
    };
  }, []);

  const makeInvite = async (event: FormEvent) => {
    event.preventDefault();
    setNote(null);
    const reply = await request<{ invite: Invite; code: string }>("POST", "/api/invites", { label });
    const made = reply.body;
    if (made != null) {
      setInvites((list) => [...(list ?? []), made.invite]);
      setFresh({ link: buildLink("join", made.code), invite: made.invite });
      setLabel("");
    } else {
      setNote(buildErrorNote(reply.detail));
    }
  };
  const cancelInvite = async (id: RecordId) => {
    setNote(null);
    const reply = await request("DELETE", `/api/invites/${encodeURIComponent(id)}`);
    if (reply.ok) {
      setInvites((list) => (list ?? []).filter((invite) => invite.id !== id));
      setFresh((shown) => (shown?.invite.id === id ? null : shown));
    } else {
      setNote(buildErrorNote(reply.detail));
    }
  };
  const makeReset = async (account: Account) => {
    setNote(null);
    const reply = await request<ResetLink>("POST", `/api/accounts/${encodeURIComponent(account.id)}/reset`);
    const made = reply.body;
    if (made != null) {
      setReset({ link: buildLink("reset", made.code), accountId: account.id, username: made.username });
    } else {
      setNote(buildErrorNote(reply.detail));
    }
  };
  const removeAccount = async (id: RecordId) => {
    setNote(null);
    const reply = await request("DELETE", `/api/accounts/${encodeURIComponent(id)}`);
    if (reply.ok) {
      setAccounts((list) => (list ?? []).filter((account) => account.id !== id));
      setConfirming(null);
      setReset((shown) => (shown?.accountId === id ? null : shown));
    } else {
      setNote(buildErrorNote(reply.detail));
    }
  };

  return (
    <section aria-label="Rooms and people">
      <section aria-labelledby="settings-invites">
        <h2 id="settings-invites" className="settings-title">
          Invites
        </h2>
        <p className="settings-hint is-tight">One link per person. It works once and lasts 7 days.</p>
        <form className="invite-form" onSubmit={makeInvite}>
          <Field label="Who’s it for?" name="label" maxLength={NAME_MAX} required disabled={full} value={label} onChange={(event) => setLabel(event.target.value)} />
          <button type="submit" className="button button-ink" disabled={full || label.trim() === ""}>
            Make invite
          </button>
        </form>
        {full && <p className="settings-hint">Every account is taken. Remove someone to invite another.</p>}
        <FormNote note={note} />
        {fresh != null && (
          <div className="invite-card">
            <div className="invite-card-head">
              <span className="invite-card-title">For {fresh.invite.label}</span>
              <span className="setting-meta">New · works once · 7 days</span>
            </div>
            <CopyField label={`Invite link for ${fresh.invite.label}`} value={fresh.link} meta="" />
            <p className="invite-card-note">
              {fresh.invite.label}’s join page will say “Hi, {fresh.invite.label}” and fill in the name.
            </p>
          </div>
        )}
        {invites != null && invites.length > 0 && (
          <ul className="settings-rows" aria-label="Invites">
            {invites.map((invite) => (
              <li key={invite.id} className="setting-row" data-used={invite.used_by != null || undefined}>
                <span className="invite-for">For {invite.label || "someone"}</span>
                {invite.used_by != null ? (
                  <span className="setting-meta">
                    Used by {invite.used_by} · {formatShortDate(invite.used_at ?? invite.created_at)}
                  </span>
                ) : (
                  <span className="row-buttons">
                    <span className="setting-meta">{describeDaysLeft(invite.expires_at)}</span>
                    <button type="button" className="button button-quiet button-small" aria-label={`Cancel the invite for ${invite.label || "someone"}`} onClick={() => cancelInvite(invite.id)}>
                      Cancel
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="settings-people" className="settings-more">
        <div className="settings-head">
          <h2 id="settings-people" className="settings-title">
            People
          </h2>
          {accounts != null && <span className="setting-meta">{`${accounts.length} of ${ACCOUNTS_MAX} accounts`}</span>}
        </div>
        <p className="settings-hint is-tight">Forgot a password? Make them a reset link and send it yourself.</p>
        <ul className="people" aria-label="Accounts">
          {(accounts ?? []).map((account) => (
            <li key={account.id} className="person-item">
              <div className="person-row">
                <span className="person-avatar" aria-hidden="true">
                  {account.display_name.charAt(0).toUpperCase()}
                </span>
                <span className="person-name">
                  {account.display_name}
                  <span className="person-meta">
                    {account.role === "owner" ? `@${account.username}` : `@${account.username} · joined ${formatShortDate(account.created_at)}`}
                  </span>
                </span>
                {account.role === "owner" && <span className="person-tag">Owner</span>}
                {/* Each step unmounts the focused button, so autoFocus hands focus to the next one instead of the page body. */}
                {account.role === "member" && confirming !== account.id && (
                  <span className="row-buttons">
                    <button
                      type="button"
                      className="button button-line button-small"
                      aria-label={`Make a reset link for ${account.display_name}`}
                      aria-expanded={reset?.accountId === account.id}
                      onClick={() => (reset?.accountId === account.id ? setReset(null) : makeReset(account))}
                    >
                      Reset link
                    </button>
                    <button
                      type="button"
                      className="button button-quiet button-small"
                      aria-label={`Remove ${account.display_name}`}
                      autoFocus={cancelled === account.id}
                      onClick={() => setConfirming(account.id)}
                    >
                      Remove
                    </button>
                  </span>
                )}
                {account.role === "member" && confirming === account.id && (
                  <div className="row-buttons" role="group" aria-label={`Remove ${account.display_name}?`}>
                    <span id={`remove-warning-${account.id}`} className="setting-meta">
                      Their sign-ins and tokens stop working.
                    </span>
                    <button type="button" className="button button-hot button-small" aria-describedby={`remove-warning-${account.id}`} onClick={() => removeAccount(account.id)}>
                      Yes, remove
                    </button>
                    <button
                      type="button"
                      className="button button-line button-small"
                      aria-describedby={`remove-warning-${account.id}`}
                      autoFocus
                      onClick={() => {
                        setConfirming(null);
                        setCancelled(account.id);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
              {reset?.accountId === account.id && (
                <div className="invite-card is-reset">
                  <div className="invite-card-head">
                    <span className="invite-card-title">Reset link for @{reset.username}</span>
                    <span className="setting-meta">Works once, for 24 hours</span>
                  </div>
                  <CopyField label={`Reset link for ${reset.username}`} value={reset.link} meta="" />
                  <p className="invite-card-note">Their password and Mac tokens stay as they are until they use it.</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      <RoomNames room={room} now={now} />
    </section>
  );
}
