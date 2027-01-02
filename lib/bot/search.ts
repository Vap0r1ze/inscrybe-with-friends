import { PlayerMessage } from '../engine/Actions';
import { Card } from '../engine/Card';
import { DECK_TYPES, DeckType } from '../engine/Deck';
import { FIGHT_SIDES, FightSide, PlayerState, getMover } from '../engine/Fight';
import { FightHost } from '../engine/Host';
import { getLegalMoves } from '../engine/moves';
import { oppositeSide } from '../engine/utils';
import { isEqual } from '../utils';
import { Rand, guessHost, pickOne } from './guess';
import { ScoreWeights, WIN_SCORE, getLoser, scoreFight, scoreTurnEnd } from './score';
import { TriedMoves, canShare, tryMove, tryMoveOnce } from './tryMove';
import { SeatView } from './view';

export interface BotSettings {
    /** How many moves of its own turn it plans before ringing the bell. 1 only weighs up single moves. */
    depth: number;
    /** How many of the best lines it keeps after each move. */
    width: number;
    /** How many versions of the hidden cards it plans on. */
    guesses: number;
    /** Also plays out the opponent's next turn, and then its own, for its best lines. */
    reply: boolean;
    /** How easily it settles for a worse move, in points of board score. 0 always plays the best one it found. */
    temperature: number;
    drawGuesses?: number;
    weights?: ScoreWeights;
}

/** A move in a line, the game it was made in, and the one before it. */
export interface Step {
    move: PlayerMessage;
    from: FightHost;
    prev: Step | null;
}

/** One way to play out a turn. */
export interface Line {
    first: PlayerMessage;
    last: Step;
    end: FightHost;
    tried: TriedMoves | null;
    score: number;
}

const BELL: PlayerMessage = { type: 'action', action: { type: 'bellRing' } };
const isBell = (move: PlayerMessage) => move.type === 'action' && move.action.type === 'bellRing';
/** Ending the turn early and hammering your own card for nothing look broken, not careless. */
const isOddMistake = (move: PlayerMessage) => isBell(move) || move.type === 'action' && move.action.type === 'hammer';

/** Whether two cards are the same apart from their uid. */
export function isSameCard(a: Card | null, b: Card | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.print !== b.print) return false;
    const [s, t] = [a.state, b.state];
    return s === t || s.health === t.health && s.power === t.power && !s.flipped === !t.flipped && !s.backward === !t.backward
        && !s.evolved === !t.evolved && !s.altPortrait === !t.altPortrait && s.uses === t.uses && s.sacs === t.sacs && s.maker === t.maker && s.irradiated === t.irradiated && (s.bonusHealth ?? 0) === (t.bonusHealth ?? 0)
        && s.growth?.[0] === t.growth?.[0] && s.growth?.[1] === t.growth?.[1]
        && s.sigils.length === t.sigils.length && s.sigils.every((sigil, i) => sigil === t.sigils[i]);
}

/** Legal moves, without those that do the same as one before them, like playing the other of two equal cards. */
function getUsefulMoves({ fight }: FightHost, side: FightSide): PlayerMessage[] {
    const hand = fight.hands[side];
    const deck = fight.decks[side].main;
    // Equal cards can be played in the same ways, so only the first of them counts
    const isFirst = hand.map((card, i) => hand.findIndex(other => isSameCard(card, other)) === i);
    const drawn = new Set<string>();
    return getLegalMoves(fight, side).filter(move => {
        if (move.type === 'action') return move.action.type !== 'play' || fight.mustPlay[side] != null || isFirst[move.action.card];
        if (move.res.type === 'pick' || move.res.type === 'relocate') return true;
        const given = move.res.type === 'trade' ? hand[move.res.card].print : '';
        const print = `${given}:${deck[move.res.idx]}`;
        if (drawn.has(print)) return false;
        drawn.add(print);
        return true;
    });
}

