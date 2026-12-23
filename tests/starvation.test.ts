import { describe, expect, it } from 'vitest';
import { FightFeatures } from '@/lib/engine/Fight';
import { scenario } from './harness';
import { checkInvariants } from './invariants';

const starvation = [FightFeatures.Starvation];

describe('starvation', () => {
    it('a player with empty decks skips the draw instead of getting stuck', async () => {
        const s = scenario({ features: starvation, decks: { player: { main: ['bat'] } } });
        await s.act('player', { type: 'bellRing' });
        expect(s.fight.turn).toEqual({ side: 'opposing', phase: 'play' });
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('gives a Starvation at the start of your turn when the opponent has no cards left', async () => {
        const s = scenario({ features: starvation, decks: { player: { main: ['bat'] } } });
        await s.act('player', { type: 'bellRing' });
        // the opponent still has nothing to fear from the player's deck
        expect(s.hand('opposing')).toEqual([]);
        await s.act('opposing', { type: 'bellRing' });
        expect(s.hand('player')).toEqual(['starvation']);
        expect(s.fight.turn).toEqual({ side: 'player', phase: 'draw' });
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('both players get one each turn once both are out', async () => {
        const s = scenario({ features: starvation });
        await s.act('player', { type: 'bellRing' });
        await s.act('opposing', { type: 'bellRing' });
        expect(s.hand('opposing')).toEqual(['starvation']);
        expect(s.hand('player')).toEqual(['starvation']);
        expect(s.fight.turn).toEqual({ side: 'player', phase: 'play' });
    });

    it('each player\'s nth Starvation is an n/n', async () => {
        const s = scenario({ features: starvation });
        for (let i = 0; i < 3; i++) {
            await s.act('player', { type: 'bellRing' });
            await s.act('opposing', { type: 'bellRing' });
        }
        const stats = (side: 'player' | 'opposing') => s.fight.hands[side].map(card => [card.state.power, card.state.health]);
        expect(stats('opposing')).toEqual([[1, 1], [2, 2], [3, 3]]);
        expect(stats('player')).toEqual([[1, 1], [2, 2], [3, 3]]);
        expect(s.fight.players.player.starvations).toBe(3);
        expect(s.fight.hands.player.map(card => card.state.sigils.includes('airborne'))).toEqual([false, false, true]);
    });

    it('counts from 1 in games saved before the counter existed', async () => {
        const s = scenario({ features: starvation });
        delete s.fight.players.player.starvations;
        await s.act('player', { type: 'bellRing' });
        await s.act('opposing', { type: 'bellRing' });
        expect(s.fight.hands.player[0].state.health).toBe(1);
        expect(s.fight.players.player.starvations).toBe(1);
    });

    it('does nothing when the feature is off', async () => {
        const s = scenario({ features: [] });
        await s.act('player', { type: 'bellRing' });
        await s.act('opposing', { type: 'bellRing' });
        expect(s.hand('player')).toEqual([]);
        expect(s.hand('opposing')).toEqual([]);
    });

    it('is on by default', async () => {
        const { defaultFightOptions } = await import('@/lib/online/z');
        expect(defaultFightOptions().features).toContain(FightFeatures.Starvation);
    });
});
