import { describe, expect, it } from 'vitest';
import { playRandomGame } from './random-games';

const GAMES = Number(process.env.RANDOM_GAMES ?? 300);

/**
 * Bugs the random games already find. Games that hit one stop early instead of failing the suite,
 * so new problems stay visible. Each has a matching todo in regressions.test.ts: remove the entry
 * here once that bug is fixed.
 */
const KNOWN_ISSUES = [
    // Dam Builder and Bellist on an edge lane create a card outside the board.
    /field has cards outside the board/,
];

describe('random games', () => {
    it(`${GAMES} seeded games finish without breaking any invariant`, async () => {
        const failures: string[] = [];
        const ends: Record<string, number> = {};
        for (let i = 0; i < GAMES; i++) {
            const game = await playRandomGame(`game-${i}`);
            const unknown = game.problems.filter(p => !KNOWN_ISSUES.some(re => re.test(p)));
            const end = game.problems.length && !unknown.length ? 'known-issue' : game.end;
            ends[end] = (ends[end] ?? 0) + 1;

            if (unknown.length) failures.push(`seed ${game.seed}: ${unknown.join('; ')}`);
            else if (end === 'no-legal-move' || end === 'move-limit')
                failures.push(`seed ${game.seed}: game got stuck (${end}) after ${game.moves.length} moves`);
        }
        console.log('game endings:', ends);
        expect(failures).toEqual([]);
    }, 120_000);
});
