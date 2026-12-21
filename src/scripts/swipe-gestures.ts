// Turns a stream of horizontal wheel events into discrete swipes.
//
// A trackpad swipe is a short burst from the finger followed by a second or
// more of momentum events. One swipe should count once, however hard it was,
// and a second swipe should count even if it starts while the first one's
// momentum is still arriving.
//
// Momentum only ever slows down, so a new swipe shows up as speed picking up
// again. Raw deltas are too noisy for that: events are sometimes delivered
// late and carry two or more frames' worth of movement. So this works on
// speed (delta over elapsed time), lightly smoothed.

export interface SwipeGestures {
  /**
   * Feed every horizontal wheel event. Returns how the event should be used:
   * - "move": part of a live swipe, the strip should follow it
   * - "commit": this event carried the swipe past the threshold
   * - "ignore": leftover momentum from a swipe that already counted
   */
  feed(deltaX: number, time: number): "move" | "commit" | "ignore";
  /** Movement of the live swipe so far, in px. */
  readonly travelled: number;
  /** True while events belong to a swipe that has started or just counted. */
  readonly active: boolean;
  /** Forget everything (the stream went quiet, or the page changed). */
  reset(): void;
}

export interface SwipeOptions {
  /** px of movement that make a swipe count. */
  distance: number;
  /** A gap this long (ms) between events ends the gesture. */
  idleMs: number;
}

const SMOOTHING = 0.4; // weight of the newest speed sample
const DIED_DOWN = 0.5; // momentum must fall below this share of its peak...
const PICK_UP = 1.8; // ...and then rise by this factor from its lowest
const MIN_PICK_UP = 0.35; // px/ms, so a noisy near-zero tail cannot qualify
const CONFIRM_EVENTS = 2; // consecutive events that must agree
// Momentum arrives every frame. A pause this long (ms) in the middle of it
// means a finger landed on the trackpad and stopped it.
const TOUCHDOWN_GAP = 20;

export function createSwipeGestures({
  distance,
  idleMs,
}: SwipeOptions): SwipeGestures {
  let travelled = 0;
  let spent = false; // the current swipe has already counted
  let lastTime = -Infinity;
  let direction = 0;

  let speed = 0; // smoothed, px/ms
  let peak = 0; // highest speed of the current swipe
  let trough = Infinity; // lowest speed since that peak
  let confirming = 0;
  let dipped = false; // speed has fallen far enough for a rise to mean a new swipe

  function reset() {
    travelled = 0;
    spent = false;
    direction = 0;
    speed = 0;
    peak = 0;
    trough = Infinity;
    confirming = 0;
    dipped = false;
  }

  function startSwipe() {
    travelled = 0;
    spent = false;
    peak = speed;
    trough = speed;
    confirming = 0;
    dipped = false;
  }

  /** While spent: is this event a fresh swipe rather than momentum? */
  function looksFresh(sign: number): boolean {
    trough = Math.min(trough, speed);
    if (trough <= peak * DIED_DOWN) dipped = true;

    if (speed > peak && !dipped) {
      // Faster than ever with no dip in between: the same swipe, still
      // speeding up after it counted
      peak = speed;
      trough = speed;
      confirming = 0;
      return false;
    }

    const reversed = sign !== direction;
    const pickedUp =
      dipped &&
      speed >= Math.max(trough * PICK_UP, trough + MIN_PICK_UP);

    confirming = reversed || pickedUp ? confirming + 1 : 0;
    return confirming >= CONFIRM_EVENTS;
  }

  return {
    get travelled() {
      return travelled;
    },
    get active() {
      return spent || travelled !== 0;
    },
    reset,

    feed(deltaX, time) {
      const elapsed = time - lastTime;
      lastTime = time;
      if (elapsed > idleMs) reset();

      // Late events carry extra movement; dividing by time cancels that out
      const dt = Math.min(Math.max(elapsed, 4), 50);
      const sample = Math.abs(deltaX) / dt;

      if (spent && elapsed >= TOUCHDOWN_GAP && sample <= speed * DIED_DOWN) {
        // A pause followed by a slow start: a finger at rest beginning to
        // move. (An event that merely arrived late is as fast as before.)
        speed = sample;
        trough = Math.min(trough, sample);
        dipped = true;
      } else {
        speed = speed === 0 ? sample : speed + (sample - speed) * SMOOTHING;
      }

      const sign = deltaX > 0 ? 1 : -1;

      if (spent) {
        if (!looksFresh(sign)) return "ignore";
        startSwipe();
      }

      direction = sign;
      peak = Math.max(peak, speed);
      travelled += deltaX;

      if (Math.abs(travelled) >= distance) {
        spent = true;
        trough = speed;
        confirming = 0;
        dipped = false;
        return "commit";
      }
      return "move";
    },
  };
}
