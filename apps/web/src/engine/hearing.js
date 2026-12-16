// Who you hear, and how loud. Plain functions with no browser or engine
// state, so the rules are easy to test (hearing.test.mjs).
//
//  - A meeting room is private: everyone inside hears everyone, full volume.
//  - A room with a stage (town hall) is an auditorium: whoever stands on the
//    stage is heard by the whole room at full volume; everyone else fades
//    with distance, so the audience can whisper.
//  - In the open office you hear people within NEAR px, fading with distance.
//  - Focus blocks calls in the open office, both ways. Rooms still connect,
//    since walking into one is a choice.

export const NEAR = 64; // px: a call starts closer than this
export const SLACK = 24; // px: a call already going lasts this much further, so it doesn't flicker at the edge
export const FULL = 24; // px: full volume this close

const inRect = (r, x, y) => !!r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** True when (x, y) is on the stage of room (if it has one). */
export const onStage = (room, x, y) => !!room && inRect(room.stage, x, y);

/** Volume for a voice d px away: 1 up close, easing to 0 where the call drops. */
export function falloff(d) {
  const g = Math.max(0, Math.min(1, (NEAR + SLACK - d) / (NEAR + SLACK - FULL)));
  return g * g * (3 - 2 * g);
}

/** True when Focus (yours or theirs) keeps you from hearing person p. */
export const focusBlocks = (me, p) => !(me.room && p.room === me.room) && (me.status === 'focus' || p.status === 'focus');

/**
 * Works out the calls you should be in.
 * me: { x, y, room, status }; people: [{ id, x, y, room, status }] with their
 * latest reported spot; room: your room's geometry (with .stage) or null;
 * connected: ids you are already talking to (for the slack).
 */
export function hearing(me, people, room, connected = new Set()) {
  const ids = [], gains = {}, blocked = [], spotlight = [];
  for (const p of people) {
    const d = Math.hypot(p.x - me.x, p.y - me.y);
    if (me.room) {
      if (p.room !== me.room) continue;
      const lit = onStage(room, p.x, p.y);
      if (lit) spotlight.push(p.id);
      ids.push(p.id);
      gains[p.id] = room && room.stage && !lit ? falloff(d) : 1;
    } else if (!p.room && d < (connected.has(p.id) ? NEAR + SLACK : NEAR)) {
      if (focusBlocks(me, p)) blocked.push(p.id);
      else { ids.push(p.id); gains[p.id] = falloff(d); }
    }
  }
  ids.sort(); blocked.sort();
  return { ids, gains, blocked, spotlight, onStage: onStage(room, me.x, me.y) };
}
