import { useRef, useState, type KeyboardEvent } from "react";
import { TODO_TEXT_MAX } from "@/lib/todos";

interface TodoTextProps {
  text: string;
  place: "desk" | "notepad"; // the Desk's rows are a little bigger than the notepad's
  onSave: (text: string) => void; // only called with new, non-empty words
}

// A to-do's words, on the Desk and the notepad: click them to edit in place. Enter or leaving the box saves, Esc puts
// them back.
export function TodoText({ text, place, onSave }: TodoTextProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const finished = useRef(false);

  const startEditing = () => {
    finished.current = false;
    setDraft(text);
  };
  // Enter, Esc and leaving the box can all land here; only the first one counts.
  const finishEditing = (save: boolean) => {
    const typed = (draft ?? "").trim();
    if (!finished.current) {
      finished.current = true;
      if (save && typed !== "" && typed !== text) {
        onSave(typed);
      }
      setDraft(null);
    }
  };
  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      finishEditing(true);
    } else if (event.key === "Escape") {
      finishEditing(false);
    }
  };

  let shown = (
    <button type="button" className={`todo-text todo-text-${place}`} title="Edit" onClick={startEditing}>
      {text}
    </button>
  );
  if (draft != null) {
    shown = (
      <input
        autoFocus
        className={`todo-edit todo-edit-${place}`}
        value={draft}
        maxLength={TODO_TEXT_MAX}
        aria-label={`Edit: ${text}`}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKey}
        onBlur={() => finishEditing(true)}
        onFocus={(event) => event.currentTarget.select()}
      />
    );
  }
  return shown;
}
