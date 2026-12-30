import { describe, expect, it } from 'vitest';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { rulesets } from '@/lib/defs/prints';
import { getSideDeckPrintIds } from '@/lib/engine/Card';
import { FIGHT_SIDES, FightFeatures, createFight } from '@/lib/engine/Fight';
import { createFightHost, createTick } from '@/lib/engine/Host';
import { handleMessage, startGame } from '@/lib/engine/Tick';
import { shuffleDecks } from '@/lib/engine/random';
import { DEFAULT_GAME_SETTINGS, GameSettings, describeChanges, toFightOptions, zGameSettings } from '@/lib/gameSettings';
import { defaultFightOptions } from '@/lib/online/z';

const side = getSideDeckPrintIds(rulesets.imfComp.sideDecks.squirrels);

async function start(settings: Partial<GameSettings>, main: string[]) {
    const cards = { main, side };
    const host = createFightHost(createFight(toFightOptions({ ...DEFAULT_GAME_SETTINGS, ...settings }), FIGHT_SIDES, { player: cards, opposing: cards }), 'seed');
    const tick = createTick(host, { adapter: shuffleDecks });
    await startGame(tick);
    return tick;
}

describe('game settings', () => {
    it('plays by the usual rules by default', () => {
        expect(toFightOptions(DEFAULT_GAME_SETTINGS)).toEqual(defaultFightOptions());
        expect(describeChanges(DEFAULT_GAME_SETTINGS)).toEqual([]);
    });

    it('only accepts the offered choices', () => {
        expect(zGameSettings.safeParse(DEFAULT_GAME_SETTINGS).success).toBe(true);
        for (const bad of [{ lives: 0 }, { lives: 4 }, { startingHand: 100 }, { hammersPerTurn: 2 }])
            expect(zGameSettings.safeParse({ ...DEFAULT_GAME_SETTINGS, ...bad }).success).toBe(false);
    });

    it('names every changed setting', () => {
        const changed: GameSettings = { lives: 1, startingHand: 5, hammersPerTurn: -1, starvation: false, fairHand: false, deckRestrictions: false, secondPlayerDraws: false };
        expect(describeChanges(changed)).toHaveLength(Object.keys(DEFAULT_GAME_SETTINGS).length);
        expect(toFightOptions(changed).features).toEqual([FightFeatures.NoSecondDraw]);
    });

    it('deals the chosen opening hand, plus a side deck card', async () => {
        const { fight } = await start({ startingHand: 5 }, Array(20).fill('stoat'));
        for (const side of FIGHT_SIDES) expect(fight.hands[side]).toHaveLength(6);
    });

    it('starts with a deck smaller than the opening hand', async () => {
        const { fight } = await start({ startingHand: 5 }, ['stoat']);
        for (const side of FIGHT_SIDES) expect(fight.hands[side]).toHaveLength(2);
    });

    it('refuses the hammer when there is none', async () => {
        const tick = await start({ hammersPerTurn: 0 }, Array(20).fill('stoat'));
        expect(() => handleMessage(tick, 'player', { type: 'action', action: { type: 'hammer', lane: 0 } })).toThrow(/hammer/);
    });
});

describe('decks without restrictions', () => {
    const types = (main: string[], sideCards = side) => getDeckProblems('imfComp', { main, side: sideCards }, false).map(p => p.type);

    it('skips the size and rare limits', () => {
        expect(types(['stoat'])).toEqual([]);
        expect(types(Array(60).fill('urayuli'))).toEqual([]);
    });

    it('still needs a sensible number of cards', () => {
        expect(types([])).toEqual(['cards']);
        expect(types(Array(201).fill('stoat'))).toEqual(['cards']);
    });

    it('allows banned cards', () => {
        expect(types(['stoat', 'mothman', 'mothman'])).toEqual([]);
    });

    it('still refuses unknown cards and made-up side decks', () => {
        expect(types(['stoat', 'notACard'])).toEqual(['banned']);
        expect(types(['stoat'], Array(10).fill('cat'))).toEqual(['side']);
    });
});
