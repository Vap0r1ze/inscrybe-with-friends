import { PlayerMessage } from '../engine/Actions';
import { Card } from '../engine/Card';
import { DECK_TYPES, DeckType } from '../engine/Deck';
import { FightError } from '../engine/Errors';
import { FIGHT_SIDES, FightSide } from '../engine/Fight';
import { FightHost, createTick } from '../engine/Host';
import { getLegalMoves } from '../engine/moves';
import { shuffleDecks } from '../engine/random';
import { handleMessage } from '../engine/Tick';
import { oppositeSide } from '../engine/utils';
import { Rand, guessHost, pickOne } from './guess';
import { ScoreWeights, WIN_SCORE, getLoser, scoreFight, scoreTurnEnd } from './score';
import { SeatView } from './view';

export interface BotSettings {
    /** How many moves of its own turn it plans before ringing the bell. 1 only weighs up single moves. */
    depth: number;
    /** How many of the best lines it keeps after each move. */
    width: number;
    /** How many versions of the hidden cards it plans on. */
    guesses: number;
    /** Also plays out the opponent's next turn for its best lines. */
    reply: boolean;
    /** How easily it settles for a worse move, in points of board score. 0 always plays the best one it found. */
    temperature: number;
    weights?: ScoreWeights;
}

/** One way to play out a turn. */
interface Line {
    first: PlayerMessage;
    end: FightHost;
    score: number;
}

/** Whose move it is. */
export const getMover = ({ fight }: FightHost): FightSide => fight.waitingFor?.side ?? fight.turn.side;

const BELL: PlayerMessage = { type: 'action', action: { type: 'bellRing' } };
const isBell = (move: PlayerMessage) => move.type === 'action' && move.action.type === 'bellRing';
/** Ending the turn early and hammering your own card for nothing look broken, not careless. */
const isOddMistake = (move: PlayerMessage) => isBell(move) || move.type === 'action' && move.action.type === 'hammer';

/** Which moves lead to the same place as others tried already, so only one of them is worth looking into. */
function isRepeat(host: FightHost, side: FightSide, move: PlayerMessage, seen: Set<string>) {
    let what: unknown;
    const { hands, decks } = host.fight;
    if (move.type === 'response' && move.res.type === 'chooseDraw') what = decks[side].main[move.res.idx];
    else if (move.type === 'action' && move.action.type === 'play') {
        const { print, state } = hands[side][move.action.card];
        what = [print, state, move.action.lane, move.action.sacs];
    } else return false;
    const key = JSON.stringify(what);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
}

function getUsefulMoves(host: FightHost, side: FightSide): PlayerMessage[] {
    const seen = new Set<string>();
    return getLegalMoves(host.fight, side).filter(move => !isRepeat(host, side, move, seen));
}

/** Like `clone`, but quicker than going through JSON. */
function copyData<T>(data: T): T {
    if (typeof data !== 'object' || data === null) return data;
    if (Array.isArray(data)) return data.map(copyData) as T;
    const copy: Record<string, unknown> = {};
    for (const key in data) copy[key] = copyData(data[key]);
    return copy as T;
}

/** Deck lists and rules never change, so copies share them. This is the search's busiest function. */
function copyHost(host: FightHost): FightHost {
    const { decks, opts, ...fight } = host.fight;
    const copy = copyData({ ...host, fight });
    return { ...copy, fight: { ...copy.fight, decks, opts } };
}

/** The game after a move, or null if the move breaks. Leaves `host` alone. */
async function tryMove(host: FightHost, side: FightSide, move: PlayerMessage): Promise<FightHost | null> {
    const next = copyHost(host);
    try {
        await handleMessage(createTick(next, { adapter: shuffleDecks }), side, move);
        return next;
    } catch (err) {
        if (err instanceof FightError) return null;
        throw err;
    }
}

/** The same for two boards that only differ in how they came about. */
function describeBoard({ fight }: FightHost, side: FightSide): string {
    const describe = (card: Card | null) => card && [card.print, card.state];
    return JSON.stringify([
        FIGHT_SIDES.map(s => fight.field[s].map(describe)),
        fight.hands[side].map(card => JSON.stringify(describe(card))).sort(),
        fight.mustPlay[side] == null ? null : fight.hands[side][fight.mustPlay[side]].print,
        fight.points, fight.players, fight.turn, fight.waitingFor,
    ]);
}

/**
 * Plays out one side's turn in many ways, keeping only the most promising lines after each move (a beam search).
 * Every line it returns goes up to the end of the turn, or of the game. Best first.
 */
async function searchTurn(root: FightHost, side: FightSide, { depth, width, weights }: BotSettings): Promise<Line[]> {
    type Step = Omit<Line, 'first'> & { first: PlayerMessage | null };
    const lines: Line[] = [];
    const seen = new Set<string>();
    let steps: Step[] = [{ first: null, end: root, score: 0 }];

    for (let moves = 0; steps.length; moves++) {
        const next: Line[] = [];
        for (const { first, end } of steps) {
            const isPlacing = end.fight.mustPlay[side] != null;
            // Out of moves to plan: ring the bell, but not between a sacrifice and the card it was for
            const mustStop = moves >= depth && !isPlacing && !end.fight.waitingFor && end.fight.turn.phase === 'play';
            for (const move of mustStop ? [BELL] : getUsefulMoves(end, side)) {
                const after = await tryMove(end, side, move);
                if (!after) continue;
                const line = { first: first ?? move, end: after };
                if (getLoser(after.fight) || getMover(after) !== side) {
                    lines.push({ ...line, score: scoreTurnEnd(after.fight, side, weights) });
                    continue;
                }
                const board = describeBoard(after, side);
                if (seen.has(board)) continue;
                seen.add(board);
                next.push({ ...line, score: scoreFight(after.fight, side, weights) });
            }
        }
        // A sacrifice looks bad until its card is down, so those lines are kept apart from the rest
        const byScore = next.sort((a, b) => b.score - a.score);
        const isPlacing = (line: Line) => line.end.fight.mustPlay[side] != null;
        steps = [
            ...byScore.filter(line => !isPlacing(line)).slice(0, width),
            ...byScore.filter(isPlacing).slice(0, width),
        ];
    }
    return lines.sort((a, b) => b.score - a.score);
}

