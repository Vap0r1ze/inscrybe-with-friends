import { rulesets } from '../defs/prints';
import { initCardFromPrint } from './Card';
import type { DeckType } from './Deck';
import { getBloods, getMoxes } from './field';
import type { Fight, FightSide } from './Fight';
import type { FightHost } from './Host';

/** Max energy on either player's first turn. */
const FIRST_TURN_ENERGY = 1;

/** Whether a card can be paid for on a player's first turn, with at most these free cards on the board or hammered for bones. */
function isPlayable({ opts }: Fight, printId: string, freeCards: string[]): boolean {
    const { hammersPerTurn, lanes, ruleset } = opts;
    const { prints } = rulesets[ruleset];
    const { abundant, cost } = prints[printId];
    if (abundant) return false;
    if (!cost || cost.type === 'energy' && cost.amount <= FIRST_TURN_ENERGY) return true;

    let energy = FIRST_TURN_ENERGY;
    const board = freeCards.filter(id => {
        const { cost } = prints[id];
        if (!cost) return true;
        if (cost.type !== 'energy' || cost.amount > energy) return false;
        energy -= cost.amount;
        return true;
    }).slice(0, lanes).map(id => initCardFromPrint(prints, id));
    switch (cost.type) {
        case 'blood': return getBloods(prints, board) >= cost.amount;
        case 'bone': return (hammersPerTurn < 0 ? board.length : Math.min(board.length, hammersPerTurn)) >= cost.amount;
        case 'energy': return false;
        case 'mox': return (getMoxes(board) & cost.needs) === cost.needs;
    }
}

export function getOpeningDraws({ opts, decks }: Fight<FightSide>, side: FightSide): DeckType[] {
    return [decks[side].side.length ? 'side' : 'main', ...Array<DeckType>(opts.startingHand).fill('main')];
}

/**
 * If none of the main deck cards about to be dealt to `side` can be played on their first turn, swaps one of them with
 * the next card in the pile that can. Abundant cards never count, but the ones dealt can help pay. Does nothing if the
 * deck has no such card. Call after shuffling.
 */
export function makeHandFair({ fight, decks }: FightHost, side: FightSide) {
    const { main, side: sidePile } = decks[side];
    const cards = fight.decks[side];
    const { prints } = rulesets[fight.opts.ruleset];
    const isAbundant = (idx: number) => !!prints[cards.main[idx]].abundant;
    // Cards are drawn from the end
    const lastDealt = main.length - getOpeningDraws(fight, side).filter(type => type === 'main').length;
    if (lastDealt <= 0 || lastDealt >= main.length) return;

    const getFreeCards = (dealt: number[]) => [
        ...sidePile.slice(-1).map(idx => cards.side[idx]),
        ...dealt.filter(isAbundant).map(idx => cards.main[idx]),
    ];
    const dealt = main.slice(lastDealt);
    if (dealt.some(idx => isPlayable(fight, cards.main[idx], getFreeCards(dealt)))) return;

    const replaced = lastDealt + Math.max(dealt.findIndex(idx => !isAbundant(idx)), 0);
    const freeCards = getFreeCards(dealt.filter(idx => idx !== main[replaced]));
    const next = main.slice(0, lastDealt).findLastIndex(idx => isPlayable(fight, cards.main[idx], freeCards));
    if (next === -1) return;
    [main[replaced], main[next]] = [main[next], main[replaced]];
}
