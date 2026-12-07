import { expect, it } from "vitest";
import { MultipartFrames } from "@/lib/livePicture";

const encode = (text: string) => new TextEncoder().encode(text);
// app.build_frame_part's shape.
const part = (jpeg: number[]) => new Uint8Array([...encode(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`), ...jpeg, 13, 10]);

it("reads each JPEG of the live seat's stream whole, however its bytes are split", () => {
  const first = [0xff, 0xd8, 13, 10, 13, 10, 0xff, 0xd9]; // a blank line inside a JPEG is just bytes
  const second = [0xff, 0xd8, 1, 2, 3, 0xff, 0xd9];
  const stream = new Uint8Array([...part(first), ...part(second)]);
  for (let size = 1; size <= stream.length; size++) {
    const frames = new MultipartFrames();
    const read: number[][] = [];
    for (let at = 0; at < stream.length; at += size) {
      frames.push(stream.subarray(at, at + size)).forEach((frame) => read.push([...frame]));
    }
    expect(read).toEqual([first, second]);
  }
});

it("waits for the rest of a part", () => {
  const frames = new MultipartFrames();
  const whole = part([0xff, 0xd8, 9, 0xff, 0xd9]);
  expect(frames.push(whole.subarray(0, whole.length - 4))).toEqual([]);
  expect(frames.push(whole.subarray(whole.length - 4)).map((frame) => [...frame])).toEqual([[0xff, 0xd8, 9, 0xff, 0xd9]]);
});
