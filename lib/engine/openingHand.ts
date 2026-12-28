import { rulesets } from '../defs/prints';
import { initCardFromPrint } from './Card';
import type { DeckType } from './Deck';
import { getBloods, getMoxes } from './field';
import type { Fight, FightSide } from './Fight';
import type { FightHost } from './Host';

/** Max energy on either player's first turn. */
const FIRST_TURN_ENERGY = 1;

/** Whether a card can be paid for on a player's first turn, with at most their opening side deck card on the board or hammered for a bone. */
function isPlayable(fight: Fight, printId: string, sideCard?: string): boolean {
    const { hammersPerTurn, ruleset } = fight.opts;
    const { prints } = rulesets[ruleset];
    const canPay = (id: string, energy: number, bones: number, field: string[]) => {
        const { cost } = prints[id];
        const cards = field.map(id => initCardFromPrint(prints, id));
        switch (cost?.type) {
            case undefined: return true;
            case 'blood': return getBloods(prints, cards) >= cost.amount;
            case 'bone': return bones >= cost.amount;
            case 'energy': return energy >= cost.amount;
            case 'mox': return (getMoxes(cards) & cost.needs) === cost.needs;
        }
    };
    if (canPay(printId, FIRST_TURN_ENERGY, 0, [])) return true;
    if (sideCard == null || !canPay(sideCard, FIRST_TURN_ENERGY, 0, [])) return false;
    const sideCost = prints[sideCard].cost;
    return canPay(printId, FIRST_TURN_ENERGY - (sideCost?.type === 'energy' ? sideCost.amount : 0), hammersPerTurn === 0 ? 0 : 1, [sideCard]);
}

export function getOpeningDraws({ opts, decks }: Fight<FightSide>, side: FightSide): DeckType[] {
    return [decks[side].side.length ? 'side' : 'main', ...Array<DeckType>(opts.startingHand).fill('main')];
}

/**
 * If none of the main deck cards about to be dealt to `side` can be played on their first turn, swaps the last of
 * them with the next card in the pile that can. Does nothing if the deck has no such card. Call after shuffling.
 */
export function makeHandFair({ fight, decks }: FightHost, side: FightSide) {
    const { main, side: sidePile } = decks[side];
    const sideCard = fight.decks[side].side[sidePile.at(-1)!];
    // Cards are drawn from the end
    const lastDealt = main.length - getOpeningDraws(fight, side).filter(type => type === 'main').length;
    if (lastDealt <= 0 || lastDealt >= main.length) return;

    const next = main.findLastIndex(idx => isPlayable(fight, fight.decks[side].main[idx], sideCard));
    if (next === -1 || next >= lastDealt) return;
    [main[lastDealt], main[next]] = [main[next], main[lastDealt]];
}
