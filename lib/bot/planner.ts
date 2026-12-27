import { FightHost } from '../engine/Host';
import { FightSide } from '../engine/Fight';
import { getLegalMoves } from '../engine/moves';
import { guessHost } from './guess';
import type { Player } from './match';
import { BotSettings, Step, isSameBoard, isSameCard, searchTurn } from './search';
import { tryMove } from './tryMove';

type PlannerSettings = Pick<BotSettings, 'depth' | 'width' | 'weights'>;

function isAsPlanned(now: FightHost['fight'], planned: FightHost['fight'], side: FightSide): boolean {
    return isSameBoard({ fight: now }, { fight: planned }, side)
        // Moves name cards by where they are in the hand
        && now.hands[side].every((card, i) => isSameCard(card, planned.hands[side][i]));
}

/**
 * A bot for playing thousands of games, about three times as fast as `chooseMove` and nearly as good. It thinks about
 * each turn once and then follows that plan, unless the game goes differently, and only takes a quick look at each
 * pile before drawing. Make a new one for each seat in each game, since it remembers its plan.
 */
export function createPlanner({ depth, width, weights }: PlannerSettings): Player {
    const settings: BotSettings = { depth, width, weights, guesses: 1, reply: false, temperature: 0 };
    /** The rest of the turn, next move last. */
    let plan: Step[] = [];

    return async (view, rand) => {
        const { side } = view;
        const moves = getLegalMoves(view.fight, side);
        if (!moves.length) throw new Error('It isn\'t this bot\'s move');
        if (moves.length === 1) return moves[0];

        const host = guessHost(view, rand);
        const next = plan.pop();
        if (next && isAsPlanned(host.fight, next.from.fight, side)) return next.move;
        plan = [];

        if (host.fight.turn.phase === 'draw' && !host.fight.waitingFor) {
            const scores = moves.map(move => {
                const after = tryMove(host, side, move);
                return (after && searchTurn(after, side, { ...settings, width: 1 })[0]?.score) ?? -Infinity;
            });
            return moves[scores.indexOf(Math.max(...scores))];
        }

        const [best] = searchTurn(host, side, settings);
        if (!best) return moves.find(move => move.type === 'action' && move.action.type === 'bellRing') ?? moves[0];
        for (let step: Step | null = best.last; step; step = step.prev) plan.push(step);
        return plan.pop()!.move;
    };
}
