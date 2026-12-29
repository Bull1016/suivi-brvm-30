/** Side of the avatar grid, in cells. */
export const AVATAR_SIZE = 5;

/** Avatar drawn from a seed: a colour, and the filled cells of a left-right symmetrical grid. */
export type AvatarPattern = { hue: number; cells: { x: number; y: number }[] };

/** Hashes a text to 32 bits (FNV-1a), mixed so that every bit depends on the whole text. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Returns the avatar of a seed; the same seed always gives the same drawing. */
export function avatarPattern(seed: string): AvatarPattern {
  const bits = hash(`cells:${seed}`);
  const cells: AvatarPattern["cells"] = [];
  const half = Math.ceil(AVATAR_SIZE / 2);
  for (let y = 0; y < AVATAR_SIZE; y++) {
    for (let x = 0; x < half; x++) {
      // The centre is always filled: no avatar is empty.
      const isCentre = x === half - 1 && y === half - 1;
      if (!isCentre && !((bits >>> (y * half + x)) & 1)) continue;
      cells.push({ x, y });
      if (x !== AVATAR_SIZE - 1 - x) cells.push({ x: AVATAR_SIZE - 1 - x, y });
    }
  }
  return { hue: hash(`hue:${seed}`) % 360, cells };
}
