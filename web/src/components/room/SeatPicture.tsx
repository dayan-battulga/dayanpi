import { useEffect, useRef, useState, type ReactNode } from "react";
import { MultipartFrames } from "@/lib/livePicture";

const FRAMES_KEPT = 2; // the one fading in, over the one it replaces
const COVER_MS = 450; // .seat-video's 0.4 s fade, and a little: the picture underneath goes once it's covered
const LIVE_RETRY_MS = 3000; // the live stream ended or was refused while the seat still says live: try again
const LIVE_STALE_MS = 2000; // no live frame for this long: back to the picture
const FRAME_CHECK_MS = 1000; // how often a smooth video's frame count is read
const STALE_CHECKS = 2; // that many checks in a row without a new frame of theirs: back to the picture

interface Frame {
  at: number;
  url: string;
}

// Someone's once-a-second picture, from /api/people/<username>/picture. Each new frame (a new `at` on the stream) fades
// in over the last one, so it reads as a calm live photo. Mount it only while the seat says there's a picture: it
// fetches nothing else, and unmounting lets go of every frame. mirrored: it's you, so you see yourself as in a mirror;
// only on screen, since the Pi's picture itself (what everyone else gets) is the true way round.
export function SeatPicture({ username, at, mirrored = false }: { username: string; at: number; mirrored?: boolean }) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const held = useRef<Frame[]>([]);

  useEffect(() => {
    let current = true;
    void fetch(`/api/people/${encodeURIComponent(username)}/picture?at=${at}`, { cache: "no-store" })
      .then(async (response) => {
        if (current && response.ok) {
          const frame = { at, url: URL.createObjectURL(await response.blob()) };
          setFrames((before) => [...before.slice(1 - FRAMES_KEPT), frame]);
        }
      })
      .catch(() => {
        // Gone (hidden, away, too old) or offline for a moment: the last frame stays until the seat says otherwise.
      });
    return () => {
      current = false;
    };
  }, [username, at]);

  // Frees each frame once it's off the stack, and all of them when the picture goes.
  useEffect(() => {
    held.current.filter((frame) => !frames.includes(frame)).forEach((frame) => URL.revokeObjectURL(frame.url));
    held.current = frames;
  }, [frames]);
  useEffect(() => () => held.current.forEach((frame) => URL.revokeObjectURL(frame.url)), []);

  return (
    <span className="seat-picture" aria-hidden="true">
      {frames.map((frame) => (
        <img key={frame.at} className={mirrored ? "seat-picture-frame is-mirrored" : "seat-picture-frame"} src={frame.url} alt="" />
      ))}
    </span>
  );
}

// Whether the picture under a video can go: once the video has played long enough to fade in over it, so the swap never
// shows the bare seat in between. Back at once when the video stops.
function useCovered(playing: boolean): boolean {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    const timer = playing ? window.setTimeout(() => setCovered(true), COVER_MS) : undefined;
    if (!playing) {
      setCovered(false);
    }
    return () => window.clearTimeout(timer);
  }, [playing]);
  return covered && playing;
}

// Someone's smooth video (hooks/useSmoothVideo): their camera, straight from their browser, fading in over their
// picture once it plays and back to the picture whenever it stops (their camera dropped, the connection's gone). A
// sender that stops sending (replaceTrack(null)) never mutes the track here, so the frames themselves have to keep
// coming: otherwise their last frame would stay up, frozen, over the picture.
export function SeatVideo({ stream, children }: { stream: MediaStream; children: ReactNode }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const element = video.current;
    const [track] = stream.getVideoTracks();
    let frames: number | null = null;
    let still = 0; // checks in a row that saw no new frame
    // null where the browser can't count them, which leaves it to the track's own events, as before.
    const countFrames = () => (typeof element?.getVideoPlaybackQuality === "function" ? element.getVideoPlaybackQuality().totalVideoFrames : null);
    const check = () => {
      const counted = countFrames();
      if (counted !== frames) {
        frames = counted;
        still = 0;
      }
      const moving = frames === null || still < STALE_CHECKS;
      setPlaying(track != null && !track.muted && track.readyState === "live" && (element?.readyState ?? 0) >= 2 && moving);
    };
    const timer = window.setInterval(() => {
      still += 1;
      check();
    }, FRAME_CHECK_MS);
    if (element != null) {
      element.srcObject = stream;
      element.addEventListener("playing", check);
      element.addEventListener("emptied", check);
    }
    track?.addEventListener("mute", check);
    track?.addEventListener("unmute", check);
    track?.addEventListener("ended", check);
    check();
    return () => {
      window.clearInterval(timer);
      element?.removeEventListener("playing", check);
      element?.removeEventListener("emptied", check);
      track?.removeEventListener("mute", check);
      track?.removeEventListener("unmute", check);
      track?.removeEventListener("ended", check);
    };
  }, [stream]);

  const covered = useCovered(playing);
  return (
    <>
      {!covered && children}
      <span className="seat-picture" aria-hidden="true">
        <video ref={video} className="seat-picture-frame seat-video" data-playing={playing || undefined} autoPlay muted playsInline />
      </span>
    </>
  );
}

