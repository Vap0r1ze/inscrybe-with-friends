import { describe, expect, it } from 'vitest';
import { translateFight } from '@/lib/engine/Fight';
import { translatePacket } from '@/lib/engine/Tick';
import { scenario } from './harness';

// Moves the board never sends, but a hand-written request can.

const BAD_LANES = [-1, 0.5, 4, 9, 200_000, Infinity, NaN];

describe('playing a card', () => {
    it.each(BAD_LANES)('is refused in lane %s', async (lane) => {
        const s = scenario({ hands: { player: ['squirrel'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane })).rejects.toThrow('off the board');
        expect(s.fight.field.player).toEqual([null, null, null, null]);
        expect(s.hand('player')).toEqual(['squirrel']);
    });

    it.each(BAD_LANES)('is refused in lane %s after sacrificing for it', async (lane) => {
        const s = scenario({ field: { player: ['squirrel'] }, hands: { player: ['stoat'] } });
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] });
        await expect(s.act('player', { type: 'play', card: 0, lane })).rejects.toThrow('off the board');
    });

    it('is refused on a taken space, without paying for it', async () => {
        const s = scenario({ field: { player: ['squirrel'] }, hands: { player: ['bat'] }, bones: { player: 4 } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0 })).rejects.toThrow('taken space');
        expect(s.fight.players.player.bones).toBe(4);
    });
});

describe('sacrifices', () => {
    it('count each card once', async () => {
        const s = scenario({ field: { player: ['squirrel'] }, hands: { player: ['wolf'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0, 0] })).rejects.toThrow('same card twice');
        expect(s.printAt('player', 0)).toBe('squirrel');
    });

    it('cannot go past the cost', async () => {
        const s = scenario({ field: { player: ['squirrel', 'rabbit', 'rabbit'] }, hands: { player: ['stoat'] } });
        await expect(s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0, 1, 2] })).rejects.toThrow('more than the required');
        expect(s.fight.players.player.bones).toBe(0);
    });

    it('can overshoot with the card that covers the cost, like the board allows', async () => {
        const s = scenario({ field: { player: ['squirrel', 'blackGoat'] }, hands: { player: ['wolf'] } });
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0, 1] });
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.printAt('player', 0)).toBe('wolf');
    });
});

describe('a card that was sacrificed for', () => {
    const waiting = async (field = ['squirrel', 'squirrel']) => {
        const s = scenario({
            field: { player: field },
            hands: { player: ['stoat', 'squirrel'] },
            decks: { player: { main: ['wolf'] }, opposing: { main: ['wolf'] } },
        });
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] });
        return s;
    };

    it('has to be played before the bell', async () => {
        const s = await waiting();
        await expect(s.act('player', { type: 'bellRing' })).rejects.toThrow('You must play your Stoat');
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        await s.act('player', { type: 'bellRing' });
        expect(s.fight.turn.side).toBe('opposing');
    });

    it('can still be played in a game where the bell was already rung', async () => {
        const s = await waiting();
        await s.run({ type: 'phase', phase: 'pre-attack' });
        await s.act('opposing', { type: 'draw', deck: 'main' });
        await s.act('opposing', { type: 'bellRing' });
        await s.act('player', { type: 'draw', deck: 'main' });
        await expect(s.act('player', { type: 'bellRing' })).rejects.toThrow('You must play your Stoat');
        await s.act('player', { type: 'play', card: 0, lane: 0 });
        expect(s.printAt('player', 0)).toBe('stoat');
    });
});

describe('answering a pick', () => {
    const sniping = async () => {
        const s = scenario({ field: { player: ['sniperBot'], opposing: ['stoat', 'mole', 'stoat', 'stoat'] } });
        await s.act('player', { type: 'bellRing' });
        return s;
    };

    it.each(BAD_LANES)('cannot snipe lane %s', async (lane) => {
        const s = await sniping();
        await expect(s.respond('player', { type: 'snipe', lane })).rejects.toThrow('not on the board');
        expect(s.fight.points.player).toBe(0);
        // the pick is still open, so a real answer works
        await s.respond('player', { type: 'snipe', lane: 1 });
        expect(s.fight.field.opposing.every(Boolean)).toBe(true);
    });

    it('needs the kind of answer that was asked for', async () => {
        const s = await sniping();
        await expect(s.respond('player', { type: 'chooseDraw', idx: 0 })).rejects.toThrow('different response');
    });
});

describe('what the opponent and watchers are sent', () => {
    it('hides which cards Hoarder can pick, and which one it drew', async () => {
        const s = scenario({
            field: { player: ['squirrel', 'squirrel'] },
            hands: { player: ['magpie'] },
            decks: { player: { main: ['stoat', 'wolf', 'adder'] } },
        });
        await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0, 1] });
        await s.act('player', { type: 'play', card: 0, lane: 0 });

        const choices = [0, 1, 2];
        expect(translateFight(s.fight, 'player').waitingFor?.req).toMatchObject({ choices });
        expect(translateFight(s.fight, 'opposing').waitingFor?.req).toMatchObject({ choices: [] });
        expect(translateFight(s.fight, 'player', undefined, true).waitingFor?.req).toMatchObject({ choices: [] });

        const settled = await s.respond('player', { type: 'chooseDraw', idx: 1 });
        for (const packet of [translatePacket({ settled }, 'opposing'), translatePacket({ settled }, 'player', true, true)]) {
            const draw = packet.settled.find(event => event.type === 'draw');
            expect(Object.keys(draw!).sort()).toEqual(['side', 'type']);
        }
    });
});
