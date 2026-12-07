import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { AuthGone } from "@/components/auth/AuthGone";
import { Field } from "@/components/shared/Field";
import { FormNote, buildErrorNote, type Note } from "@/components/shared/FormNote";
import { ACCOUNTS_MAX, NAME_MAX, PASSWORD_MAX, PASSWORD_MIN, USERNAME_MAX } from "@/lib/account";
import { request } from "@/lib/http";
import { loadPage } from "@/lib/navigation";

// Why a link doesn't work: used up or past its week (404), every account taken (403), or no answer at all (0).
const GONE = {
  404: { title: "This invite expired", text: "Invites work once and last a week. Ask the owner for a new one." },
  403: { title: "No room for another account", text: `All ${ACCOUNTS_MAX} accounts are taken. Ask the owner to free one up.` },
  0: { title: "Couldn’t open the invite", text: "The Pi didn’t answer. Reload the page in a moment." },
} as const;

interface InviteNote {
  label: string; // who it's for
  by: string; // who sent it
}

type InviteState = { kind: "checking" } | { kind: "gone"; why: keyof typeof GONE } | { kind: "ready"; invite: InviteNote };

function readGone(status: number): keyof typeof GONE {
  const why = status === 404 || status === 403 ? status : 0;
  return why;
}

// A labeled invite (Auth.dc.html's join): who sent it, "Hi, Maya" and the name filled in from the label, then a
// username and a password. The code stays in the page's address; every call sends it in the body, so it never lands in
// a log.
export function JoinPage() {
  const { code = "" } = useParams();
  const [invite, setInvite] = useState<InviteState>({ kind: "checking" });
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void request<InviteNote>("POST", "/api/join/check", { code }).then((reply) => {
      if (current && reply.body != null) {
        setInvite({ kind: "ready", invite: reply.body });
        setDisplayName(reply.body.label);
      } else if (current) {
        setInvite({ kind: "gone", why: readGone(reply.status) });
      }
    });
    return () => {
      current = false;
    };
  }, [code]);

  const join = async (event: FormEvent) => {
    event.preventDefault();
    setNote(null);
    if (password.length < PASSWORD_MIN) {
      setNote({ text: `The password needs at least ${PASSWORD_MIN} characters.`, error: true });
    } else {
      setBusy(true);
      const reply = await request("POST", "/api/join", { code, display_name: displayName, username, password });
      if (reply.ok) {
        loadPage("/");
      } else if (reply.status === 404 || reply.status === 403) {
        setInvite({ kind: "gone", why: reply.status });
      } else {
        setNote(buildErrorNote(reply.detail));
        setBusy(false);
      }
    }
  };

  return (
    <AuthFrame>
      {invite.kind === "gone" && <AuthGone title={GONE[invite.why].title} text={GONE[invite.why].text} />}
      {invite.kind === "ready" && (
        <form onSubmit={join}>
          <span className="auth-dot" aria-hidden="true" />
          <p className="auth-kicker">{invite.invite.by} invited you</p>
          <h1 className="auth-title">Hi, {invite.invite.label}</h1>
          <p className="auth-intro">Make your account, then pick a room to sit in.</p>
          <div className="auth-fields">
            <Field
              label="Name"
              name="display_name"
              autoComplete="nickname"
              maxLength={NAME_MAX}
              required
              hint="It’s what the room sees. Filled in from the invite."
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
            <Field
              label="Username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={USERNAME_MAX}
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              placeholder={`At least ${PASSWORD_MIN} characters`}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <FormNote note={note} />
          <button type="submit" className="button button-ink button-block" disabled={busy}>
            {busy ? "Joining…" : "Join"}
          </button>
          <p className="auth-foot">This link works once, for 7 days.</p>
        </form>
      )}
    </AuthFrame>
  );
}
