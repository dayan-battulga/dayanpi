import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router";
import { useFrame } from "@/components/frame/Frame";
import { ROOM_SIZE } from "@/lib/account";
import { formatDuration } from "@/lib/format";
import { type RoomCard, describeRooms, listNames, readInitial } from "@/lib/room";
import { placeSeats } from "@/lib/roomLayout";

// The small preview's inside, the room's own fill at that size (Picker.dc.html).
const PREVIEW = { width: 240, height: 152, inset: 10 };

// What the room has done today: everyone in it who shares their focus time.
function describeToday(card: RoomCard): string {
  const sharing = card.people.some((seat) => seat.focus_seconds != null);
  const today = card.people.length === 0 ? "Nobody’s in right now" : sharing ? `${formatDuration(card.focusSeconds)} focused here today` : "Here now";
  return today;
}

// The room as it fills, in miniature: a tile per person in layout A's places, lit by their state.
function RoomPreview({ card }: { card: RoomCard }) {
  const count = card.people.length;
  const boxes = placeSeats(count, PREVIEW.width, PREVIEW.height, { gap: 6, narrowest: count === 1 ? 1.7 : 1.25, widest: 1.78 });
  return (
    <div className="picker-preview" aria-hidden="true">
      {boxes.map((box, index) => (
        <span
          key={card.people[index].username}
          className="picker-tile"
          data-state={card.people[index].state}
          data-lamp={card.people[index].lamp}
          style={{ left: box.x + PREVIEW.inset, top: box.y + PREVIEW.inset, width: box.width, height: box.height }}
        >
          {readInitial(card.people[index].name)}
        </span>
      ))}
      {count === 0 && <span className="picker-tile-empty">Nobody yet</span>}
    </div>
  );
}

// One room's card: its name and chips, how full, who's in it and, from 760 px, today's total and its preview.
function PickerRoom({ card, onPick }: { card: RoomCard; onPick: (card: RoomCard) => void }) {
  const count = card.people.length;
  const label = `${card.name}, ${count} of ${ROOM_SIZE} here${card.full ? ", full" : ""}${card.mine ? ", you’re here" : ""}`;
  const body = (
    <>
      <div className="picker-room-info">
        <div className="picker-room-head">
          <span className="picker-room-name">{card.name}</span>
          {card.full && <span className="picker-chip is-full">Full</span>}
          {card.mine && <span className="picker-chip">You’re here</span>}
          {!card.mine && card.last && <span className="picker-chip">Last time</span>}
          {card.talking && (
            <span className="picker-chip is-talking">
              <span className="picker-bars" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              Talking
            </span>
          )}
          <span className="picker-room-count">{`${count} of ${ROOM_SIZE}`}</span>
        </div>
        <div className="picker-room-people">
          {count > 0 && (
            <span className="picker-faces" aria-hidden="true">
              {card.people.map((seat) => (
                <span key={seat.username} className="picker-face" data-state={seat.state} data-lamp={seat.lamp}>
                  {readInitial(seat.name)}
                </span>
              ))}
            </span>
          )}
          <span className="picker-names">{card.full ? "" : listNames(card.people)}</span>
        </div>
        {card.full ? (
          <p className="picker-room-foot">A seat opens when someone leaves.</p>
        ) : (
          <div className="picker-room-foot">
            <span>{describeToday(card)}</span>
            <span className="picker-go">
              {card.mine ? "Back to it" : "Take a seat"}
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </span>
          </div>
        )}
      </div>
      <RoomPreview card={card} />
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
    const seated = card.mine || (await roomSeat.sit(card.id));
    if (seated) {
      navigate("/");
    }
  };
  return (
    <div className="picker">
      <h1 className="picker-title rise">Pick a room</h1>
      <p className="picker-caption rise">Six seats in each. Your desk comes with you wherever you sit.</p>
      <section className="picker-rooms" aria-label="Rooms">
        {cards.map((card) => (
          <PickerRoom key={card.id} card={card} onPick={(picked) => void pick(picked)} />
        ))}
      </section>
    </div>
  );
}
