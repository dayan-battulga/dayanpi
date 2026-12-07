import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { AuthGone } from "@/components/auth/AuthGone";
import { Field } from "@/components/shared/Field";
import { FormNote, buildErrorNote, type Note } from "@/components/shared/FormNote";
import { KeyIcon } from "@/components/shared/KeyIcon";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/account";
import { request } from "@/lib/http";
import { loadPage } from "@/lib/navigation";

type LinkState = { kind: "checking" } | { kind: "gone" } | { kind: "offline" } | { kind: "ready"; username: string };

// A reset link the owner made (Auth.dc.html's reset): whose account it is, then the new password twice. It works once:
// saving signs this browser in and every other sign-in and Mac token out. Like the join, the code only ever leaves the
// page in a body, never a path.
export function ResetPage() {
  const { code = "" } = useParams();
  const [link, setLink] = useState<LinkState>({ kind: "checking" });
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void request<{ username: string }>("POST", "/api/reset/check", { code }).then((reply) => {
      if (current) {
        setLink(reply.body != null ? { kind: "ready", username: reply.body.username } : { kind: reply.status === 404 ? "gone" : "offline" });
      }
    });
    return () => {
      current = false;
    };
  }, [code]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setNote(null);
    if (password.length < PASSWORD_MIN) {
      setNote({ text: `The password needs at least ${PASSWORD_MIN} characters.`, error: true });
    } else if (password !== again) {
      setNote({ text: "The two passwords don’t match.", error: true });
    } else {
      setBusy(true);
      const reply = await request("POST", "/api/reset", { code, password });
      if (reply.ok) {
        loadPage("/");
      } else if (reply.status === 404) {
        setLink({ kind: "gone" });
      } else {
        setNote(buildErrorNote(reply.detail));
        setBusy(false);
      }
    }
  };

  return (
    <AuthFrame>
      {link.kind === "gone" && <AuthGone title="This reset link expired" text="Reset links work once, for a day. Ask the owner for a new one." />}
      {link.kind === "offline" && <AuthGone title="Couldn’t open the link" text="The Pi didn’t answer. Reload the page in a moment." />}
      {link.kind === "ready" && (
        <form onSubmit={save}>
          <span className="auth-badge">
            <KeyIcon size={14} strokeWidth={2} />
            <span>
              Reset link for <strong>{link.username}</strong>
            </span>
          </span>
          <h1 className="auth-title">Pick a new password</h1>
          <p className="auth-intro">At least {PASSWORD_MIN} characters.</p>
          <div className="auth-fields">
            <Field label="New password" name="password" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <Field label="Type it again" name="again" type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} required value={again} onChange={(event) => setAgain(event.target.value)} />
          </div>
          <FormNote note={note} />
          <button type="submit" className="button button-ink button-block" disabled={busy}>
            {busy ? "Saving…" : "Save and sign in"}
          </button>
          <p className="auth-foot">The link stops working once you save. Your Mac helper will need a new token.</p>
        </form>
      )}
    </AuthFrame>
  );
}
