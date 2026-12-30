import { sigils } from '../defs/sigils';
import { PlayerMessage } from '../engine/Actions';
import { Card } from '../engine/Card';
import { DECK_TYPES } from '../engine/Deck';
import { FightError } from '../engine/Errors';
import { FIGHT_SIDES, FightSide } from '../engine/Fight';
import { FightHost, copyHost, createTick } from '../engine/Host';
import { shuffleDecks } from '../engine/random';
import { handleMessage } from '../engine/Tick';
import { oppositeSide } from '../engine/utils';

/** The game after a move, or null if the move breaks. Leaves `host` alone. */
export function tryMove(host: FightHost, side: FightSide, move: PlayerMessage): FightHost | null {
    const next = copyHost(host);
    try {
        handleMessage(createTick(next, { adapter: shuffleDecks }), side, move);
        return next;
    } catch (err) {
        if (err instanceof FightError) return null;
        throw err;
    }
}

/**
 * Moves already tried from one point in a turn, and what was tried after each of them. Bots plan the same turn on
 * several guesses of the hidden cards, which rarely make a difference to what a move does. So a move is only played
 * out on the first guess, and the others reuse the board it led to.
 */
export type TriedMoves = Map<string, { after: FightHost; next: TriedMoves }>;

/** Cards in hand mostly can't matter until they're played. This is for the few that can, like Corpse Eater. */
const actsInHand = (card: Card) => card.state.sigils.some(sigil => {
    const { runAt, runAs } = sigils[sigil];
    return runAt !== 'field' && (runAs === 'global' || runAs === 'drawn');
});

/** Whether moves on this guess can be shared with other guesses. */
export const canShare = ({ fight }: FightHost) => !FIGHT_SIDES.some(side => fight.hands[side].some(actsInHand));

/** Whether a move did something that would turn out differently on another guess: drew a card, or rolled a dice. */
function usedGuess(before: FightHost, after: FightHost, side: FightSide) {
    const them = oppositeSide(side);
    return before.rolls !== after.rolls
        // Their hand only grows on some moves, like striking a Beehive
        || before.fight.hands[them].length !== after.fight.hands[them].length
        // They list the cards left in the pile
        || after.fight.waitingFor?.req.type === 'chooseDraw' || after.fight.waitingFor?.req.type === 'trade'
        || FIGHT_SIDES.some(side => DECK_TYPES.some(type => before.decks[side][type].length !== after.decks[side][type].length));
}

function getMoveKey({ fight }: FightHost, side: FightSide, move: PlayerMessage): string {
    if (move.type === 'response') return JSON.stringify(move.res);
    const { action } = move;
    // The card can be the one that was just drawn, which is different on every guess
    if (action.type === 'play') return `play ${action.card} ${fight.hands[side][action.card].print} ${action.lane} ${action.sacs}`;
    return 'lane' in action ? `${action.type} ${action.lane}` : action.type;
}

/** Puts this guess's hidden cards on the board that a move led to on another guess. */
function withGuess(after: FightHost, guess: FightHost, side: FightSide): FightHost {
    const known = guess.fight.hands[side];
    const hands = {
        ...guess.fight.hands,
        [side]: after.fight.hands[side].map(card => known.find(({ uid }) => uid === card.uid) ?? card),
    };
    return { ...after, fight: { ...after.fight, hands, decks: guess.fight.decks }, decks: guess.decks, seed: guess.seed };
}

/** `tryMove`, but looks in `tried` first. Also returns where to look for the moves after this one, if they can be shared. */
export function tryMoveOnce(host: FightHost, side: FightSide, move: PlayerMessage, tried: TriedMoves | null): [FightHost | null, TriedMoves | null] {
    if (!tried) return [tryMove(host, side, move), null];
    const key = getMoveKey(host, side, move);
    const known = tried.get(key);
    if (known) return [withGuess(known.after, host, side), known.next];

    const after = tryMove(host, side, move);
    if (!after || usedGuess(host, after, side)) return [after, null];
    const next: TriedMoves = new Map();
    tried.set(key, { after, next });
    return [after, next];
}
