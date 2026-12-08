import { m } from "motion/react";
import { useState, type FormEvent, type ReactNode } from "react";
import { TODO_TEXT_MAX } from "@/lib/todos";

interface TodoAddProps {
  id: string; // the box's
  className: string; // the form's, "todo-add" or "notepad-add"; the box's is that plus "-input"
  layout?: "position"; // the Desk's slides with the lists above it
  onAdd: (text: string) => Promise<string | null>; // useTodos' addTodo: null when the Pi didn't take it
  children?: ReactNode; // after the box: the notepad's ↵
}

// The add box under the Desk's list and the notepad: Enter adds what's typed.
export function TodoAdd({ id, className, layout, onAdd, children }: TodoAddProps) {
  const [newText, setNewText] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = newText.trim();
    if (text !== "") {
      setNewText("");
      const added = await onAdd(text);
      if (added == null) {
        setNewText((typed) => typed || text); // back in the box, unless you've started on another
      }
    }
  };
  return (
    <m.form layout={layout} className={className} onSubmit={submit}>
      <label htmlFor={id} className="sr-only">
        New to-do
      </label>
      <input id={id} className={`${className}-input`} value={newText} onChange={(event) => setNewText(event.target.value)} maxLength={TODO_TEXT_MAX} placeholder="Add a to-do" autoComplete="off" />
      {children}
    </m.form>
  );
}
