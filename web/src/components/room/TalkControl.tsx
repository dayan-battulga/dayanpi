import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Talk } from "@/hooks/useTalk";
import { EVERYONE } from "@/lib/talk";
import { MY_VOICE, listenLevel } from "@/lib/talkLevel";

const RELEASE = 0.85; // how much of the last level is left a frame later, so the bars rise at once and fall softly

// RoomV2's sound bars, in the text's own color, moving with how loud that voice is: still while it's quiet.
export function SoundBars({ voice }: { voice: string }) {
  const bars = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    let shown = 0;
    return listenLevel(voice, (level) => {
      shown = Math.max(level, shown * RELEASE);
      bars.current?.style.setProperty("--talk-level", shown.toFixed(3));
    });
  }, [voice]);
  return (
    <span ref={bars} className="talk-bars" aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

// "Talk to everyone" by the room's total (RoomV2.dc.html): one click turns your mic on for everyone and it glows; a
// second click, or Esc, turns it off. While you're talking to one person from their seat it says so, and stops that too.
// Without WebCodecs Opus (Chrome only, like the tracker) it's one quiet line instead.
function describeMic(talk: Talk, targetName: string | null): string {
  return talk.target === EVERYONE ? "Mic on · everyone" : `Mic on · ${targetName ?? talk.target} only`;
}

export function TalkControl({ talk, targetName }: { talk: Talk; targetName: string | null }) {
  const on = talk.target != null;
  const label = on ? describeMic(talk, targetName) : "Talk to everyone";
  return (
    talk.supported !== null && (
      <div className="talk">
        {talk.supported ? (
          <>
            <button type="button" className="talk-button" data-on={on || undefined} aria-pressed={on} onClick={() => (on ? talk.stop() : talk.talkTo(EVERYONE))}>
              {on ? <Mic size={17} strokeWidth={1.9} aria-hidden="true" /> : <MicOff size={17} strokeWidth={1.9} aria-hidden="true" />}
              {on && <SoundBars voice={MY_VOICE} />}
              <span className="head-button-text">{label}</span>
            </button>
            <span className="talk-hint">{on ? "Click to stop · Esc works too" : "For one person, use their seat"}</span>
          </>
        ) : (
          <span className="talk-hint">Talking needs Chrome</span>
        )}
      </div>
    )
  );
}

// Your mic, on in the top bar of every page but the Room while it's on, so you can always see it and stop it there.
export function MicPill({ talk, targetName }: { talk: Talk; targetName: string | null }) {
  return (
    <button type="button" className="mic-pill" aria-pressed="true" title="Click to stop · Esc works too" onClick={talk.stop}>
      <Mic size={15} strokeWidth={2} aria-hidden="true" />
      <SoundBars voice={MY_VOICE} />
      <span className="mic-pill-text">{describeMic(talk, targetName)}</span>
    </button>
  );
}
