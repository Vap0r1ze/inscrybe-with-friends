import { describe, expect, it } from 'vitest';
import { createFight, translateFight } from '@/lib/engine/Fight';
import { translateEvent } from '@/lib/engine/Events';
import { defaultFightOptions } from '@/lib/online/z';
import { scenario } from './harness';
import { checkInvariants } from './invariants';

// deckSizes is how a client knows how many cards are left in its own piles. The opponent's stay hidden.

describe('deckSizes', () => {
    it('starts at the decklist lengths', () => {
        const fight = createFight(defaultFightOptions(), ['player', 'opposing'], {
            player: { main: ['stoat', 'wolf', 'adder'], side: ['squirrel'] },
            opposing: { main: ['stoat'], side: ['squirrel', 'squirrel'] },
        });
        expect(fight.players.player.deckSizes).toEqual({ main: 3, side: 1 });
        expect(fight.players.opposing.deckSizes).toEqual({ main: 1, side: 2 });
        expect(translateFight(fight, 'opposing').players.player.deckSizes).toEqual({ main: 1, side: 2 });
    });

    it('hides the opponent\'s pile sizes from a client', () => {
        const fight = createFight(defaultFightOptions(), ['player', 'opposing'], {
            player: { main: ['stoat', 'wolf', 'adder'], side: ['squirrel'] },
            opposing: { main: ['stoat'], side: ['squirrel', 'squirrel'] },
        });
        expect(translateFight(fight, 'player').players.opposing.deckSizes).toEqual({ main: 0, side: 0 });
    });

    it('sends the host\'s real pile sizes, even for fights saved before deckSizes was tracked', () => {
        const fight = createFight(defaultFightOptions(), ['player', 'opposing'], {
            player: { main: ['stoat', 'wolf', 'adder'], side: ['squirrel'] },
            opposing: { main: ['stoat'], side: ['squirrel', 'squirrel'] },
        });
        fight.players.player.deckSizes = { main: 0, side: 0 };
        const hostDecks = { player: { main: [2], side: [0] }, opposing: { main: [0], side: [0, 1] } };
        expect(translateFight(fight, 'player', hostDecks).players.player.deckSizes).toEqual({ main: 1, side: 1 });
    });

    it('goes down by 1 on a draw from the main deck', async () => {
        const s = scenario({ phase: 'draw', decks: { player: { main: ['stoat', 'wolf'], side: ['squirrel'] } } });
        await s.act('player', { type: 'draw', deck: 'main' });
        expect(s.fight.players.player.deckSizes).toEqual({ main: 1, side: 1 });
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('goes down by 1 on a draw from the side deck', async () => {
        const s = scenario({ phase: 'draw', decks: { player: { main: ['stoat'], side: ['squirrel', 'squirrel'] } } });
        await s.act('player', { type: 'draw', deck: 'side' });
        expect(s.fight.players.player.deckSizes).toEqual({ main: 1, side: 1 });
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('goes down when Hoarder picks a card', async () => {
        const s = scenario({
            hands: { player: ['magpie'] },
            field: { player: ['squirrel', 'squirrel'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await s.act('player', { type: 'play', card: 0, lane: 2, sacs: [0, 1] });
        await s.act('player', { type: 'play', card: 0, lane: 2 });
        await s.respond('player', { type: 'chooseDraw', idx: 1 });
        expect(s.fight.players.player.deckSizes.main).toBe(2);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('does not change when a card is created in the hand', async () => {
        const s = scenario({
            hands: { player: ['warren'] },
            field: { player: ['squirrel'] },
            decks: { player: { main: ['stoat'], side: ['squirrel'] } },
        });
        await s.act('player', { type: 'play', card: 0, lane: 1, sacs: [0] });
        await s.act('player', { type: 'play', card: 0, lane: 1 });
        expect(s.hand('player')).toEqual(['rabbit']);
        expect(s.fight.players.player.deckSizes).toEqual({ main: 1, side: 1 });
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('hides both the card and the pile of an opponent\'s draw', () => {
        const event = translateEvent({ type: 'draw', side: 'player', source: 'side', card: { print: 'squirrel' } as never }, 'opposing');
        expect(event).toEqual({ type: 'draw', side: 'opposing' });
    });
});
