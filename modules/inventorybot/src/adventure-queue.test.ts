import { ANSWER_WINDOW_MS } from '@megabottron1999/turns/turn-parser.ts';
import { describe, expect, it } from 'vitest';
import { GROUP } from '#test/run.ts';
import {
  AdventureQueue,
  COOLDOWN_WITHIN_MS,
  MAX_DECIDED,
  MAX_HELD,
  MAX_KNOWN,
  MAX_QUEUED,
  mayDraw,
} from './adventure-queue.ts';

const T = 1_000_000_000;
const OTHER = '-1001000000002';

/** A queue where the bot has named `players` in the group, at `T - 60 s`. */
function queue(...players: string[]): AdventureQueue {
  const q = new AdventureQueue();
  for (const p of players) q.named(GROUP, p, T - 60_000, false);
  return q;
}

/** The owner's `/avventura`, mario_r's, at `t`. */
const mine = (t: number, id?: string) => ({ player: 'mario_r', owner: true, t, id });
/** Another player's `/avventura`, at `t`. */
const theirs = (player: string, t: number, id?: string) => ({ player, owner: false, t, id });

describe('mayDraw', () => {
  it('takes a cooldown at most 5 s after its command, in its second too, never before it', () => {
    expect(COOLDOWN_WITHIN_MS).toBe(5_000);
    expect(mayDraw(T, T + 5_000)).toBe(true);
    expect(mayDraw(T, T + 5_001)).toBe(false);
    // A message's date is its whole second: a cooldown in its command's second is dated before.
    expect(mayDraw(T + 400, T)).toBe(true);
    expect(mayDraw(T + 1_000, T)).toBe(false);
  });
});

