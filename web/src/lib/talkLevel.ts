// How loud each voice is right now, from 0 to 1: your own mic as MY_VOICE, everyone else by username. The mic and the
// player write it about 50 times a second while there's sound to read, and the sound bars put it straight into a CSS
// variable, so nothing re-renders for it.

export const MY_VOICE = " me"; // no username has a space in it

const QUIET_DB = -60; // at or below this the bars rest
const LOUD_DB = -15; // at or above this they're full

type LevelListener = (level: number) => void;

const listeners = new Map<string, Set<LevelListener>>();

// Decibels rather than the raw level, so a normal speaking voice moves the bars through most of their range.
export function measureLoudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  const rms = samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
  const decibels = rms > 0 ? 20 * Math.log10(rms) : QUIET_DB;
  return Math.min(1, Math.max(0, (decibels - QUIET_DB) / (LOUD_DB - QUIET_DB)));
}

export function publishLevel(voice: string, level: number): void {
  listeners.get(voice)?.forEach((listener) => listener(level));
}

// Returns how to stop listening.
export function listenLevel(voice: string, listener: LevelListener): () => void {
  const forVoice = listeners.get(voice) ?? new Set<LevelListener>();
  forVoice.add(listener);
  listeners.set(voice, forVoice);
  return () => {
    forVoice.delete(listener);
    if (forVoice.size === 0) {
      listeners.delete(voice);
    }
  };
}