function hasSameCards(a: readonly Card[], b: readonly Card[]) {
    const left = b.slice();
    return a.length === b.length && a.every(card => {
        const i = left.findIndex(other => isSameCard(card, other));
        if (i >= 0) left.splice(i, 1);
        return i >= 0;
    });
}

const isSamePlayer = (a: PlayerState, b: PlayerState) => (
    a.deaths === b.deaths && a.bones === b.bones && a.energy[0] === b.energy[0] && a.energy[1] === b.energy[1]
    && a.handSize === b.handSize && a.turnHammers === b.turnHammers && (a.starvations ?? 0) === (b.starvations ?? 0)
    && (a.gems ?? 0) === (b.gems ?? 0)
    && DECK_TYPES.every(type => a.deckSizes[type] === b.deckSizes[type])
);

/** A number that is the same for boards that are the same, and mostly differs for the rest. Quicker than comparing them all. */
function getBoardKey({ fight }: FightHost): number {
    let key = 0;
    for (const side of FIGHT_SIDES) {
        const { bones, energy, handSize } = fight.players[side];
        key = Math.imul(key, 31) + bones + 17 * energy[0] + 131 * handSize | 0;
        for (const card of fight.field[side])
            key = Math.imul(key, 31) + (card ? 1 + card.state.health + 7 * card.state.sigils.length + 61 * card.print.length : 0) | 0;
    }
    return key;
}

/** Whether two games only differ in how they came about, and in what `side` can't see. */
export function isSameBoard({ fight: a }: Pick<FightHost, 'fight'>, { fight: b }: Pick<FightHost, 'fight'>, side: FightSide): boolean {
    const getMustPlay = ({ mustPlay, hands }: typeof a) => mustPlay[side] == null ? null : hands[side][mustPlay[side]].print;
    return FIGHT_SIDES.every(s => a.field[s].every((card, lane) => isSameCard(card, b.field[s][lane])))
        && hasSameCards(a.hands[side], b.hands[side])
        && getMustPlay(a) === getMustPlay(b)
        && a.turn.side === b.turn.side && a.turn.phase === b.turn.phase
        && FIGHT_SIDES.every(s => a.points[s] === b.points[s] && isSamePlayer(a.players[s], b.players[s]))
        && isEqual(a.waitingFor, b.waitingFor);
}

/**
 * Plays out one side's turn in many ways, keeping only the most promising lines after each move (a beam search).
 * Every line it returns goes up to the end of the turn, or of the game. Best first.
 */
