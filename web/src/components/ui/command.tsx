import { Command, useCommandState } from "cmdk";
import { Search } from "lucide-react";
import { m } from "motion/react";
import { Dialog } from "radix-ui";
import { useEffect, useRef } from "react";
import { PopDialog } from "@/components/ui/dialog";
import type { PaletteCommand } from "@/hooks/useCommands";
import { SPRINGS } from "@/lib/motion";

// When what was picked moved the focus itself (N into the to-do box), leave it there instead of going back to the
// button that opened the dialog. A focus still inside the closed dialog is gone with it by now.
function keepMovedFocus(event: Event): void {
  const focused = document.activeElement;
  if (focused != null && focused !== document.body && focused.isConnected) {
    event.preventDefault();
  }
}

// One row. The highlighted one carries the highlight, which slides to the next on the toggle spring.
function CommandRow({ command, onSelect }: { command: PaletteCommand; onSelect: () => void }) {
  const highlighted = useCommandState((state) => state.value === command.label);
  const shortcut = command.keys.join(" ").toUpperCase(); // shown on the right, "" for none
  return (
    <Command.Item className="palette-row" value={command.label} onSelect={onSelect}>
      {highlighted && <m.span layoutId="palette-highlight" className="palette-highlight" transition={SPRINGS.toggle} />}
      <span className="palette-label">{command.label}</span>
      {shortcut && <kbd className="palette-key">{shortcut}</kbd>}
    </Command.Item>
  );
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: PaletteCommand[];
}

// ⌘K: cmdk inside our own Radix Dialog (not shadcn's, see CLAUDE.md), a solid card over the scrim, popping in and out.
// Typing filters, ↑/↓ wrap around, Enter picks, Esc closes. Frame loads this the first time it opens, then keeps it
// mounted so it can animate out.
export function CommandPalette({ open, onOpenChange, commands }: CommandPaletteProps) {
  const picked = useRef<PaletteCommand | null>(null);
  // The pick runs once the dialog has closed: while it's open, Radix pulls the focus back from the to-do box N puts it in.
  useEffect(() => {
    const command = picked.current;
    if (!open && command != null) {
      picked.current = null;
      command.run();
    }
  }, [open]);
  const pick = (command: PaletteCommand) => {
    picked.current = command;
    onOpenChange(false);
  };

  return (
    <PopDialog open={open} onOpenChange={onOpenChange} className="palette" onCloseAutoFocus={keepMovedFocus}>
      <Dialog.Title className="sr-only">Commands</Dialog.Title>
      {/* Ctrl+K is the palette's own shortcut, so cmdk's Ctrl+J/K/N/P moves are off. */}
      <Command label="Command" loop vimBindings={false}>
        <div className="palette-search">
          <Search size={18} strokeWidth={1.8} aria-hidden="true" />
          <Command.Input className="palette-input" placeholder="Type a command" />
          <kbd className="palette-key">esc</kbd>
        </div>
        <Command.List className="palette-list">
          <Command.Empty className="palette-empty">Nothing matches</Command.Empty>
          {commands.map((command) => (
            <CommandRow key={command.label} command={command} onSelect={() => pick(command)} />
          ))}
        </Command.List>
      </Command>
    </PopDialog>
  );
}
