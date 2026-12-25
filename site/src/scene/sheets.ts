// the printout torn apart. every page is a sheet of its own then, and goes to where it belongs
// when the reviews are sorted by one thing or another.
import { ease, FLOATS, PAGE, ROWS } from "./strip";

export interface Spot {
  x: number;
  y: number;
  z: number;
  turn: number;
  // whether the number next to the picture counts this one
  counted: boolean;
}

// a spot for every page. the first row is at 0 and the next ones are behind it
export type Floor = readonly Spot[];

// from one sheet to the next beside it, and to the next behind it
export const BESIDE = 1.09;
export const BEHIND = PAGE + 0.08;
const APART = 0.42;
const FLAT = 0.006;

// put down by hand, by the same hand every time. from -1 to 1
function untidy(seed: number): number {
  const x = Math.sin((seed + 1) * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function put(page: number, x: number, z: number, counted: boolean): Spot {
  return {
    x: x + untidy(page) * 0.02,
    y: FLAT,
    z: z + untidy(page + 60) * 0.016,
    turn: untidy(page + 120) * 0.024,
    counted,
  };
}

// a column to a day, the busiest one in the middle
export function byDay(days: readonly number[], counted: ReadonlySet<number>): Floor {
  const reached = new Map<number, number>();
  for (const day of days) {
    reached.set(day, (reached.get(day) ?? 0) + 1);
  }
  const [busiest = 0] = [...reached].reduce((most, next) => (next[1] > most[1] ? next : most), [0, 0]);
  const before = new Map<number, number>();
  return days.map((day, page) => {
    const row = before.get(day) ?? 0;
    before.set(day, row + 1);
    return put(page, (day - busiest) * BESIDE, -row * BEHIND, counted.has(page));
  });
}

// one block behind the other, the first one nearest
export function inBlocks(blocks: readonly (readonly number[])[], across: number, counted: ReadonlySet<number>, from = 0): Floor {
  const spots: Spot[] = [];
  let z = from;
  for (const block of blocks) {
    block.forEach((page, index) => {
      const column = (index % across) - (across - 1) / 2;
      spots[page] = put(page, column * BESIDE, z - Math.floor(index / across) * BEHIND, counted.has(page));
    });
    z -= Math.ceil(block.length / across) * BEHIND + APART;
  }
  return spots;
}

// the ones that are the same in a row over one another, like a hand of cards, and the rest behind
export function fanned(same: readonly number[], rest: readonly number[], across: number): Floor {
  const spots = [...inBlocks([rest], across, new Set(), -BEHIND - APART)];
  same.forEach((page, index) => {
    const along = index - (same.length - 1) / 2;
    spots[page] = {
      x: along * 0.42,
      y: FLAT + index * 0.012,
      z: Math.abs(along) * -0.012 + untidy(page) * 0.01,
      turn: along * 0.008 + untidy(page + 120) * 0.012,
      counted: true,
    };
  });
  return spots;
}

const FLIGHT = 1.1;
const SPREAD = 0.65;
// x y z, heading, how much of the strip's shape it still has, how much of the light it gets
const POSE = 6;
const STRIP = [0, 0, 0, 0, 1, 1] as const;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class Sheets {
  private floor: Floor | null = null;
  private since = -Infinity;
  private readonly from: Float32Array;
  private readonly now: Float32Array;

  constructor(
    readonly pages: number,
    // where on the floor the first row is
    private readonly origin: readonly [number, number],
  ) {
    this.now = new Float32Array(pages * POSE);
    for (let page = 0; page < pages; page += 1) {
      this.now.set(STRIP, page * POSE);
    }
    this.from = this.now.slice();
  }

  // null puts the strip back together. from the beginning of time is without the flight
  send(floor: Floor | null, time: number): void {
    if (floor === this.floor) {
      return;
    }
    this.from.set(this.now);
    this.floor = floor;
    this.since = time;
  }

  // where they are going, at once
  settle(): void {
    this.since = -Infinity;
  }

  moving(time: number): boolean {
    return time < this.since + FLIGHT + SPREAD;
  }

  // takes the strip as it is and moves the pages that are not part of it
  place(rows: Float32Array, time: number): void {
    const { from, now, floor, origin } = this;
    const step = PAGE / (ROWS - 1);
    const middle = (ROWS - 1) / 2;
    for (let page = 0; page < this.pages; page += 1) {
      const at = page * POSE;
      const first = page * ROWS * FLOATS;
      const spot = floor?.[page];
      if (spot === undefined && from[at + 4] === 1) {
        now.set(STRIP, at);
        continue;
      }
      const wait = SPREAD * (0.55 * (page / this.pages) + 0.45 * (untidy(page + 7) * 0.5 + 0.5));
      const e = ease((time - this.since - wait) / FLIGHT);
      // the strip goes on moving while pages come and go
      const centre = first + middle * FLOATS;
      const strip = [rows[centre]!, rows[centre + 1]!, rows[centre + 2]!, rows[centre + 5]!, 1, 1];
      const start = from[at + 4] === 1 ? strip : from.subarray(at, at + POSE);
      const end = spot === undefined
        ? strip
        : [origin[0] + spot.x, spot.y, origin[1] + spot.z, spot.turn, 0, spot.counted ? 1 : 0];
      for (let k = 0; k < POSE; k += 1) {
        now[at + k] = mix(start[k]!, end[k]!, e);
      }
      if (now[at + 4] === 1) {
        continue;
      }
      const flying = Math.sin(e * Math.PI);
      const far = Math.hypot(end[0]! - start[0]!, end[2]! - start[2]!);
      now[at + 1]! += flying * Math.min(1.7, 0.3 + far * 0.11);

      const [x = 0, y = 0, z = 0, heading = 0, held = 0, light = 0] = now.subarray(at, at + POSE);
      // a sheet that was folded for long curls up at both ends, and bends in the air
      const curl = 0.24 + 0.1 * untidy(page + 90) + 0.3 * flying;
      const tip = 0.4 * flying * untidy(page + 30);
      const shape = (row: number): [number, number] => {
        const k = first + row * FLOATS;
        const own = Math.atan2(rows[k + 3]!, rows[k + 4]!);
        return [
          held * own + (1 - held) * (curl * (row / middle - 1) + tip),
          mix(heading, rows[k + 5]!, held),
        ];
      };
      const shapes = Array.from({ length: ROWS }, (_, row) => shape(row));
      for (const way of [1, -1]) {
        const on = [x, y, z];
        for (let row = middle; row >= 0 && row < ROWS; row += way) {
          const [slope, turn] = shapes[row]!;
          if (row !== middle) {
            const [slopeBefore, turnBefore] = shapes[row - way]!;
            const tilt = (slope + slopeBefore) / 2;
            const facing = (turn + turnBefore) / 2;
            on[0]! += way * Math.sin(facing) * Math.cos(tilt) * step;
            on[1]! += way * Math.sin(tilt) * step;
            on[2]! -= way * Math.cos(facing) * Math.cos(tilt) * step;
          }
          rows.set([on[0]!, on[1]!, on[2]!, Math.sin(slope), Math.cos(slope), turn, page, row / (ROWS - 1), light], first + row * FLOATS);
        }
      }
    }
  }
}