export function searchTurn(root: FightHost, side: FightSide, { depth, width, weights }: BotSettings, tried: TriedMoves | null = null): Line[] {
    type Unfinished = Omit<Line, 'first' | 'last'> & { first: PlayerMessage | null; last: Step | null };
    const lines: Line[] = [];
    // By key, which leaves few boards to compare each one with
    const seen = new Map<number, FightHost[]>();
    let steps: Unfinished[] = [{ first: null, last: null, end: root, tried, score: 0 }];

    for (let moves = 0; steps.length; moves++) {
        const next: Line[] = [];
        for (const { first, last, end, tried } of steps) {
            const isPlacing = end.fight.mustPlay[side] != null;
            // Out of moves to plan: ring the bell, but not between a sacrifice and the card it was for
            const mustStop = moves >= depth && !isPlacing && !end.fight.waitingFor && end.fight.turn.phase === 'play';
            for (const move of mustStop ? [BELL] : getUsefulMoves(end, side)) {
                const [after, nextTried] = tryMoveOnce(end, side, move, tried);
                if (!after) continue;
                const line = { first: first ?? move, last: { move, from: end, prev: last }, end: after, tried: nextTried };
                if (getLoser(after.fight) || getMover(after) !== side) {
                    lines.push({ ...line, score: scoreTurnEnd(after.fight, side, weights) });
                    continue;
                }
                const key = getBoardKey(after);
                const alike = seen.get(key);
                if (alike?.some(other => isSameBoard(other, after, side))) continue;
                if (alike) alike.push(after);
                else seen.set(key, [after]);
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

// Turns after this one are searched less, since the cards they're played with are a guess anyway
const REPLY_SETTINGS = { depth: 5, width: 1 };
const REPLY_LINES = 6;
/** How much the board after the reply counts, next to the board before it. */
const REPLY_WEIGHT = 0.5;
/** How much the board after the bot's own next turn counts, next to all of that. More of it, or more turns, didn't help. */
const NEXT_TURN_WEIGHT = 0.5;

/** The best way found to play the turn that `side` is about to start, drawing from `pile` if it can. */
function searchNextTurn(host: FightHost, side: FightSide, settings: BotSettings, pile: DeckType): Line | null {
    let start: FightHost | null = host;
    if (getMover(host) === side && host.fight.turn.phase === 'draw') {
        const draws = getLegalMoves(host.fight, side);
        const draw = draws.find(move => move.type === 'action' && move.action.type === 'draw' && move.action.deck === pile) ?? draws[0];
        start = tryMove(host, side, draw);
    }
    if (!start || getMover(start) !== side) return null;
    return searchTurn(start, side, { ...settings, ...REPLY_SETTINGS })[0] ?? null;
}

/** The line's score once the opponent has played their best turn, and `side` its next one. */
function scoreReply(line: Line, side: FightSide, settings: BotSettings, pile: DeckType): number {
    if (getLoser(line.end.fight)) return line.score;
    const reply = searchNextTurn(line.end, oppositeSide(side), settings, pile);
    if (!reply) return line.score;
    const score = -REPLY_WEIGHT * reply.score + (1 - REPLY_WEIGHT) * line.score;
    if (getLoser(reply.end.fight)) return score;
    const next = searchNextTurn(reply.end, side, settings, 'main');
    return next ? NEXT_TURN_WEIGHT * next.score + (1 - NEXT_TURN_WEIGHT) * score : score;
}

/** Scores each first move by the best line that starts with it, on one guess of the hidden cards. */
function scoreMoves(host: FightHost, side: FightSide, settings: BotSettings, rand: Rand, tried: Record<DeckType | 'turn', TriedMoves>) {
    let lines: Line[] = [];
    if (host.fight.turn.phase === 'draw') {
        // Each pile gets its own search, or the first card drawn would decide which pile looks better
        for (const move of getUsefulMoves(host, side)) {
            const after = tryMove(host, side, move);
            const pile = move.type === 'action' && move.action.type === 'draw' ? move.action.deck : 'turn';
            if (after) lines.push(...searchTurn(after, side, settings, canShare(after) ? tried[pile] : null).map(line => ({ ...line, first: move })));
        }
        lines.sort((a, b) => b.score - a.score);
    } else {
        lines = searchTurn(host, side, settings, canShare(host) ? tried.turn : null);
    }

    const best = new Map<PlayerMessage, Line>();
    for (const line of lines) if (!best.has(line.first)) best.set(line.first, line);
    const scores = [...best.values()].slice(0, settings.reply ? REPLY_LINES : undefined);
    if (settings.reply) {
        // They draw from the same pile after every line, so luck doesn't favour one of the lines
        const pile = pickOne(DECK_TYPES, rand);
        for (const line of scores) line.score = scoreReply(line, side, settings, pile);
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

    const guesses = Math.max(settings.guesses, fight.turn.phase === 'draw' ? settings.drawGuesses ?? DRAW_GUESSES : 1);
    const totals = new Map<string, { move: PlayerMessage; score: number; count: number }>();
    const tried = { main: new Map(), side: new Map(), turn: new Map() };
    for (let i = 0; i < guesses; i++) {
        for (const { first, score } of scoreMoves(guessHost(view, rand), side, settings, rand, tried)) {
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
