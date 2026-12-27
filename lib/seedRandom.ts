// Numbers from here decide shuffles, dice and bot decks, so games being played would change if these ever did.
// They're the same as the seed-random package's: ARC4, with the first 256 outputs skipped.
const WIDTH = 256;
const MASK = WIDTH - 1;
/** Outputs that make up one number, and how many different values that gives. */
const CHUNKS = 6;
const START_DENOMINATOR = WIDTH ** CHUNKS;
/** Numbers get this many significant bits: as many as a double can hold. */
const SIGNIFICANCE = 2 ** 52;
const OVERFLOW = SIGNIFICANCE * 2;
/** Copying this is much faster than counting up again for every seed. */
const ORDERED = Array.from({ length: WIDTH }, (_, i) => i);

function getKey(seed: string): number[] {
    const key: number[] = [];
    let smear = 0;
    for (let i = 0; i < seed.length; i++) {
        const at = i & MASK;
        smear ^= (key[at] ?? 0) * 19;
        key[at] = MASK & (smear + seed.charCodeAt(i));
    }
    return key.length ? key : [0];
}

/** Returns a function like Math.random that gives the same numbers every time for the same seed. */
export function seedRandom(seed: string): () => number {
    const key = getKey(seed);
    const state = ORDERED.slice();
    let i = 0;
    let j = 0;
    for (let at = 0; at < WIDTH; at++) {
        const value = state[at];
        j = MASK & (j + key[at % key.length] + value);
        state[at] = state[j];
        state[j] = value;
    }
    j = 0;

    /** The next `count` outputs as one number. */
    const next = (count: number) => {
        let result = 0;
        for (let n = 0; n < count; n++) {
            i = MASK & (i + 1);
            const value = state[i];
            j = MASK & (j + value);
            const other = state[j];
            state[i] = other;
            state[j] = value;
            result = result * WIDTH + state[MASK & (value + other)];
        }
        return result;
    };
    next(WIDTH);

    return () => {
        let numerator = next(CHUNKS);
        let denominator = START_DENOMINATOR;
        let extra = 0;
        while (numerator < SIGNIFICANCE) {
            numerator = (numerator + extra) * WIDTH;
            denominator *= WIDTH;
            extra = next(1);
        }
        // Halved until it fits, so adding the last output can't round it up to 1
        while (numerator >= OVERFLOW) {
            numerator /= 2;
            denominator /= 2;
            extra >>>= 1;
        }
        return (numerator + extra) / denominator;
    };
}
