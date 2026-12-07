import { Link } from "react-router";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { KeyIcon } from "@/components/shared/KeyIcon";

// Forgot password (Auth.dc.html's forgot): there's no email, so the owner makes a reset link in Settings and sends it.
// Nothing here names anyone, since anyone can open it.
export function ForgotPage() {
  return (
    <AuthFrame className="auth-forgot">
      <span className="auth-tile" aria-hidden="true">
        <KeyIcon size={22} strokeWidth={1.8} />
      </span>
      <h1 className="auth-title">Forgot your password?</h1>
      <p className="auth-intro">Ask the owner for a reset link. They make one in Settings, and it works once, for a day.</p>
      <ol className="auth-steps">
        <li>
          <span className="auth-step-number">1</span>Send the owner your username
        </li>
        <li>
          <span className="auth-step-number">2</span>Open the link and pick a new password
        </li>
      </ol>
      <Link to="/login" className="button button-ink button-block">
        Back to sign in
      </Link>
      <p className="auth-foot">Already have a link? Open it and you’ll land on the right page.</p>
    </AuthFrame>
  );
}
