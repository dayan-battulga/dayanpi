import type { Hand } from "@/lib/vision/hands";

// dayanpi/vision/gestures.py for the browser: hand shapes into hand signs. The browser only reads the sign each check
// shows; the Pi holds it (the desk's GestureTracker).

export const PEACE = "peace";

const WRIST_JOINT = 0;
// Each finger's tip and middle joint. The thumb isn't read: peace ignores it.
const FINGER_JOINTS = { index: [8, 6], middle: [12, 10], ring: [16, 14], pinky: [20, 18] } as const;
const INDEX_KNUCKLE = 5;
const MIDDLE_KNUCKLE = 9;
// "v": the index and middle tips are at least this many times as far apart as their knuckles.
const V_SPREAD = 1.8;

export type HandPart = keyof typeof FINGER_JOINTS | "v";
export type HandShape = Record<HandPart, boolean>;

// One finger rule per sign: true = open, false = closed, a finger left out doesn't matter.
export const HAND_SIGNS: Record<string, Partial<HandShape>> = { [PEACE]: { index: true, middle: true, ring: false, pinky: false, v: true } };

// numpy's norm: the square root of the sum of squares, over the first `dimensions` numbers.
function measureDistance(first: number[], second: number[], dimensions: number): number {
  let sum = 0;
  for (let axis = 0; axis < dimensions; axis++) {
    sum += (first[axis] - second[axis]) ** 2;
  }
  const distance = Math.sqrt(sum);
  return distance;
}

// Each finger, open when its tip is farther from the wrist than its middle joint, plus "v". Distances, not
// directions, so a tilted hand reads the same; the V uses x and y only, since the depth is the noisiest number.
export function readHandShape(joints: number[][]): HandShape {
  const wrist = joints[WRIST_JOINT];
  const isOpen = (finger: keyof typeof FINGER_JOINTS) => {
    const [tip, middle] = FINGER_JOINTS[finger];
    return measureDistance(joints[tip], wrist, 3) > measureDistance(joints[middle], wrist, 3);
  };
  const tipGap = measureDistance(joints[FINGER_JOINTS.index[0]], joints[FINGER_JOINTS.middle[0]], 2);
  const knuckleGap = measureDistance(joints[INDEX_KNUCKLE], joints[MIDDLE_KNUCKLE], 2);
  const shape = {
    index: isOpen("index"),
    middle: isOpen("middle"),
    ring: isOpen("ring"),
    pinky: isOpen("pinky"),
    v: tipGap >= V_SPREAD * knuckleGap,
  };
  return shape;
}

// The first sign any hand makes, or null. A hand makes a sign when every part of its rule matches.
export function readSign(hands: Hand[]): string | null {
  let sign: string | null = null;
  for (const hand of hands) {
    const shape = readHandShape(hand.joints);
    sign ??= Object.keys(HAND_SIGNS).find((name) => Object.entries(HAND_SIGNS[name]).every(([part, wanted]) => shape[part as HandPart] === wanted)) ?? null;
  }
  return sign;
}
