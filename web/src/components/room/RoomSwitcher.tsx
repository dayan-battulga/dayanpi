import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { ViewTransition } from "react";
import { Link } from "react-router";
import { ROOM_SIZE } from "@/lib/account";
import { type RoomCard, readRoomTransitionName } from "@/lib/room";

interface RoomSwitcherProps {
  rooms: RoomCard[];
  current: RoomCard;
  onSit: (room: number) => void;
  onLeave: () => void;
}

// "You're here · 3 of 6", "Full", "Empty" or "2 of 6".
function describeRoomNote(room: RoomCard): string {
  const count = `${room.people.length} of ${ROOM_SIZE}`;
  const note = room.mine ? `You’re here · ${count}` : room.full ? "Full" : room.people.length === 0 ? "Empty" : count;
  return note;
}

// A room's six seats as dots: the taken ones filled (greyed in a full room), the free ones as rings.
function SeatDots({ room }: { room: RoomCard }) {
  return (
    <span className="seat-dots" data-full={room.full || undefined} aria-hidden="true">
      {Array.from({ length: ROOM_SIZE }, (_, index) => (
        <span key={index} className="seat-dot" data-taken={index < room.people.length || undefined} />
      ))}
    </span>
  );
}

// The room's name over its total (Room.dc.html's switcher): a menu of the four rooms, where you're sitting checked and
// a full one turned off, then All rooms (the picker) and Leave.
export function RoomSwitcher({ rooms, current, onSit, onLeave }: RoomSwitcherProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="room-switch" aria-label={`Room: ${current.name}. Switch rooms`}>
        <span className="room-switch-dots" aria-hidden="true">
          {rooms.map((room) => (
            <span key={room.id} data-on={room.mine || undefined} />
          ))}
        </span>
        {/* The picked name from the picker shrinks into this one as the room comes in (RoomPicker). */}
        <ViewTransition name={readRoomTransitionName(current.id)} share="room-name" default="none">
          <span>{current.name}</span>
        </ViewTransition>
        <ChevronDown size={12} strokeWidth={2.4} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={8} className="room-menu">
          <DropdownMenu.RadioGroup value={String(current.id)} onValueChange={(value) => onSit(Number(value))}>
            {rooms.map((room) => (
              <DropdownMenu.RadioItem key={room.id} value={String(room.id)} disabled={room.full} className="room-menu-item">
                <span className="room-menu-text">
                  <span className="room-menu-name">{room.name}</span>
                  <span className="room-menu-note">{describeRoomNote(room)}</span>
                </span>
                <SeatDots room={room} />
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="room-menu-line" />
          <DropdownMenu.Item asChild className="room-menu-link">
            <Link to="/rooms">All rooms</Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item className="room-menu-link is-quiet" onSelect={onLeave}>
            {`Leave ${current.name}`}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
