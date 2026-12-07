import { Link } from "react-router";

// A link that doesn't work (an invite or a reset link used up or too old, or a full room): the form gives way to why,
// and the way back to the sign-in.
export function AuthGone({ title, text }: { title: string; text: string }) {
  return (
    <div className="auth-gone">
      <span className="auth-dot" aria-hidden="true" />
      <h1 className="auth-title">{title}</h1>
      <p className="auth-intro">{text}</p>
      <Link to="/login" className="button button-line button-block">
        Back to sign in
      </Link>
    </div>
  );
}
