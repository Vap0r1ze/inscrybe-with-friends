import { seedRandom } from '@/lib/seedRandom';
import { describe, expect, it } from 'vitest';
import { guessHost } from '@/lib/bot/guess';
import { TriedMoves, canShare, tryMove, tryMoveOnce } from '@/lib/bot/tryMove';
import { getSeatView } from '@/lib/bot/view';
import { FightSide } from '@/lib/engine/Fight';
import { FightHost } from '@/lib/engine/Host';
import { getLegalMoves } from '@/lib/engine/moves';
import { clone } from '@/lib/utils';
import { sideOf } from './invariants';
import { playRandomGame } from './random-games';

/** Guessed cards get their uids at different times, which changes nothing in the game. */
const withoutUids = (host: FightHost | null) => JSON.parse(JSON.stringify(host, (key, value) => key === 'uid' || key === 'nextUid' ? undefined : value));

/** Tries every move, and every move after those, checking that shared results match playing the move out. */
function compare(host: FightHost, side: FightSide, tried: TriedMoves | null, depth: number): number {
    let shared = 0;
    if (host.fight.waitingFor ? host.fight.waitingFor.side !== side : host.fight.turn.side !== side) return 0;
    for (const move of getLegalMoves(host.fight, side)) {
        const before = clone(host);
        const triedBefore = tried?.size;
        const [after, next] = tryMoveOnce(host, side, move, tried);
        expect(host).toEqual(before);
        expect(withoutUids(after)).toEqual(withoutUids(tryMove(host, side, move)));
        if (next && tried?.size === triedBefore) shared++;
        if (after && depth > 1) shared += compare(after, side, next, depth - 1);
    }
    return shared;
}

describe('tryMoveOnce', () => {
    it('gives the same game as trying the move on this guess', async () => {
        const hosts: FightHost[] = [];
        for (let i = 0; i < 12; i++) await playRandomGame(`try-${i}`, { onMove: before => void hosts.push(before) });
        const rand = seedRandom('try');
        let shared = 0;
        for (const host of hosts.filter((_, i) => i % 12 === 0)) {
            const side = sideOf(host);
            const view = getSeatView(host, side);
            const isDraw = host.fight.turn.phase === 'draw';
            const tried: TriedMoves = new Map();
            for (let guess = 0; guess < 3; guess++) {
                const start = guessHost(view, rand);
                const root = isDraw ? tryMove(start, side, getLegalMoves(start.fight, side)[0])! : start;
                shared += compare(root, side, canShare(root) ? tried : null, 2);
            }
        }
        expect(shared).toBeGreaterThan(500);
    }, 60_000);
});
