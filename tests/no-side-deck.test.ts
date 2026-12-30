import { describe, expect, it } from 'vitest';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { FIGHT_SIDES, createFight } from '@/lib/engine/Fight';
import { createFightHost, createTick } from '@/lib/engine/Host';
import { shuffleDecks } from '@/lib/engine/random';
import { handleMessage, startGame } from '@/lib/engine/Tick';
import { oppositeSide } from '@/lib/engine/utils';
import { defaultFightOptions } from '@/lib/online/z';
import { DECK_THEMES, draftDeck, getDeckFuel, getMixKey, getSideMixes, randomDeck } from '@/lib/bot/decks';
import { getMixes } from '@/lib/bot/mixes';
import { rulesets } from '@/lib/defs/prints';
import { seedRandom } from '@/lib/seedRandom';
import { fromEntries } from '@/lib/utils';
import { scenario } from './harness';

const main = [...Array(8).fill('squirrel'), ...Array(12).fill('stoat')];

describe('rulesets without side decks', () => {
    it('takes fuel in the main deck, and no side deck', () => {
        expect(getDeckProblems('vanilla', { main, side: [] })).toEqual([]);
        expect(getDeckProblems('vanilla', { main, side: Array(10).fill('squirrel') }).map(p => p.type)).toEqual(['side']);
        expect(getDeckProblems('imfComp', { main: Array(20).fill('stoat'), side: [] }).map(p => p.type)).toEqual(['side']);
    });

    it('deals the usual number of cards, all from the main deck', async () => {
        const deck = { main, side: [] };
        const host = createFightHost(createFight(defaultFightOptions('vanilla'), FIGHT_SIDES, { player: deck, opposing: deck }), 'x');
        await startGame(createTick(host, { adapter: shuffleDecks }));
        for (const side of FIGHT_SIDES) {
            expect(host.fight.hands[side]).toHaveLength(4);
            expect(host.decks[side].main).toHaveLength(16);
        }
    });

    it('deals a playable card whenever the deck has one', async () => {
        const deck = { main: ['squirrel', ...Array(19).fill('stoat')], side: [] };
        for (let seed = 0; seed < 50; seed++) {
            const host = createFightHost(createFight(defaultFightOptions('vanilla'), FIGHT_SIDES, { player: deck, opposing: deck }), `${seed}`);
            await startGame(createTick(host, { adapter: shuffleDecks }));
            for (const side of FIGHT_SIDES) expect(host.fight.hands[side].map(card => card.print)).toContain('squirrel');
        }
    });

    it('draws at the start of each turn, right after the bell', async () => {
        const deck = { main, side: [] };
        const host = createFightHost(createFight(defaultFightOptions('vanilla'), FIGHT_SIDES, { player: deck, opposing: deck }), 'x');
        const tick = createTick(host, { adapter: shuffleDecks });
        await startGame(tick);
        const cards = { player: 4, opposing: 4 };
        for (let turn = 0; turn < 6; turn++) {
            const { side } = host.fight.turn;
            await handleMessage(tick, side, { type: 'action', action: { type: 'bellRing' } });
            const next = oppositeSide(side);
            cards[next]++;
            expect(host.fight.turn).toEqual({ side: next, phase: 'play' });
            for (const s of FIGHT_SIDES) {
                expect(host.fight.hands[s]).toHaveLength(cards[s]);
                expect(host.decks[s].main).toHaveLength(20 - cards[s]);
            }
        }
    });

    it('starts playing once the deck is empty', async () => {
        const s = scenario({ ruleset: 'vanilla', decks: { opposing: { main: ['stoat'] } } });
        for (const [next, hand] of [['opposing', 1], ['player', 0], ['opposing', 1]] as const) {
            await s.act(oppositeSide(next), { type: 'bellRing' });
            expect(s.fight.turn).toEqual({ side: next, phase: 'play' });
            expect(s.fight.hands[next]).toHaveLength(hand);
        }
    });

    it.each(['vanilla', 'imfComp'] as const)('still asks which pile to draw from while there is a side deck in %s', async ruleset => {
        const s = scenario({ ruleset, decks: { opposing: { main: ['stoat'], side: ['squirrel'] } } });
        await s.act('player', { type: 'bellRing' });
        expect(s.fight.turn).toEqual({ side: 'opposing', phase: 'draw' });
    });

    it('drafts the best rated amount of free cards, averaged over the deck\'s types', () => {
        const amounts = { vanilla: { blood: { 8: 0.1, 14: 0.2 }, energy: { 2: 0.1, 4: 0 } } };
        const count = (...themes: ('blood' | 'energy')[]) => {
            const deck = draftDeck('vanilla', themes, 0, seedRandom('amounts'), undefined, amounts);
            expect(deck.main).toHaveLength(30);
            return getDeckFuel('vanilla', deck).length;
        };
        expect(count('blood')).toBe(14);
        expect(count('energy')).toBe(2);
        expect(count('blood', 'energy')).toBe(8);
    });

    it('fills up with free cards when a deck runs out of others', () => {
        const amounts = { vanilla: { mox: { 2: 1 } } };
        for (let i = 0; i < 30; i++)
            expect(draftDeck('vanilla', ['mox'], 0.04, seedRandom(`${i}`), undefined, amounts).main).toHaveLength(30);
    });

    it('makes legal bot decks', () => {
        const rand = seedRandom('decks');
        for (const theme of DECK_THEMES)
            for (let i = 0; i < 20; i++) {
                const deck = randomDeck('vanilla', [theme], rand);
                expect(deck.main).toHaveLength(30);
                expect(getDeckProblems('vanilla', deck)).toEqual([]);
            }
    });

    it('makes legal Rescrypted decks of every temple and pair of temples', () => {
        const { prints } = rulesets.rescrypted;
        const rand = seedRandom('decks');
        const temples = { blood: 'nature', bone: 'undead', energy: 'techno', mox: 'magick' } as const;
        const ratings = { rescrypted: fromEntries(DECK_THEMES.flatMap(theme => getSideMixes('rescrypted', theme).map(mix => [getMixKey(mix), {}]))) };
        for (const mix of getMixes('rescrypted')) {
            for (let i = 0; i < 20; i++) {
                const decks = { random: randomDeck('rescrypted', mix, rand), drafted: draftDeck('rescrypted', mix, 1, rand, ratings, {}) };
                for (const deck of Object.values(decks)) {
                    expect(deck.main).toHaveLength(30);
                    expect(getDeckProblems('rescrypted', deck)).toEqual([]);
                }
                if (mix.length === 1) continue;
                for (const theme of mix)
                    expect(decks.drafted.main.filter(id => prints[id].scrybe === temples[theme]).length).toBeGreaterThanOrEqual(4);
            }
        }
        expect(getDeckFuel('rescrypted', randomDeck('rescrypted', ['energy'], rand))).toEqual(['leapingBot', 'leapingBot']);
        expect(() => randomDeck('rescrypted', ['blood', 'bone', 'energy'], rand)).toThrow('can only mix 2 types');
    });

    it('drafts the best rated amount of free cards for a pair of types', () => {
        const ratings = { rescrypted: { squirrel: {}, skeleton: {} } };
        const amounts = { rescrypted: { blood: { 8: 1 }, bone: { 8: 1 }, 'blood+bone': { 12: 1 } } };
        const deck = draftDeck('rescrypted', ['blood', 'bone'], 0, seedRandom('pair'), ratings, amounts);
        expect(getDeckFuel('rescrypted', deck)).toHaveLength(12);
    });
});
