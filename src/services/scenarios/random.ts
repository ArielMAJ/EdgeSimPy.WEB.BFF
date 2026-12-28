export type Random = () => number;

/** Same seed, same scenario (mulberry32). */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(random: Random, options: readonly T[]): T =>
  options[Math.floor(random() * options.length)];

export const between = (random: Random, min: number, max: number): number =>
  min + Math.floor(random() * (max - min + 1));
