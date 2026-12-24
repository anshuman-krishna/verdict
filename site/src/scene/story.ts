// how far down the story the reader is: 0 at the first stop, 1 at the second, 1.5 halfway on

export function storyAt(middles: readonly number[], eye: number): number {
  const next = middles.findIndex((middle) => middle > eye);
  if (next === 0) {
    return 0;
  }
  if (next === -1) {
    return Math.max(0, middles.length - 1);
  }
  const before = middles[next - 1]!;
  return next - 1 + (eye - before) / (middles[next]! - before);
}