// The opponent's reply is searched less, since their hand is a guess anyway
const REPLY_SETTINGS = { depth: 5, width: 1 };
const REPLY_LINES = 6;
/** How much the board after the reply counts, next to the board before it. */
const REPLY_WEIGHT = 0.5;

/** The line's score once the opponent has drawn a card and played their best turn. */
async function scoreReply(line: Line, side: FightSide, settings: BotSettings, pile: DeckType): Promise<number> {
    if (getLoser(line.end.fight)) return line.score;
    const them = oppositeSide(side);
    let host: FightHost | null = line.end;
    if (getMover(host) === them && host.fight.turn.phase === 'draw') {
        const draws = getLegalMoves(host.fight, them);
        const draw = draws.find(move => move.type === 'action' && move.action.type === 'draw' && move.action.deck === pile) ?? draws[0];
        host = await tryMove(host, them, draw);
    }
    if (!host || getMover(host) !== them) return line.score;

    const [reply] = await searchTurn(host, them, { ...settings, ...REPLY_SETTINGS });
    if (!reply) return line.score;
    return -REPLY_WEIGHT * reply.score + (1 - REPLY_WEIGHT) * line.score;
}

/** Scores each first move by the best line that starts with it, on one guess of the hidden cards. */
async function scoreMoves(host: FightHost, side: FightSide, settings: BotSettings, rand: Rand) {
    let lines: Line[] = [];
    if (host.fight.turn.phase === 'draw') {
        // Each pile gets its own search, or the first card drawn would decide which pile looks better
        for (const move of getUsefulMoves(host, side)) {
            const after = await tryMove(host, side, move);
            if (after) lines.push(...(await searchTurn(after, side, settings)).map(line => ({ ...line, first: move })));
        }
        lines.sort((a, b) => b.score - a.score);
    } else {
        lines = await searchTurn(host, side, settings);
    }

    const best = new Map<string, Line>();
    for (const line of lines) {
        const key = JSON.stringify(line.first);
        if (!best.has(key)) best.set(key, line);
    }
    const scores = [...best.values()].slice(0, settings.reply ? REPLY_LINES : undefined);
    if (settings.reply) {
        // They draw from the same pile after every line, so luck doesn't favour one of the lines
        const pile = pickOne(DECK_TYPES, rand);
        for (const line of scores) line.score = await scoreReply(line, side, settings, pile);
    }
    return scores;
}

/** Picks the best move, or one a little worse now and then. `scores` is best first. */
function pickMove(scores: { move: PlayerMessage; score: number }[], temperature: number, rand: Rand): PlayerMessage {
    const [best] = scores;
    // However careless, it never overlooks a win
    if (temperature <= 0 || best.score >= WIN_SCORE) return best.move;
    const options = scores.filter(({ move }) => move === best.move || !isOddMistake(move));
    const chances = options.map(({ score }) => Math.exp((score - best.score) / temperature));
    let left = rand() * chances.reduce((a, b) => a + b, 0);
    for (const [i, chance] of chances.entries()) {
        left -= chance;
        if (left <= 0) return options[i].move;
    }
    return best.move;
}

// A pile's next card is a guess, so a few guesses say little about which pile to draw from
const DRAW_GUESSES = 8;

/** What a bot does next in its seat. Only call it when the bot has a move to make. */
export async function chooseMove<Side extends FightSide>(view: SeatView<Side>, settings: BotSettings, rand: Rand): Promise<PlayerMessage> {
    const { side, fight } = view;
    const moves = getLegalMoves(fight, side);
    if (!moves.length) throw new Error('It isn\'t this bot\'s move');
    if (moves.length === 1) return moves[0];

    const guesses = Math.max(settings.guesses, fight.turn.phase === 'draw' ? DRAW_GUESSES : 1);
    const totals = new Map<string, { move: PlayerMessage; score: number; count: number }>();
    for (let i = 0; i < guesses; i++) {
        for (const { first, score } of await scoreMoves(guessHost(view, rand), side, settings, rand)) {
            const key = JSON.stringify(first);
            const total = totals.get(key) ?? { move: first, score: 0, count: 0 };
            total.score += score;
            total.count++;
            totals.set(key, total);
        }
    }

    // Moves that only looked good on some guesses can't be compared fairly with the rest
    const most = Math.max(0, ...[...totals.values()].map(({ count }) => count));
    const scores = [...totals.values()]
        .filter(({ count }) => count === most)
        .map(({ move, score, count }) => ({ move, score: score / count }))
        .sort((a, b) => b.score - a.score);
    if (!scores.length) return moves.find(isBell) ?? moves[0];
    return pickMove(scores, settings.temperature, rand);
}
