// Seeded pseudo-random numbers. Pure: no Math.random(), no Date.now().

/**
 * Creates a mulberry32 generator. The same seed always gives the same sequence.
 * @param {number} seed Any integer. It is reduced to an unsigned 32-bit value.
 * @returns {() => number} A function returning numbers in [0, 1).
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hashes a string to an unsigned 32-bit integer with FNV-1a. Each UTF-16 code
 * unit is mixed in as one step, so ASCII input matches the standard FNV-1a values.
 * @param {string} s The string to hash.
 * @returns {number} An integer in [0, 2^32).
 */
export function hashString(s) {
  let h = 0x811c9dc5;
  const str = String(s);
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
