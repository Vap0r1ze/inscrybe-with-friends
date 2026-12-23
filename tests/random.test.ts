import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIGHT_SIDES, createFight } from '@/lib/engine/Fight';
import { createFightHost, createTick } from '@/lib/engine/Host';
import { rollRandom, shuffleDecks } from '@/lib/engine/random';
import { startGame } from '@/lib/engine/Tick';
import { defaultFightOptions } from '@/lib/online/z';
import { clone } from '@/lib/utils';
import { scenario } from './harness';
import { playRandomGame } from './random-games';

const cards = { main: Array(20).fill('stoat'), side: Array(10).fill('squirrel') };
const start = async (seed?: string) => {
    const host = createFightHost(createFight(defaultFightOptions(), FIGHT_SIDES, { player: cards, opposing: cards }), seed);
    await startGame(createTick(host, { adapter: shuffleDecks }));
    return host;
};

describe('seeded games', () => {
    it('shuffles the same way for the same seed only', async () => {
        const [a, again, b] = [await start('a'), await start('a'), await start('b')];
        expect(again).toEqual(a);
        expect(b.decks.player.main).not.toEqual(a.decks.player.main);
        expect(a.decks.player.main).not.toEqual(a.decks.opposing.main);
    });

    it('plays out identically for the same seed', async () => {
        const [first, second] = [await playRandomGame('same'), await playRandomGame('same')];
        expect(second.moves).toEqual(first.moves);
        expect(second.host).toEqual(first.host);
    });

    it('rolls the same numbers again after the host is saved and loaded', () => {
        const host = createFightHost(scenario().fight, 'dice');
        rollRandom(host);
        const loaded = clone(host);
        const rolls = [rollRandom(host), rollRandom(host)];
        expect([rollRandom(loaded), rollRandom(loaded)]).toEqual(rolls);
        expect(rolls[0]).not.toBe(rolls[1]);
    });

    it('decides Power Dice, and lands on every side', async () => {
        const roll = async (seed: string) => {
            const s = scenario({ field: { player: ['gamblobot'] }, energy: { player: 2 } });
            s.host.seed = seed;
            await s.act('player', { type: 'activate', lane: 0, sigil: 'activatedDiceRollEnergy' });
            return s.powerAt('player', 0);
        };
        expect(await roll('x')).toBe(await roll('x'));
        const seen = new Set<number | null>();
        for (let i = 0; i < 60; i++) seen.add(await roll(`dice-${i}`));
        expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('decides which tentacle the Kraken becomes', async () => {
        const emerge = async (seed: string) => {
            const s = scenario({ field: { opposing: ['kraken'] }, decks: { opposing: { side: ['squirrel'] } } });
            s.host.seed = seed;
            s.at('opposing', 0)!.state.flipped = true;
            await s.act('player', { type: 'bellRing' });
            return s.printAt('opposing', 0);
        };
        expect(await emerge('x')).toBe(await emerge('x'));
        const seen = new Set<string | null>();
        for (let i = 0; i < 30; i++) seen.add(await emerge(`tentacle-${i}`));
        expect(seen.size).toBeGreaterThan(1);
        expect(seen).not.toContain('kraken');
    });

    it('still works for games saved without a seed', async () => {
        const host = await start();
        expect(host).not.toHaveProperty('seed');
        expect(rollRandom(host)).toBeLessThan(1);
        expect(host.rolls).toBeUndefined();
    });

    it('leaves no unseeded randomness in the engine or sigils', () => {
        const files = ['lib/engine', 'lib/defs', 'lib/defs/sigils'].flatMap(dir => readdirSync(dir)
            .filter(name => name.endsWith('.ts')).map(name => join(dir, name)));
        const using = files.filter(file => readFileSync(file, 'utf8').includes('Math.random()'));
        expect(using).toEqual([join('lib/engine', 'random.ts')]); // for games saved before seeds
    });
});
