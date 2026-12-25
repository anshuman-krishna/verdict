// the shape of the printout. it is one strip of paper, a page to a review, oldest review nearest.
// everything here is arithmetic, so a test can hold it to being paper: no page may stretch and
// none may go through the floor.

// a page is this long for every one it is wide
export const PAGE = 0.625;
export const ROWS = 13;
// x y z, sine and cosine of the slope, heading, page, how far up the page, how much light it gets
export const FLOATS = 9;

export interface Shape {
  // the pages that repeat: 0 is flat, 1 folded shut
  fold: number;
  // how much the paper is still moving from the last push
  stir: number;
  time: number;
}

// clear of the floor, or the two would fight over which is in front
const LIFT = 0.006;
const WAVE = 4.6;
const SHUT = 1.5;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const ease = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

export class Strip {
  readonly rows: Float32Array;

  constructor(
    readonly pages: number,
    // first and last page of the run that repeats
    readonly repeat: readonly [number, number],
  ) {
    this.rows = new Float32Array(pages * ROWS * FLOATS);
  }

  // height of the paper where nothing is folded, and how steep it is there. the troughs rest on
  // the floor
  private wave(s: number, shape: Shape): [number, number] {
    const [first, last] = this.repeat;
    // the waves die down towards the folded part, which stands on the floor by itself
    const away = Math.max(first - s, s - (last + 1), 0);
    const size = 0.26 * ease(away / 3) * (0.72 + 0.28 * Math.sin(s * 0.43 + 1.3));
    const phase = (s / WAVE) * Math.PI * 2 + 0.6 * Math.sin(s * 0.21) + shape.stir * 0.5 * Math.sin(shape.time * 1.1 + s * 0.5);
    return [size, phase];
  }

  height(s: number, shape: Shape): number {
    const [size, phase] = this.wave(s, shape);
    return size * (0.5 - 0.5 * Math.cos(phase));
  }

  update(shape: Shape): void {
    const { rows, pages, repeat: [first, last] } = this;
    const step = PAGE / (ROWS - 1);
    let x = 0;
    let z = 0;
    let at = 0;
    for (let page = 0; page < pages; page += 1) {
      const folded = page >= first && page <= last;
      // up one page and down the next
      const way = (page - first) % 2 === 0 ? 1 : -1;
      // the folds near the reader close first. two pages that share a crest close as one
      const order = (page - first - ((page - first) % 2)) / (last - first + 1);
      const angle = folded ? way * SHUT * shape.fold ** (1 + order * 0.5) : 0;
      for (let row = 0; row < ROWS; row += 1) {
        const t = row / (ROWS - 1);
        const s = page + t;
        const heading = 0.34 * Math.sin(s * 0.105 - 0.9);
        let slope: number;
        let y: number;
        if (folded) {
          // a page that hangs between two folds bows a little
          slope = angle + way * 0.16 * (1 - shape.fold) * Math.sin(shape.fold * Math.PI) * (0.5 - t);
          y = (way > 0 ? t : 1 - t) * PAGE * Math.sin(Math.abs(angle));
        } else {
          y = this.height(s, shape);
          slope = Math.asin(clamp(Math.abs((this.height(s + 0.02, shape) - this.height(s - 0.02, shape)) / (0.04 * PAGE))) *
            Math.sign(this.height(s + 0.02, shape) - this.height(s - 0.02, shape)));
        }
        if (row > 0) {
          const along = Math.cos(slope) * step;
          x += Math.sin(heading) * along;
          z -= Math.cos(heading) * along;
        }
        rows[at] = x;
        rows[at + 1] = y + LIFT;
        rows[at + 2] = z;
        rows[at + 3] = Math.sin(slope);
        rows[at + 4] = Math.cos(slope);
        rows[at + 5] = heading;
        rows[at + 6] = page;
        rows[at + 7] = t;
        rows[at + 8] = 1;
        at += FLOATS;
      }
    }
  }

  // where the paper is at a page, and a bit
  point(s: number): [number, number, number] {
    const row = Math.min(this.pages * ROWS - 1, Math.max(0, Math.floor(s) * ROWS + (s % 1) * (ROWS - 1)));
    const low = Math.floor(row) * FLOATS;
    const high = Math.min(this.pages * ROWS - 1, Math.floor(row) + 1) * FLOATS;
    const between = row % 1;
    const mix = (k: number) => this.rows[low + k]! + (this.rows[high + k]! - this.rows[low + k]!) * between;
    return [mix(0), mix(1), mix(2)];
  }
}
