import { byDay, fanned, inBlocks, type Floor } from "./sheets";

interface Sorted {
  date: string;
  rating: number;
}

const DAY = 86_400_000;

// how the pages are laid out for each number, in the order the front page lists them. counted
// says which pages each number is about
export function layFloors(reviews: readonly Sorted[], counted: readonly (readonly number[])[]): Floor[] {
  const [burst = [], unverified = [], same = [], unnamed = [], rated = []] = counted;
  const pages = [...reviews.keys()];
  const without = (some: readonly number[]) => pages.filter((page) => !some.includes(page));
  // the counted ones first in their block
  const sorted = (block: readonly number[], first: readonly number[]) =>
    [...block].sort((a, b) => Number(first.includes(b)) - Number(first.includes(a)));
  const lines = Array.from({ length: Math.ceil(pages.length / 7) }, (_, line) => pages.slice(line * 7, line * 7 + 7));
  return [
    byDay(reviews.map(({ date }) => Date.parse(date) / DAY), new Set(burst)),
    // the busy day in front of all the others
    inBlocks([sorted(burst, unverified), sorted(without(burst), unverified)], 6, new Set(unverified)),
    fanned(same, without(same), 6),
    // in the order they came, to be read like a page: from the far left
    inBlocks([lines.reverse().flat()], 7, new Set(unnamed)),
    inBlocks([1, 2, 3, 4, 5].map((stars) => pages.filter((page) => reviews[page]?.rating === stars)), 6, new Set(rated)),
  ];
}
