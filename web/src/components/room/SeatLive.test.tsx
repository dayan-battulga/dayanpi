import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SharedPicture } from "@/components/room/SeatPicture";

const PICTURE = { at: 1_794_877_937.6 };
const encode = (text: string) => new TextEncoder().encode(text);
// app.build_frame_part's shape, around a stand-in JPEG (createImageBitmap is faked, so the bytes don't matter).
const part = () => new Uint8Array([...encode("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\n"), 0xff, 0xd8, 0xff, 0xd9, 13, 10]);

// One live response the test feeds part by part, and ends.
function makeLiveResponse() {
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({ start: (controller) => void (feed = controller) });
  const close = () => {
    try {
      feed?.close();
    } catch {
      // already closed
    }
  };
  return {
    response: { ok: true, status: 200, body } as unknown as Response,
    send: async () => act(async () => feed?.enqueue(part())),
    end: async () => act(async () => close()),
    close,
  };
}

const drawn = vi.fn();
const fetches: string[] = [];
let responses: ReturnType<typeof makeLiveResponse>[] = [];

function serve() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      fetches.push(url);
      const live = url.endsWith("/live") ? makeLiveResponse() : null;
      if (live !== null) {
        responses.push(live);
        init?.signal?.addEventListener("abort", live.close);
      }
      return live?.response ?? { ok: false, status: 404 };
    }),
  );
}

const canvas = () => document.querySelector("canvas.seat-video");
const still = () => document.querySelector("img, .seat-picture:not(:has(canvas))");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 640, height: 360, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: drawn } as unknown as CanvasRenderingContext2D);
  serve();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  drawn.mockClear();
  fetches.length = 0;
  responses = [];
});

it("streams a live seat from the Pi over its picture, which goes once the frames have faded in and comes back when they stop", async () => {
  render(<SharedPicture username="dayan" picture={{ ...PICTURE, live: true }} mirrored />);
  await act(async () => undefined);
  expect(fetches).toContain("/api/people/dayan/live");
  expect(canvas()).not.toHaveAttribute("data-playing");
  expect(canvas()).toHaveClass("is-mirrored");
  expect(still()).not.toBeNull(); // the once-a-second picture until a frame comes

  await responses[0].send();
  expect(drawn).toHaveBeenCalledTimes(1);
  expect(canvas()).toHaveAttribute("width", "640");
  expect(canvas()).toHaveAttribute("data-playing");
  expect(still()).not.toBeNull(); // still under the canvas while it fades in
  await act(async () => vi.advanceTimersByTime(500));
  expect(still()).toBeNull();

  await act(async () => vi.advanceTimersByTime(1600));
  expect(canvas()).not.toHaveAttribute("data-playing"); // two seconds without a frame
  expect(still()).not.toBeNull();
});

it("tries again a few seconds after the stream ends, and lets go of it when the seat stops being live", async () => {
  const { rerender } = render(<SharedPicture username="dayan" picture={{ ...PICTURE, live: true }} />);
  await act(async () => undefined);
  await responses[0].send();
  await responses[0].end();
  expect(responses).toHaveLength(1);
  await act(async () => vi.advanceTimersByTime(3000));
  expect(responses).toHaveLength(2);

  rerender(<SharedPicture username="dayan" picture={PICTURE} />);
  await act(async () => vi.advanceTimersByTime(10_000));
  expect(canvas()).toBeNull();
  expect(responses).toHaveLength(2);
  expect(screen.queryByRole("img")).toBeNull(); // the picture's frame only shows once its fetch answers
});

it("never opens the live stream for a seat that isn't live", async () => {
  render(<SharedPicture username="sam" picture={PICTURE} />);
  await act(async () => undefined);
  expect(fetches).toEqual([`/api/people/sam/picture?at=${PICTURE.at}`]);
  expect(canvas()).toBeNull();
});
