import { expect, it, vi } from "vitest";
import { MY_VOICE, listenLevel, measureLoudness, publishLevel } from "@/lib/talkLevel";

const tone = (amplitude: number) => Float32Array.from({ length: 960 }, (_, index) => amplitude * Math.sin(index / 5));

it("rests at silence, fills at a loud voice, and moves through the middle for a normal one", () => {
  expect(measureLoudness(new Float32Array(960))).toBe(0);
  expect(measureLoudness(new Float32Array(0))).toBe(0);
  expect(measureLoudness(tone(0.0005))).toBe(0); // under -60 dB: room noise
  expect(measureLoudness(tone(0.9))).toBe(1);
  const speaking = measureLoudness(tone(0.05)); // about -29 dB
  expect(speaking).toBeGreaterThan(0.5);
  expect(speaking).toBeLessThan(0.8);
});

it("tells each voice's listeners only about that voice, until they stop listening", () => {
  const mine = vi.fn();
  const sams = vi.fn();
  const stopMine = listenLevel(MY_VOICE, mine);
  listenLevel("sam", sams);
  publishLevel(MY_VOICE, 0.4);
  publishLevel("alex", 0.9);
  expect(mine).toHaveBeenCalledExactlyOnceWith(0.4);
  expect(sams).not.toHaveBeenCalled();
  stopMine();
  publishLevel(MY_VOICE, 0.7);
  expect(mine).toHaveBeenCalledOnce();
});
