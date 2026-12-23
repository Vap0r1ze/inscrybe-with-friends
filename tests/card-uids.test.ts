import { describe, expect, it } from 'vitest';
import { FightSide } from '@/lib/engine/Fight';
import { translatePacket } from '@/lib/engine/Tick';
import { Scenario, scenario } from './harness';
import { checkInvariants } from './invariants';

// Clients slide a card between lanes by following its uid, so a card must keep it while it moves.

const ringBell = (s: Scenario) => s.act(s.fight.turn.side, { type: 'bellRing' });
const uids = (s: Scenario, side: FightSide) => s.fight.field[side].map(card => card?.uid ?? null);

describe('card uids', () => {
    it('are given to cards already on the field and in hand', async () => {
        const s = scenario({ field: { player: ['stoat', 'wolf'] }, hands: { player: ['squirrel'] } });
        await s.act('player', { type: 'play', card: 0, lane: 2 });
        const [a, b, c] = uids(s, 'player');
        expect(new Set([a, b, c]).size).toBe(3);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    // Uids count up, so keeping the hand's would tell the opponent when the card was drawn
    it('are new for a card played from hand', async () => {
        const s = scenario({ hands: { player: ['stoat'] }, decks: { player: { main: ['squirrel'] } }, phase: 'draw' });
        await s.act('player', { type: 'draw', deck: 'main' });
        const drawn = s.fight.hands.player[1].uid;
        expect(drawn).not.toBeUndefined();
        await s.act('player', { type: 'play', card: 1, lane: 3 });
        const played = s.at('player', 3)!.uid;
        expect(played).toBeGreaterThan(drawn!);
        expect(s.eventsOfType('play')[0].card.uid).toBe(played);
    });

    it('stay with a card that moves', async () => {
        const s = scenario({ field: { player: ['squirrelBall'] } });
        await s.run({ type: 'phase', phase: 'play' });
        const before = s.at('player', 0)!.uid;
        await ringBell(s);
        const ball = s.at('player', 1)!;
        expect(ball.print).toBe('squirrelBall');
        expect(ball.uid).toBe(before);
        // the Squirrel left behind is a new card
        expect(s.at('player', 0)!.uid).not.toBe(ball.uid);
        expect(checkInvariants(s.host)).toEqual([]);
    });

    it('stay with cards that are pushed', async () => {
        const s = scenario({ field: { player: ['mooseBuck', 'stoat'] } });
        await s.run({ type: 'phase', phase: 'play' });
        const [moose, stoat] = uids(s, 'player');
        await ringBell(s);
        expect(uids(s, 'player')).toEqual([null, moose, stoat, null]);
    });

    it('stay with a card that transforms in place', async () => {
        const s = scenario({ field: { player: ['elkCub'] }, decks: { opposing: { side: ['squirrel'] } } });
        await ringBell(s);
        const cub = s.fight.field.player.find(c => c)!.uid;
        await s.act('opposing', { type: 'draw', deck: 'side' });
        await ringBell(s);
        const elk = s.fight.field.player.find(c => c)!;
        expect(elk.print).toBe('elk');
        expect(elk.uid).toBe(cub);
    });

    it('reach the opponent\'s client when a card is played', async () => {
        const s = scenario({ hands: { player: ['squirrel'] } });
        const settled = await s.act('player', { type: 'play', card: 0, lane: 0 });
        const forOpponent = translatePacket({ settled }, 'opposing').settled;
        const play = forOpponent.find(e => e.type === 'play');
        expect(play?.type === 'play' && play.card.uid).toBe(s.at('player', 0)!.uid);
    });
});
