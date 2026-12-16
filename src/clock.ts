// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The clock of the animations. Live it is the browser's clock; a video export gives its own, so every frame is a
// pure function of t and two renders of the same scene give the same clip (nothing depends on the wall clock).

/** Seconds, from any fixed start. */
export interface Clock {
  /** The time, in seconds. */
  now(): number
}

/** The browser's clock, in seconds. */
export const performanceClock: Clock = { now: () => performance.now() / 1000 };

/** A clock set by hand (an export sets it before each frame). */
export class ManualClock implements Clock {
  constructor(public time = 0) {}
  /** The time set last, in seconds (0 until set, unless given to the constructor). */
  now() { return this.time; }
  /** Sets the time, in seconds. */
  set(t: number) { this.time = t; }
}
