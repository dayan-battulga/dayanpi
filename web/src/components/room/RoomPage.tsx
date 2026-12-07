import { ViewTransition, startTransition, useRef, useState } from "react";
import { useFrame } from "@/components/frame/Frame";
import { NotepadSheet, QueueSheet } from "@/components/room/Notepad";
import { TalkControl } from "@/components/room/TalkControl";
import { PeekDialog } from "@/components/room/PeekDialog";
import { RoomPicker } from "@/components/room/RoomPicker";
import { RoomSwitcher } from "@/components/room/RoomSwitcher";
import { SeatCard, type SeatTalk } from "@/components/room/SeatCard";
import { findCameraMode } from "@/components/track/cameraTracker";
import { PHONE_QUERY, WIDE_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { useNudge } from "@/hooks/useNudge";
import { useStageSize } from "@/hooks/useStageSize";
import { formatDuration } from "@/lib/format";
import { describeRooms, listRoomSeats, summarizeRoom } from "@/lib/room";
import { findSeatFit, placeSeats } from "@/lib/roomLayout";
import { EVERYONE } from "@/lib/talk";
import type { Seat } from "@/lib/types";

// The room you sit in, at / (Room.dc.html, layout A, with SeatsInfo's seats): its name (the switcher), today's focus of
// everyone in it who shares it, then a seat each, yours first, filling what the window has left. In no room yet, it's
// the picker. Everything on it comes from the
// stream's "room", which the Pi builds from what each person shares. Someone else's seat opens the quick peek, and has
// Nudge when it's time.
export function RoomPage() {
  const { snapshot, roomSeat } = useFrame();
  const seated = roomSeat.room != null;
  // Sitting down or leaving (both in a transition) swaps the picker and the room: the picker's other names slide away,
  // the room rises in, and the picked name turns into the switcher's (RoomPicker, RoomSwitcher).
  return (
    snapshot?.room != null && (
      <ViewTransition key={seated ? "room" : "picker"} enter="page" exit={seated ? "page" : "picker-leave"} default="none">
        {seated ? <SeatedRoom /> : <RoomPicker />}
      </ViewTransition>
    )
  );
}

function SeatedRoom() {
  const { snapshot, user, now, receivedAt, roomSeat, camera, talk, videos, queueSetup } = useFrame();
  const room = snapshot?.room;
  const focus = snapshot?.focus;
  // Your seat's camera: for a desk on this browser's camera unless another computer is already feeding it, and always
  // for one that only takes its picture from here.
  const mode = findCameraMode(focus);
  const showsCamera = mode === "picture" || (mode === "track" && (camera.step !== "off" || focus?.camera_ok !== true || focus.camera_paused === true));
  const seats = listRoomSeats(room?.seats ?? [], user?.username, roomSeat.room);
  const rooms = describeRooms(room, roomSeat.room, roomSeat.last_room);
  const current = rooms.find((entry) => entry.mine);
  const summary = summarizeRoom(seats);
  const elapsed = Math.max(0, now - receivedAt);
  const nudger = useNudge(roomSeat.room);
  const [peeking, setPeeking] = useState<string | null>(null);
  // From 1280 px the frame pins your notepad to the right edge; below that it's a sheet behind a button.
  const wide = useMediaQuery(WIDE_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  // Layout A: every seat as big as the stage allows, which ends above the phone's dock.
  const stage = useRef<HTMLElement | null>(null);
  const stageSize = useStageSize(stage, phone ? 100 : 28);
  // Nothing is placed until the stage is measured, or every seat would glide in from a zero size.
  const boxes = stageSize.width > 0 ? placeSeats(seats.length, stageSize.width, stageSize.height, findSeatFit(seats.length, phone)) : [];
  const lone = boxes.length === 1 ? boxes[0] : undefined;
  // The one person you're talking to. Your mic stays on when you leave the page (the frame's useMicStops turns it off).
  const listener = talk.target == null || talk.target === EVERYONE ? null : (seats.find((seat) => seat.username === talk.target) ?? null);
  const canHear = (seat: Seat) => seat.here && seat.talk === true;
  const toggleTalk = (seat: Seat) => (talk.target === seat.username ? talk.stop() : talk.talkTo(seat.username));
  const describeTalk = (seat: Seat): SeatTalk => {
    const heard = talk.talking[seat.username];
    let described: SeatTalk = {};
    if (seat.username === user?.username) {
      described = talk.target == null ? {} : { chip: talk.target === EVERYONE ? "To everyone" : `To ${listener?.name ?? talk.target} only`, ring: "on" };
    } else {
      described = {
        chip: heard === "you" ? "To you" : heard === "everyone" ? "To everyone" : undefined,
        ring: heard != null ? "on" : talk.target === seat.username ? "soft" : undefined,
        mic: talk.supported === true && canHear(seat) ? { on: talk.target === seat.username, onToggle: () => toggleTalk(seat) } : undefined,
      };
    }
    return described;
  };
  // The peek follows the live seat, and closes if they leave the room.
  const peeked = seats.find((seat) => seat.username === peeking) ?? null;

  return (
    room != null && (
      <div className="room">
        <section className="room-head rise" aria-labelledby="room-total">
          <div className="room-head-main">
            {current != null && <RoomSwitcher rooms={rooms} current={current} onSit={(id) => void roomSeat.sit(id)} onLeave={() => startTransition(() => void roomSeat.leave())} />}
            <div className="room-total-row">
              <h1 id="room-total" className="room-total">
                {formatDuration(summary.focusSeconds)}
              </h1>
              <p className="room-caption">
                {summary.caption}
                {/* Only a desk on this browser's camera has a camera to keep on; on a phone it takes its own line. */}
                {focus?.camera_source === "browser" && <span className="room-hint"> · keep your camera on to count your focus</span>}
              </p>
            </div>
          </div>
          <div className="room-actions">
            {!wide && <NotepadSheet focus={focus} now={now} />}
            {!wide && <QueueSheet focus={focus} now={now} receivedAt={receivedAt} setup={queueSetup} />}
            <TalkControl talk={talk} targetName={listener?.name ?? null} />
          </div>
        </section>
        <section ref={stage} className="seats live" aria-label="Seats" style={{ height: stageSize.height }}>
          {seats.map((seat, index) => (
            <SeatCard
              box={boxes[index]}
              key={seat.username}
              seat={seat}
              mine={seat.username === user?.username}
              username={user?.username}
              elapsed={elapsed}
              now={now}
              nudger={nudger}
              onPeek={() => setPeeking(seat.username)}
              camera={seat.username === user?.username && showsCamera ? camera : undefined}
              goal={seat.username === user?.username && focus?.goal_minutes != null ? { seconds: focus.today.working_seconds, minutes: focus.goal_minutes } : undefined}
              talk={describeTalk(seat)}
              video={videos[seat.username]}
            />
          ))}
          {seats.length === 1 && (
            <p className="room-alone" style={lone == null ? undefined : { top: Math.min(lone.y + lone.height + 16, stageSize.height - 22) }}>
              Just you for now. Others show up here when they sit down.
            </p>
          )}
        </section>
        <PeekDialog seat={peeked} username={user?.username} nudger={nudger} now={now} elapsed={elapsed} onClose={() => setPeeking(null)} talk={peeked == null ? undefined : describeTalk(peeked).mic} />
      </div>
    )
  );
}