// A seat streaming live from the Pi (seat.picture.live: smooth video on, and the owner's picture from a Pi camera): the
// same small picture ten times a second, read off one /api/people/<username>/live response and drawn on a canvas,
// fading in over the once-a-second picture and back to it whenever the frames stop. Only the newest frame is decoded,
// so a slow computer skips frames instead of falling behind.
export function SeatLive({ username, mirrored = false, children }: { username: string; mirrored?: boolean; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    let retry: number | undefined;
    let stale: number | undefined;
    let waiting: Uint8Array<ArrayBuffer> | null = null;
    let drawing = false;

    const drawWaiting = async () => {
      drawing = true;
      while (waiting !== null && !stop.signal.aborted) {
        const jpeg: Uint8Array<ArrayBuffer> = waiting;
        waiting = null;
        const bitmap = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" })).catch(() => null);
        const element = canvas.current;
        if (bitmap !== null && element !== null && !stop.signal.aborted) {
          if (element.width !== bitmap.width || element.height !== bitmap.height) {
            element.width = bitmap.width;
            element.height = bitmap.height;
          }
          element.getContext("2d")?.drawImage(bitmap, 0, 0);
          setPlaying(true);
          window.clearTimeout(stale);
          stale = window.setTimeout(() => setPlaying(false), LIVE_STALE_MS);
        }
        bitmap?.close();
      }
      drawing = false;
    };

    const watch = async () => {
      const frames = new MultipartFrames();
      try {
        const response = await fetch(`/api/people/${encodeURIComponent(username)}/live`, { cache: "no-store", signal: stop.signal });
        const reader = response.ok ? response.body?.getReader() : undefined;
        for (let read = await reader?.read(); read !== undefined && !read.done; read = await reader?.read()) {
          waiting = frames.push(read.value).at(-1) ?? waiting;
          if (!drawing) {
            void drawWaiting();
          }
        }
      } catch {
        // Offline for a moment, or the seat went: the retry below, or the unmount, takes it from here.
      }
      if (!stop.signal.aborted) {
        retry = window.setTimeout(() => void watch(), LIVE_RETRY_MS);
      }
    };

    void watch();
    return () => {
      stop.abort();
      window.clearTimeout(retry);
      window.clearTimeout(stale);
    };
  }, [username]);

  const covered = useCovered(playing);
  return (
    <>
      {!covered && children}
      <span className="seat-picture" aria-hidden="true">
        <canvas ref={canvas} className={mirrored ? "seat-picture-frame seat-video is-mirrored" : "seat-picture-frame seat-video"} data-playing={playing || undefined} />
      </span>
    </>
  );
}

// What a seat shows of someone's camera, wherever their picture appears: live from the Pi when the seat says so, else
// the once-a-second picture. Mount it only while seat.picture is set.
export function SharedPicture({ username, picture, mirrored = false }: { username: string; picture: { at: number; live?: boolean }; mirrored?: boolean }) {
  const still = <SeatPicture username={username} at={picture.at} mirrored={mirrored} />;
  return picture.live === true ? (
    <SeatLive username={username} mirrored={mirrored}>
      {still}
    </SeatLive>
  ) : (
    still
  );
}
