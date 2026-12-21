import seedRandom from 'seed-random';
import { Action, ActionRes } from '@/lib/engine/Actions';
import { getBloods, getRoomOnSac } from '@/lib/engine/field';
import { DECK_TYPES, DeckCards, DeckType } from '@/lib/engine/Deck';
import { INTERNAL_ERRORS, FightError } from '@/lib/engine/Errors';
import { Event, eventSettlers } from '@/lib/engine/Events';
import { FIGHT_SIDES, Fight, FightOptions, FightSide, createFight, translateFight } from '@/lib/engine/Fight';
import { FightHost, createFightHost, createTick } from '@/lib/engine/Host';
import { FightPacket, FightTick, handleAction, handleResponse, startGame, translatePacket } from '@/lib/engine/Tick';
import { defaultFightOptions } from '@/lib/online/z';
import { rulesets } from '@/lib/defs/prints';
import { sigilInfos } from '@/lib/defs/sigils';
import { clone, shuffle } from '@/lib/utils';
import { oppositeSide } from '@/lib/engine/utils';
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

const RULESET = 'imfComp';
const DECK_SIZE = 20;
const MAX_MOVES = 600;

/** Plays a whole game where both sides pick random legal moves, checking invariants after every move. */
export interface RandomGameOpts {
    /** Called with the rules, pile sizes and opening packet, like the server saves for replays. */
    onStart?: (opts: FightOptions, deckSizes: Record<FightSide, Record<DeckType, number>>, packet: FightPacket, decks: Record<FightSide, DeckCards>) => void;
    /** Called after each move with the host as it was before the move. Return true to stop the game there. */
    onMove?: (before: FightHost, move: Move, packet: FightPacket) => boolean | void;
}

export async function playRandomGame(seed: string, opts: RandomGameOpts = {}): Promise<GameResult> {
    const rand = seedRandom(seed);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
    const shuffled = <T>(list: T[]) => shuffle(list.slice(), String(rand()));

    const { prints } = rulesets[RULESET];
    const playable = Object.keys(prints).filter(id => !prints[id].banned);
    const decks = Object.fromEntries(FIGHT_SIDES.map(side => [side, {
        main: Array.from({ length: DECK_SIZE }, () => pick(playable)),
        side: Array(10).fill('squirrel'),
    }])) as Record<FightSide, DeckCards>;

    const fight = createFight(defaultFightOptions(RULESET), FIGHT_SIDES, decks);
    let host = createFightHost(fight);
    const newTick = (h: FightHost): FightTick => createTick(h, {
        adapter: {
            async initDeck(side, deckType) {
                return shuffle(this.fight.decks[side][deckType].map((_, i) => i), `${seed}:${side}:${deckType}`);
            },
        },
    });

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

    let stopped = false;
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

        let moved = false;
        for (const move of candidates) {
            const snapshot = clone(host);
            const tick = newTick(host);
            try {
                const packet = 'action' in move
                    ? await handleAction(tick, side, move.action)
                    : await handleResponse(tick, side, move.res);
                result.moves.push(move);
                result.lastSettled = clone(packet.settled);
                receive(packet);
                for (const problem of checkInvariants(host)) report(problem);
                moved = true;
                if (opts.onMove?.(snapshot, move, packet)) stopped = true;
                break;
            } catch (err) {
                host = snapshot; // the server and client both drop the tick when a move fails
                if (err instanceof FightError && !INTERNAL_ERRORS.includes(err.type)) continue;
                report(`${JSON.stringify(move)} threw ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
                break;
            }
        }
        if (result.problems.length || stopped) break;
        if (!moved) {
            result.end = 'no-legal-move';
            break;
        }
    }
    const decksEmpty = FIGHT_SIDES.every(side => DECK_TYPES.every(deck => host.decks[side][deck].length === 0));
    if (result.end === 'move-limit' && decksEmpty) result.end = 'stalled';
    if (result.problems.length) result.end = 'problem';
    result.host = host;
    return result;
}

function candidateMoves(host: FightHost, side: FightSide, rand: () => number, shuffled: <T>(list: T[]) => T[]): Move[] {
    const { fight } = host;
    const { prints } = rulesets[fight.opts.ruleset];
    const lanes = [...Array(fight.opts.lanes).keys()];

    if (host.waitingFor) {
        const { req } = host.waitingFor;
        if (req.type === 'snipe') return shuffled(lanes).map(lane => ({ side, res: { type: 'snipe', lane } }));
        if (req.type === 'chooseDraw') return shuffled(req.choices).map(idx => ({ side, res: { type: 'chooseDraw', idx } }));
        return [];
    }

    if (fight.turn.phase === 'draw') {
        return shuffled(['main', 'side'] as const)
            .filter(deck => host.decks[side][deck].length > 0)
            .map(deck => ({ side, action: { type: 'draw', deck } }));
    }

    const actions: Action[] = [];
    const empty = lanes.filter(lane => !fight.field[side][lane]);
    const mustPlay = fight.mustPlay[side];

    if (mustPlay != null) {
        for (const lane of empty) actions.push({ type: 'play', card: mustPlay, lane });
        return shuffled(actions).map(action => ({ side, action }));
    }

    fight.hands[side].forEach((card, idx) => {
        const cost = prints[card.print].cost;
        if (cost?.type === 'blood') {
            // Sacrifice random cards until there's enough blood.
            const sacs: number[] = [];
            for (const lane of shuffled(lanes.filter(l => fight.field[side][l]))) {
                if (getBloods(prints, sacs.map(l => fight.field[side][l])) >= cost.amount) break;
                sacs.push(lane);
            }
            // The board UI refuses sacrifices that leave no room for the card (e.g. only sacrificing a Cat).
            // The engine doesn't check this itself; see the todo in regressions.test.ts.
            if (getRoomOnSac(fight.field[side], [card, ...sacs.map(l => fight.field[side][l])]) < 1) return;
            actions.push({ type: 'play', card: idx, lane: 0, sacs });
        } else {
            for (const lane of empty) actions.push({ type: 'play', card: idx, lane });
        }
    });
    for (const lane of lanes) {
        const card = fight.field[side][lane];
        if (!card) continue;
        for (const sigil of card.state.sigils) {
            if (!sigil.startsWith('activated') || !sigilInfos[sigil]) continue;
            // Energy Gun with nothing across from it throws an internal error instead of rejecting the move.
            // See the todo in regressions.test.ts.
            if (sigil === 'activatedDealDamage' && !fight.field[oppositeSide(side)][lane]) continue;
            actions.push({ type: 'activate', lane, sigil });
        }
        if (rand() < 0.05) actions.push({ type: 'hammer', lane });
    }

    const moves = shuffled(actions);
    // Ring the bell somewhere in the list so turns end at different points.
    moves.splice(Math.floor(rand() * (moves.length + 1)), 0, { type: 'bellRing' });
    return moves.map(action => ({ side, action }));
}

