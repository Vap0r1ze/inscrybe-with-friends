import { describe, expect, it } from 'vitest';
import { FIGHT_SIDES, Fight, FightSide } from '@/lib/engine/Fight';
import { DeckCards } from '@/lib/engine/Deck';
import { GameStart, buildReplay, sizesFromDeck, viewFight } from '@/lib/engine/replay';
import { Event, settleEvent } from '@/lib/engine/Events';
import { translatePacket } from '@/lib/engine/Tick';
import { clone } from '@/lib/utils';
import { playRandomGame } from './random-games';

/** The parts of a fight a replay shows. Decklists aren't saved, so they are left out. */
const shown = ({ points, turn, field, players, hands }: Fight<FightSide>) => ({ points, turn, field, players, hands });

/** A random game as the server saves it, and the host's fight before every move. */
async function record(seed: string) {
    const packets: Event[][] = [];
    const hosts: Fight<FightSide>[] = [];
    let start: GameStart | null = null;
    let decks: Record<FightSide, DeckCards> | null = null;
    const result = await playRandomGame(seed, {
        onStart(opts, deckSizes, packet, played) {
            decks = played;
            start = clone({ opts, deckSizes });
            packets.push(JSON.parse(JSON.stringify(packet.settled)));
        },
        onMove(before, move, packet) {
            hosts.push(before.fight);
            packets.push(JSON.parse(JSON.stringify(packet.settled)));
        },
    });
    return { start: start!, decks: decks!, packets, hosts, result };
}

describe('buildReplay', () => {
    it('shows the same fight the host had before every move', async () => {
        for (let i = 0; i < 25; i++) {
            const { start, packets, hosts, result } = await record(`replay-${i}`);
            const replay = buildReplay(start, packets);
            expect(replay.steps).toHaveLength(hosts.length);
            replay.steps.forEach((step, n) => expect(shown(step.before), `replay-${i} move ${n}`).toEqual(shown(hosts[n])));
            expect(shown(replay.end)).toEqual(shown(result.host.fight));
        }
    });

    it('names who made each move and what it was', async () => {
        for (let i = 0; i < 25; i++) {
            const { start, packets, result } = await record(`replay-${i}`);
            const replay = buildReplay(start, packets);
            result.moves.forEach((move, n) => {
                const { side, type } = replay.steps[n];
                expect(side).toBe(move.side);
                if ('res' in move) return expect(type).toBe('response');
                const isSac = move.action.type === 'play' && move.action.sacs != null;
                expect(type, `replay-${i} move ${n}`).toBe(isSac ? 'sacrifice' : move.action.type);
            });
        }
    });

    it('covers every step with turns that alternate', async () => {
        const { start, packets } = await record('replay-265');
        const { steps, turns } = buildReplay(start, packets);
        expect(turns[0].from).toBe(0);
        expect(turns.at(-1)!.to).toBe(steps.length);
        for (let i = 1; i < turns.length; i++) {
            expect(turns[i].from).toBe(turns[i - 1].to);
            expect(turns[i].side).not.toBe(turns[i - 1].side);
        }
    });

    it('handles a game forfeited before the first move', async () => {
        const { start, packets } = await record('replay-0');
        const replay = buildReplay(start, packets.slice(0, 1));
        expect(replay.steps).toEqual([]);
        expect(replay.end.hands.player.length).toBeGreaterThan(0);
    });

    it('plays the same from the other side', async () => {
        const { start, packets } = await record('replay-265');
        const { steps, end } = buildReplay(start, packets);
        steps.forEach((step, n) => {
            const fight = viewFight(step.before, 'opposing');
            for (const event of translatePacket({ settled: step.events }, 'opposing', false).settled) settleEvent(fight, event);
            expect(shown(fight), `move ${n}`).toEqual(shown(viewFight(steps[n + 1]?.before ?? end, 'opposing')));
        });
        for (const side of FIGHT_SIDES) expect(viewFight(end, 'opposing').hands[side]).toEqual(end.hands[side === 'player' ? 'opposing' : 'player']);
    });
});

describe('sizesFromDeck', () => {
    it('gives the sizes the game started with when the deck is unchanged', async () => {
        for (let i = 0; i < 10; i++) {
            const { start, packets, decks } = await record(`replay-${i}`);
            for (const side of FIGHT_SIDES) expect(sizesFromDeck(packets, side, decks[side])).toEqual(start.deckSizes[side]);
        }
    });

    it('gives up when a card the game drew is no longer in the deck', async () => {
        const { packets, decks } = await record('replay-0');
        expect(sizesFromDeck(packets, 'player', { ...decks.player, main: [] })).toBeNull();
    });
});
