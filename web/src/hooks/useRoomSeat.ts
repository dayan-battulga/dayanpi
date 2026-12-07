import { useHeldReply } from "@/hooks/useHeldReply";
import { request } from "@/lib/http";
import type { FocusStatus } from "@/lib/types";

export interface RoomPick {
  room: number | null; // the room you're in, or none: the Room shows the picker then
  last_room: number | null; // the picker's "Last time"
}

export interface RoomSeat extends RoomPick {
  sit: (room: number) => Promise<boolean>;
  leave: () => Promise<boolean>;
}

// Which room you're in (focus/rooms.py): the stream's pick, or the one you just sat down in or left while the Pi's
// answer is on its way, so the room swaps at once. A room that filled up first says so in a toast and stays put.
export function useRoomSeat(focus: FocusStatus | undefined, now: number): RoomSeat {
  const { shown, send } = useHeldReply<RoomPick>({ room: focus?.room ?? null, last_room: focus?.last_room ?? null }, now);
  const move = async (path: string, body: object, guess: RoomPick, failure: string) => {
    const ask = async () => (await request<RoomPick>("POST", path, body)).body;
    const replied = await send(guess, ask, failure);
    return replied != null;
  };
  const sit = (room: number) => move("/api/room/sit", { room }, { room, last_room: room }, "That room just filled up. Pick another one.");
  const leave = () => move("/api/room/leave", {}, { room: null, last_room: shown.room ?? shown.last_room }, "Couldn’t leave the room. Try again.");
  return { ...shown, sit, leave };
}
