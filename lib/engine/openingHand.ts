import { rulesets } from '../defs/prints';
import { hasSideDecks, initCardFromPrint } from './Card';
import type { DeckType } from './Deck';
import { getBloods, getMoxes } from './field';
import type { Fight, FightSide } from './Fight';
import type { FightHost } from './Host';
import { shuffle } from '../utils';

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
function dealPlayable({ fight, decks }: FightHost, side: FightSide) {
    const { main, side: sidePile } = decks[side];
    const sideCard = fight.decks[side].side[sidePile.at(-1)!];
    // Cards are drawn from the end
    const lastDealt = main.length - getOpeningDraws(fight, side).filter(type => type === 'main').length;
    if (lastDealt <= 0 || lastDealt >= main.length) return;

    const next = main.findLastIndex(idx => isPlayable(fight, fight.decks[side].main[idx], sideCard));
    if (next === -1 || next >= lastDealt) return;
    [main[lastDealt], main[next]] = [main[next], main[lastDealt]];
}

function findStarters({ fight, decks, seed }: FightHost, side: FightSide): number[] | undefined {
    const { hammersPerTurn, ruleset } = fight.opts;
    const { prints } = rulesets[ruleset];
    const pile = decks[side].main.map(idx => {
        const id = fight.decks[side].main[idx];
        return { idx, print: prints[id], card: initCardFromPrint(prints, id) };
    }).reverse();
    type PileCard = typeof pile[number];

    const free = pile.filter(({ print }) => !print.cost);
    const costsOne = (type: 'blood' | 'bone' | 'energy') => ({ print: { cost } }: PileCard) => cost?.type === type && cost.amount === 1;
    const findPair = (canFuel: (fuel: PileCard) => boolean, canPay: (card: PileCard, fuel: PileCard) => boolean) => {
        for (const fuel of free.filter(canFuel)) {
            const paid = pile.find(card => canPay(card, fuel));
            if (paid) return [fuel, paid];
        }
    };

    const options = [
        () => findPair(({ card }) => getBloods(prints, [card]) > 0, costsOne('blood')),
        () => hammersPerTurn === 0 ? undefined : findPair(({ card }) => !card.state.sigils.includes('boneless'), costsOne('bone')),
        () => findPair(({ card }) => getMoxes([card]) > 0, ({ print: { cost } }, fuel) =>
            cost?.type === 'mox' && (getMoxes([fuel.card]) & cost.needs) === cost.needs),
        () => pile.filter(costsOne('energy')).slice(0, 1),
    ];
    for (const option of shuffle(options, seed == null ? undefined : `${seed}:${side}:fair`)) {
        const found = option();
        if (found?.length) return found.map(({ idx }) => idx);
    }
}

export function makeHandFair(host: FightHost, side: FightSide) {
    const { fight, decks } = host;
    const { main } = decks[side];
    const starters = hasSideDecks(rulesets[fight.opts.ruleset]) || decks[side].side.length ? undefined : findStarters(host, side);
    if (!starters) return dealPlayable(host, side);

    const rest = main.filter(idx => !starters.includes(idx));
    const randomDraws = getOpeningDraws(fight, side).length - starters.length;
    rest.splice(Math.max(0, rest.length - randomDraws), 0, ...starters.reverse());
    decks[side].main = rest;
}
