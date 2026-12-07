import { Camera, ListChecks, Mic } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { Wordmark } from "@/components/shared/Wordmark";
import { showTabIcon } from "@/hooks/useTabIcon";

// The lamps over the title: a room of six as colors only, nobody's real state (signed out, nothing live is shown).
const LAMPS = ["teal", "sky", "phone", "pink", "away", "open"] as const;
const INVITE_CODE = /(?:^|\/join\/)([A-Za-z0-9_-]{1,64})\/?$/;

const POINTS = [
  { icon: Camera, title: "Your camera, your call", text: "Focus is spotted in your own browser. Nobody sees your video unless you share it." },
  { icon: Mic, title: "Talk, don’t type", text: "Say something to the whole room or to one person. There’s no chat to scroll." },
  { icon: ListChecks, title: "Your desk comes with you", text: "To-dos, a focus queue and a calendar of your days, in whichever room you sit." },
];

// The code out of a pasted invite link (or the bare code), or null when it isn't one.
function readInviteCode(text: string): string | null {
  const code = INVITE_CODE.exec(text.trim().split(/[?#]/)[0])?.[1] ?? null;
  return code;
}

// The front door for anyone signed out (Main.dc.html): what the place is, Sign in, and "I have an invite", which takes
// a pasted link to its join page. It shows nobody and nothing live.
export function WelcomePage() {
  const navigate = useNavigate();
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState("");
  const [wrong, setWrong] = useState(false);
  useEffect(() => showTabIcon(null), []);

  const openInvite = (event: FormEvent) => {
    event.preventDefault();
    const code = readInviteCode(link);
    setWrong(code === null);
    if (code !== null) {
      navigate(`/join/${code}`);
    }
  };

  return (
    <div className="auth welcome">
      <header className="topbar topbar-auth">
        <Wordmark state={null} className="wordmark" />
        <div className="welcome-actions">
          <Link to="/login" className="welcome-link">
            Sign in
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="welcome-main">
        <div className="welcome-lamps" aria-hidden="true">
          {LAMPS.map((lamp) => (
            <span key={lamp} className="welcome-lamp" data-lamp={lamp} />
          ))}
        </div>
        <h1 className="welcome-title">Study together, quietly.</h1>
        <p className="welcome-intro">Four small rooms with six seats each. Your camera notices when you’re focused, and the room keeps you company.</p>
        <div className="welcome-buttons">
          <Link to="/login" className="button button-ink welcome-button">
            Sign in
          </Link>
          <button type="button" className="button button-line welcome-button" aria-expanded={inviting} onClick={() => setInviting((open) => !open)}>
            I have an invite
          </button>
        </div>
        {inviting && (
          <form className="welcome-invite" onSubmit={openInvite}>
            <label htmlFor="invite-link" className="sr-only">
              Your invite link
            </label>
            <input
              id="invite-link"
              className="field-input"
              placeholder="Paste your invite link"
              autoComplete="off"
              autoFocus
              aria-invalid={wrong || undefined}
              aria-describedby={wrong ? "invite-wrong" : undefined}
              value={link}
              onChange={(event) => setLink(event.target.value)}
            />
            <button type="submit" className="button button-ink">
              Continue
            </button>
            {wrong && (
              <p id="invite-wrong" role="alert" className="form-note welcome-wrong" data-tone="error">
                That doesn’t look like an invite link.
              </p>
            )}
          </form>
        )}
      </main>
      <section className="welcome-points" aria-label="How it works">
        {POINTS.map(({ icon: Icon, title, text }) => (
          <div key={title} className="welcome-point">
            <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
            <p className="welcome-point-title">{title}</p>
            <p className="welcome-point-text">{text}</p>
          </div>
        ))}
      </section>
      <footer className="welcome-foot">Invite only · runs on a Raspberry Pi</footer>
    </div>
  );
}
