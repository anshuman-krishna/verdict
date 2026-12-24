// what is printed on the paper: every review of the demo listing, a page each

export const TILE = [640, 400] as const;
export const LINES = 8;
const FIRST_LINE = 3;
const MARGIN = 52;
const COLUMNS = 34;

export interface PrintedReview {
  day: string;
  rating: number;
  verified: boolean;
  text: string;
}

export function wrap(text: string, columns = COLUMNS): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < columns) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

// how many letters every one of these starts with
export function sharedStart(texts: readonly string[]): number {
  const [first = ""] = texts;
  let length = 0;
  while (length < first.length && texts.every((text) => text[length] === first[length])) {
    length += 1;
  }
  return length;
}

export interface Stroke {
  // of the page, from its top
  y: number;
  from: number;
  to: number;
}

export function letterWidth(context: CanvasRenderingContext2D): number {
  return context.measureText("0".repeat(20)).width / 20;
}

// where a pencil goes to underline the first letters of a text
export function underline(text: string, letters: number, letter: number): Stroke[] {
  const [width, height] = TILE;
  const strokes: Stroke[] = [];
  let before = 0;
  wrap(text).forEach((line, index) => {
    const marked = Math.min(line.length, letters - before);
    if (marked > 0) {
      strokes.push({
        y: ((FIRST_LINE + index + 0.8) * (height / LINES)) / height,
        from: MARGIN / width,
        to: (MARGIN + marked * letter) / width,
      });
    }
    before += line.length + 1;
  });
  return strokes;
}

export function prepare(context: CanvasRenderingContext2D, scale: number): void {
  context.canvas.width = TILE[0] * scale;
  context.canvas.height = TILE[1] * scale;
  context.scale(scale, scale);
  context.font = `25px "Fragment Mono", ui-monospace, monospace`;
  context.textBaseline = "alphabetic";
}

function star(context: CanvasRenderingContext2D, x: number, y: number, filled: boolean): void {
  context.beginPath();
  for (let point = 0; point < 10; point += 1) {
    const radius = point % 2 === 0 ? 9.5 : 4;
    const angle = (point * Math.PI) / 5 - Math.PI / 2;
    context.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
  }
  context.closePath();
  if (filled) {
    context.fill();
  } else {
    context.stroke();
  }
}

export function print(context: CanvasRenderingContext2D, review: PrintedReview): void {
  const [width, height] = TILE;
  const line = height / LINES;
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#fff";
  context.strokeStyle = "#fff";
  context.lineWidth = 1.4;
  const baseline = (row: number) => (row + 0.68) * line;
  context.fillText(review.day, MARGIN, baseline(1));
  for (let index = 0; index < 5; index += 1) {
    star(context, MARGIN + 140 + index * 24, baseline(1) - 8, index < review.rating);
  }
  if (!review.verified) {
    context.fillText("unverified", width - MARGIN - context.measureText("unverified").width, baseline(1));
  }
  wrap(review.text).forEach((text, index) => context.fillText(text, MARGIN, baseline(FIRST_LINE + index)));
}
