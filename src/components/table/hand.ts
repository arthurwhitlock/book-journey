export const HANDS = 4;
export const INKS = 5;

/** The hand and ink a name is written in: always the same for the same name. */
export function handFor(name: string): { hand: number; ink: number } {
  let hash = 2166136261;
  for (const char of name.trim().toLowerCase()) {
    hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0;
  }
  return { hand: (hash % HANDS) + 1, ink: ((hash >>> 8) % INKS) + 1 };
}