describe('the adventure queue', () => {
  it("pairs the owner's cooldown after another known player's, each with its own", () => {
    const q = queue('lucia_b', 'mario_r');
    q.asked(GROUP, theirs('lucia_b', T));
    q.asked(GROUP, mine(T + 1_000));
    q.cooldown(GROUP, T + 2_000, 'a');
    q.cooldown(GROUP, T + 2_000, 'b');
    expect(q.pairedTo('a')).toBeUndefined();
    expect(q.pairedTo('b')).toBe(T + 1_000);
    // Decided once: offered again, the same answer.
    expect(q.pairedTo('b')).toBe(T + 1_000);
    expect(q.waiting(GROUP)).toEqual([]);
  });

  it('never gives a ghost, a sender the bot never answered, the owner’s cooldown', () => {
    const q = queue('mario_r');
    q.asked(GROUP, theirs('gino_x', T));
    q.asked(GROUP, theirs('', T));
    q.asked(GROUP, mine(T + 500));
    q.cooldown(GROUP, T + 1_000, 'a');
    expect(q.pairedTo('a')).toBe(T + 500);
    // The owner before the account knows their username: no one's.
    const unknown = queue('mario_r');
    unknown.asked(GROUP, { player: '', owner: true, t: T });
    unknown.cooldown(GROUP, T + 1_000, 'a');
    expect(unknown.pairedTo('a')).toBeUndefined();
  });

  it('stops counting a known player whose command drew no answer, until named again', () => {
    const q = queue('lucia_b', 'mario_r');
    q.asked(GROUP, theirs('lucia_b', T));
    // Past the answer window, unanswered: lucia_b counts no more.
    const later = T + ANSWER_WINDOW_MS + 1_000;
    q.asked(GROUP, theirs('lucia_b', later));
    q.asked(GROUP, mine(later + 500));
    q.cooldown(GROUP, later + 1_000, 'a');
    expect(q.pairedTo('a')).toBe(later + 500);
    // Named again (a reply that is no drop): she counts, her command before the owner's.
    q.named(GROUP, 'lucia_b', later + 2_000, false);
    q.asked(GROUP, mine(later + 3_000));
    q.cooldown(GROUP, later + 4_000, 'b');
    expect(q.pairedTo('b')).toBeUndefined();
    // A player named after their command, which then expired, still counts.
    const q2 = queue('lucia_b', 'mario_r');
    q2.asked(GROUP, theirs('lucia_b', T));
    q2.named(GROUP, 'lucia_b', T + 1_000, false);
    q2.asked(GROUP, theirs('lucia_b', later));
    q2.asked(GROUP, mine(later + 500));
    q2.cooldown(GROUP, later + 1_000, 'a');
    expect(q2.pairedTo('a')).toBeUndefined();
  });

  it('pairs nothing beyond 5 s, nor a command sent after the cooldown', () => {
    const q = queue('mario_r');
    q.asked(GROUP, mine(T));
    q.cooldown(GROUP, T + 5_001, 'a');
    expect(q.pairedTo('a')).toBeUndefined();
    q.asked(GROUP, mine(T + 7_000));
    q.cooldown(GROUP, T + 5_500, 'b');
    expect(q.pairedTo('b')).toBeUndefined();
    // The commands stay, for a cooldown in time.
    expect(q.waiting(GROUP)).toHaveLength(2);
  });

  it("takes a drop's player's oldest command, and theirs only", () => {
    const q = queue('lucia_b', 'mario_r');
    q.asked(GROUP, theirs('lucia_b', T));
    q.asked(GROUP, mine(T + 500));
    q.asked(GROUP, theirs('lucia_b', T + 600));
    q.named(GROUP, 'lucia_b', T + 1_000, true);
    expect(q.waiting(GROUP).map((a) => [a.player, a.t])).toEqual([
      ['mario_r', T + 500],
      ['lucia_b', T + 600],
    ]);
    // Each chat its own: a drop in another names no command here.
    q.named(OTHER, 'mario_r', T + 1_000, true);
    expect(q.waiting(GROUP)).toHaveLength(2);
    expect(q.waiting(OTHER)).toEqual([]);
  });

  it('counts a command told twice once, and keeps them in the order sent', () => {
    const q = queue('mario_r');
    q.asked(GROUP, mine(T, '7'));
    q.asked(GROUP, mine(T, '7'));
    q.asked(GROUP, theirs('lucia_b', T + 1_000));
    // A send told late goes before the commands heard since.
    q.asked(GROUP, mine(T + 500));
    expect(q.waiting(GROUP).map((a) => a.t)).toEqual([T, T + 500, T + 1_000]);
  });

  it("holds a cooldown that found nothing for the owner's send told late", () => {
    const q = queue('mario_r');
    q.cooldown(GROUP, T + 1_000, 'a');
    expect(q.pairedTo('a')).toBeUndefined();
    // Another's told then does not take it; the owner's, sent before it, does, and waits no more.
    q.asked(GROUP, theirs('lucia_b', T + 200));
    q.asked(GROUP, mine(T + 900));
    expect(q.pairedTo('a')).toBe(T + 900);
    expect(q.pairedTo('a')).toBe(T + 900);
    expect(q.waiting(GROUP).map((a) => a.player)).toEqual(['lucia_b']);
    // Past its hold, a cooldown is no longer taken.
    q.cooldown(GROUP, T + 10_000, 'b');
    q.named(GROUP, 'lucia_b', T + 12_001, false);
    q.asked(GROUP, mine(T + 9_500));
    expect(q.pairedTo('b')).toBeUndefined();
  });

  it("keeps the owner's pairing of two cooldowns alike in one second", () => {
    const q = queue('lucia_b', 'mario_r');
    q.asked(GROUP, mine(T));
    q.asked(GROUP, theirs('lucia_b', T + 100));
    q.cooldown(GROUP, T + 1_000, 'a');
    q.cooldown(GROUP, T + 1_000, 'a');
    expect(q.pairedTo('a')).toBe(T);
  });

  it('holds to its bounds', () => {
    const q = queue('mario_r');
    for (let i = 0; i < MAX_QUEUED + 5; i++) q.asked(GROUP, theirs('lucia_b', T + i));
    expect(q.waiting(GROUP)).toHaveLength(MAX_QUEUED);
    expect(q.waiting(GROUP)[0]?.t).toBe(T + 5);
    // Known players: the least recently named dropped first, the owner among them.
    const k = new AdventureQueue();
    k.named(GROUP, 'mario_r', T, false);
    for (let i = 0; i < MAX_KNOWN; i++) k.named(GROUP, `p${i}`, T, false);
    k.asked(GROUP, mine(T + 1_000));
    k.cooldown(GROUP, T + 2_000, 'a');
    expect(k.pairedTo('a')).toBeUndefined();
    // Decisions: the oldest forgotten.
    const d = queue('mario_r');
    for (let i = 0; i <= MAX_DECIDED; i++) {
      d.asked(GROUP, mine(T + i * 10));
      d.cooldown(GROUP, T + i * 10, `c${i}`);
    }
    expect(d.pairedTo('c0')).toBeUndefined();
    expect(d.pairedTo(`c${MAX_DECIDED}`)).toBe(T + MAX_DECIDED * 10);
    // Held cooldowns: the oldest given up.
    const h = queue('mario_r');
    for (let i = 0; i <= MAX_HELD; i++) h.cooldown(GROUP, T, `h${i}`);
    h.asked(GROUP, mine(T));
    expect(h.pairedTo('h0')).toBeUndefined();
    expect(h.pairedTo('h1')).toBe(T);
  });
});
