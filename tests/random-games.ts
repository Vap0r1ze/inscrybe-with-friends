import { seedRandom } from '@/lib/seedRandom';
import { Action, ActionRes, PlayerMessage } from '@/lib/engine/Actions';
import { DECK_TYPES, DeckCards, DeckType } from '@/lib/engine/Deck';
import { Event, eventSettlers } from '@/lib/engine/Events';
import { FIGHT_SIDES, Fight, FightOptions, FightSide, createFight, translateFight } from '@/lib/engine/Fight';
import { FightHost, createFightHost, createTick } from '@/lib/engine/Host';
import { FightPacket, FightTick, handleAction, handleResponse, startGame, translatePacket } from '@/lib/engine/Tick';
import { getLegalMoves } from '@/lib/engine/moves';
import { shuffleDecks } from '@/lib/engine/random';
import { defaultFightOptions } from '@/lib/online/z';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { clone, shuffle } from '@/lib/utils';
import { checkInvariants, sideOf } from './invariants';

export type Move = { side: FightSide } & ({ action: Action } | { res: ActionRes });

export interface GameResult {
    seed: string;
    moves: Move[];
    /**
     * Why the game stopped. `stalled` means the move limit was hit after both players ran out of
     * cards, which Starvation can't always break (Repulsive Starvations facing each other).
     * `no-legal-move` means a soft-lock.
     */
    end: 'lives' | 'stalled' | 'move-limit' | 'no-legal-move' | 'problem';
    /** Broken invariants or internal engine errors, with the move that caused them. */
    problems: string[];
    /** Events settled by the last move, to help debug a failure. */
    lastSettled: Event[];
    host: FightHost;
}

const DECK_SIZE = 20;
const MAX_MOVES = 600;

/** Plays a whole game where both sides pick random legal moves, checking invariants after every move. */
export interface RandomGameOpts {
    ruleset?: RulesetId;
    /** Called with the rules, pile sizes and opening packet, like the server saves for replays. */
    onStart?: (opts: FightOptions, deckSizes: Record<FightSide, Record<DeckType, number>>, packet: FightPacket, decks: Record<FightSide, DeckCards>) => void;
    /** Called after each move with the host as it was before the move. Return true to stop the game there. */
    onMove?: (before: FightHost, move: Move, packet: FightPacket) => boolean | void;
}

export async function playRandomGame(seed: string, opts: RandomGameOpts = {}): Promise<GameResult> {
    const { ruleset = 'imfComp' } = opts;
    const rand = seedRandom(seed);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
    const shuffled = <T>(list: T[]) => shuffle(list.slice(), String(rand()));

    const { prints } = rulesets[ruleset];
    const playable = Object.keys(prints).filter(id => !prints[id].banned);
    const decks = Object.fromEntries(FIGHT_SIDES.map(side => [side, {
        main: Array.from({ length: DECK_SIZE }, () => pick(playable)),
        side: Array(10).fill('squirrel'),
    }])) as Record<FightSide, DeckCards>;

    const fight = createFight(defaultFightOptions(ruleset), FIGHT_SIDES, decks);
    const host = createFightHost(fight, seed);
    const newTick = (h: FightHost): FightTick => createTick(h, { adapter: shuffleDecks });

    // Each player's view of the game, built only from the packets they receive, like the real client.
    const views = Object.fromEntries(FIGHT_SIDES.map(side => [side, clone(translateFight(fight, side))])) as Record<FightSide, Fight<'player'>>;

    const result: GameResult = { seed, moves: [], end: 'move-limit', problems: [], lastSettled: [], host };
    const report = (msg: string) => result.problems.push(`${msg} (after ${result.moves.length} moves)`);

    const receive = (packet: FightPacket) => {
        for (const side of FIGHT_SIDES) {
            const view = views[side];
            for (const event of translatePacket(packet, side).settled)
                eventSettlers[event.type](view as Fight<FightSide>, clone(event) as never);

            const truth = translateFight(host.fight, side);
            if (JSON.stringify(view.field) !== JSON.stringify(truth.field)) report(`${side}'s view of the field differs from the host`);
            if (JSON.stringify(view.points) !== JSON.stringify(truth.points)) report(`${side}'s view of the scale differs from the host`);
            if (JSON.stringify(view.hands.player) !== JSON.stringify(truth.hands.player)) report(`${side}'s view of its hand differs from the host`);
        }
    };

    const deckSizes = Object.fromEntries(FIGHT_SIDES.map(side => [side, { ...fight.players[side].deckSizes }])) as Record<FightSide, Record<DeckType, number>>;
    const opening = await startGame(newTick(host));
    opts.onStart?.(fight.opts, deckSizes, opening, decks);
    receive(opening);

    for (let n = 0; n < MAX_MOVES && result.problems.length === 0; n++) {
        if (FIGHT_SIDES.some(side => host.fight.players[side].deaths >= host.fight.opts.lives)) {
            result.end = 'lives';
            break;
        }

        const side = sideOf(host);
        const candidates = candidateMoves(host, side, rand, shuffled);
        if (candidates.length === 0) {
            result.end = 'no-legal-move';
            break;
        }

        const move = candidates[0];
        const before = clone(host);
        const tick = newTick(host);
        try {
            const packet = 'action' in move
                ? await handleAction(tick, side, move.action)
                : await handleResponse(tick, side, move.res);
            result.moves.push(move);
            result.lastSettled = clone(packet.settled);
            receive(packet);
            for (const problem of checkInvariants(host)) report(problem);
            if (opts.onMove?.(before, move, packet)) break;
        } catch (err) {
            // Every listed move is legal, so the engine shouldn't refuse any
            report(`${JSON.stringify(move)} threw ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
        }
    }
    const decksEmpty = FIGHT_SIDES.every(side => DECK_TYPES.every(deck => host.decks[side][deck].length === 0));
    if (result.end === 'move-limit' && decksEmpty) result.end = 'stalled';
    if (result.problems.length) result.end = 'problem';
    result.host = host;
    return result;
}

/** Legal moves in random order, with the bell somewhere among them so turns end at different points. */
function candidateMoves(host: FightHost, side: FightSide, rand: () => number, shuffled: <T>(list: T[]) => T[]): Move[] {
    const isBell = (move: PlayerMessage) => move.type === 'action' && move.action.type === 'bellRing';
    const legal = getLegalMoves(host.fight, side);
    // Hammers are rare, or boards would never fill up
    const moves = shuffled(legal.filter(move => !isBell(move)
        && (move.type !== 'action' || move.action.type !== 'hammer' || rand() < 0.05)));
    const bell = legal.find(isBell);
    if (bell) moves.splice(Math.floor(rand() * (moves.length + 1)), 0, bell);
    return moves.map(move => move.type === 'action' ? { side, action: move.action } : { side, res: move.res });
}
