import { useState, type KeyboardEvent } from "react";
import { Field } from "@/components/shared/Field";
import { useHeldReply } from "@/hooks/useHeldReply";
import { ROOM_NAME_MAX, ROOM_SIZE } from "@/lib/account";
import { request } from "@/lib/http";
import type { Room } from "@/lib/types";

type Names = Record<number, string>;

interface RoomNamesProps {
  room: Room | null | undefined;
  now: number;
}

// "4 here", from the stream's seats: who's sitting in it right now.
function describeHere(room: Room | null | undefined, id: number): string {
  const count = (room?.seats ?? []).filter((seat) => seat.room === id).length;
  const here = count === 0 ? "Empty" : count >= ROOM_SIZE ? "Full" : `${count} here`;
  return here;
}

// Settings → Rooms and people's Rooms (People.dc.html): a box per room, saved when you leave it or press Enter. The new
// name shows at once and holds until the stream has it; a name the Pi turns down goes back, with a toast.
export function RoomNames({ room, now }: RoomNamesProps) {
  const streamed: Names = Object.fromEntries((room?.rooms ?? []).map((entry) => [entry.id, entry.name]));
  const { shown, send } = useHeldReply<Names>(streamed, now);
  const [drafts, setDrafts] = useState<Names>({});

  const save = (id: number) => {
    const name = (drafts[id] ?? "").trim();
    setDrafts(({ [id]: _saved, ...rest }) => rest);
    if (drafts[id] != null && name !== "" && name !== shown[id]) {
      const ask = async () => {
        const reply = await request<{ rooms: { id: number; name: string }[] }>("PATCH", `/api/rooms/${id}`, { name });
        return reply.body == null ? null : Object.fromEntries(reply.body.rooms.map((entry) => [entry.id, entry.name]));
      };
      void send({ ...shown, [id]: name }, ask, "Couldn’t rename the room. Try again.");
    }
  };
  const leaveOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
    }
  };

  return (
    <section aria-labelledby="settings-rooms" className="settings-more">
      <h2 id="settings-rooms" className="settings-title">
        Rooms
      </h2>
      <p className="settings-hint is-tight">Four rooms with six seats each. Rename them whenever you like.</p>
      <div className="room-names">
        {(room?.rooms ?? []).map((entry) => (
          <Field
            key={entry.id}
            label={`Room ${entry.id}`}
            aside={<span className="field-aside">{describeHere(room, entry.id)}</span>}
            maxLength={ROOM_NAME_MAX}
            value={drafts[entry.id] ?? shown[entry.id] ?? entry.name}
            onChange={(event) => setDrafts((before) => ({ ...before, [entry.id]: event.target.value }))}
            onBlur={() => save(entry.id)}
            onKeyDown={leaveOnEnter}
          />
        ))}
      </div>
    </section>
  );
}
