import { ArrowRight } from "lucide-react";
import { ViewTransition, startTransition } from "react";
import { useNavigate } from "react-router";
import { useFrame } from "@/components/frame/Frame";
import { ROOM_SIZE } from "@/lib/account";
import { formatDuration } from "@/lib/format";
import { type RoomCard, describeRooms, listNames, readInitial, readRoomTransitionName } from "@/lib/room";

// What the room has done today, when anyone in it shares their focus time.
function describeToday(card: RoomCard): string | null {
  const sharing = card.people.some((seat) => seat.focus_seconds != null);
  const today = sharing ? `${formatDuration(card.focusSeconds)} today` : null;
  return today;
}

// The one quiet word after the count: full, where you're sitting, or where you sat last.
function readTag(card: RoomCard): string | null {
  const tag = card.full ? "Full" : card.mine ? "You’re here" : card.last ? "Last time" : null;
  return tag;
}

// One room (Picker.dc.html): its name big, then a small line with who's in it, how full it is and its chips. Hovering
// it fades the other rooms and slides in the names, today's total and the way in; a phone always shows the names.
function PickerRoom({ card, onPick }: { card: RoomCard; onPick: (card: RoomCard) => void }) {
  const count = card.people.length;
  const tag = readTag(card);
  const today = describeToday(card);
  const label = `${card.name}, ${count} of ${ROOM_SIZE} here${card.full ? ", full" : ""}${card.mine ? ", you’re here" : ""}`;
  const body = (
    <>
      {/* The name carries into the room: it turns into the switcher's name as the room comes in (RoomSwitcher). */}
      <ViewTransition name={readRoomTransitionName(card.id)} share="room-name" default="none">
        <span className="picker-name">{card.name}</span>
      </ViewTransition>
      <span className="picker-meta">
        {count > 0 && (
          <span className="picker-faces" aria-hidden="true">
            {card.people.map((seat) => (
              <span key={seat.username} className="picker-face" data-state={seat.state} data-lamp={seat.lamp}>
                {readInitial(seat.name)}
              </span>
            ))}
          </span>
        )}
        <span className="picker-count">{`${count} of ${ROOM_SIZE}`}</span>
        {card.talking && (
          <span className="picker-talking">
            <span className="picker-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Talking
          </span>
        )}
        {tag != null && <span className="picker-tag">{tag}</span>}
        {!card.full && (
          <span className="picker-more">
            <span className="picker-names">{listNames(card.people)}</span>
            {today != null && <span className="picker-today">{today}</span>}
            <span className="picker-go">
              {card.mine ? "Back to it" : "Take a seat"}
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </span>
          </span>
        )}
      </span>
    </>
  );
  return card.full ? (
    <div className="picker-room" aria-label={label} aria-disabled="true" role="group">
      {body}
    </div>
  ) : (
    <button type="button" className="picker-room" aria-label={label} onClick={() => onPick(card)}>
      {body}
    </button>
  );
}

// Pick a room (Picker.dc.html): the Room when you're in none, and /rooms (the switcher's All rooms) any time. Your desk
// comes with you, so picking one only moves your seat.
export function RoomPicker() {
  const { snapshot, roomSeat } = useFrame();
  const navigate = useNavigate();
  const cards = describeRooms(snapshot?.room, roomSeat.room, roomSeat.last_room);
  const pick = async (card: RoomCard) => {
    // Only the guess goes in the transition (sit() sets it before it waits for the Pi), so the room comes in at once
    // and the picked name has something to turn into. A whole async transition would hold the guess until the reply.
    let seated: Promise<boolean> = Promise.resolve(true);
    startTransition(() => {
      if (!card.mine) {
        seated = roomSeat.sit(card.id);
      }
    });
    if (await seated) {
      navigate("/");
    }
  };
  return (
    <div className="picker">
      <h1 className="picker-title">Pick a room</h1>
      <section className="picker-rooms" aria-label="Rooms">
        {cards.map((card) => (
          <PickerRoom key={card.id} card={card} onPick={(picked) => void pick(picked)} />
        ))}
      </section>
      <p className="picker-caption">Six seats in each. Your desk comes with you.</p>
    </div>
  );
}
