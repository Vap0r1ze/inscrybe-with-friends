import { describe, expect, it } from 'vitest';
import { seedRandom } from '@/lib/seedRandom';
import { toposort } from '@/lib/toposort';
import { isEqual, memoize, shuffle } from '@/lib/utils';

describe('seedRandom', () => {
    // From the seed-random package, which games were saved with. If these change, games being played do too
    it.each([
        ['', [0.23144008215179881, 0.27404636548159655, 0.7901279251811976]],
        ['a', [0.43449421599986604, 0.5451403460013228, 0.3578386258898537]],
        ['train:0:1:decks', [0.31589202778420267, 0.1600726700418957, 0.5800296083776032]],
        ['é'.repeat(300), [0.7408584566773531, 0.9818622755332945, 0.37095566042941686]],
    ])('gives the numbers it always has for %j', (seed, numbers) => {
        const rand = seedRandom(seed);
        expect(numbers.map(() => rand())).toEqual(numbers);
    });
});

describe('shuffle', () => {
    it('is different every time without a seed', () => {
        const list = Array.from({ length: 50 }, (_, i) => i);
        expect(shuffle(list.slice())).not.toEqual(shuffle(list.slice()));
        expect(shuffle(list.slice(), 'a')).toEqual(shuffle(list.slice(), 'a'));
    });
});

describe('toposort', () => {
    it('only moves items that have to come later', () => {
        expect(toposort(['a', 'b', 'c', 'd'], [['d', 'b']])).toEqual(['a', 'c', 'd', 'b']);
    });

    it('throws if items go in a circle', () => {
        expect(() => toposort(['a', 'b'], [['a', 'b'], ['b', 'a']])).toThrow();
    });
});

describe('isEqual', () => {
    it('compares what values hold', () => {
        expect(isEqual({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
        expect(isEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
        expect(isEqual({ a: undefined }, { b: undefined })).toBe(false);
        expect(isEqual([1, 2], [2, 1])).toBe(false);
        expect(isEqual([], {})).toBe(false);
        expect(isEqual(null, {})).toBe(false);
    });
});

describe('memoize', () => {
    it('remembers results for each set of arguments', () => {
        let calls = 0;
        const join = memoize((a: string, b: string) => `${a}${b}${++calls}`);
        expect([join('a', 'b'), join('a', 'c'), join('a', 'b')]).toEqual(['ab1', 'ac2', 'ab1']);
    });
});
