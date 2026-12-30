import { RulesetId, rulesets } from '../defs/prints';
import { Card, hasSideDecks, initCardFromPrint } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import { getMoxes } from '../engine/field';
import { FIGHT_SIDES, Fight, FightSide } from '../engine/Fight';
import { FightHost, copyFight } from '../engine/Host';
import { oppositeSide } from '../engine/utils';
import { clone, memoize, shuffle } from '../utils';
import { getFuelPools } from './fuel';
import { SeatView } from './view';

/** Returns numbers from 0 up to 1, like Math.random. */
export type Rand = () => number;

export const pickOne = <T>(list: readonly T[], rand: Rand): T => list[Math.floor(rand() * list.length)];

// What the opponent's piles are assumed to hold. Players can't see each other's pile sizes.
const GUESSED_PILES = { main: 10, side: 5 };
/** How often a card in the opponent's hand is assumed to come from their side deck. */
const SIDE_CARD_CHANCE = 0.35;
/** How often the opponent's side deck is assumed to also have a card that nothing on their board points to. */
const MIX_CHANCE = 0.3;

// Remembered, since bots guess before every move
const getSideCards = memoize((ruleset: RulesetId) => (
    getFuelPools(ruleset).flatMap(({ pool }) => pool)
));
/** Cards the opponent's side deck could be made of, going by the ones on their board and what those cost. */
function guessSideMix(ruleset: RulesetId, theirCards: string[], rand: Rand): string[] {
    const { prints } = rulesets[ruleset];
    const sideCards = getSideCards(ruleset);
    const known = theirCards.find(id => sideCards.includes(id)) ?? pickOne(sideCards, rand);
    const { pool } = getFuelPools(ruleset).find(({ pool }) => pool.includes(known))!;
    if (pool.length === 1) return [...pool];

    const needs = theirCards.reduce((gems, id) => {
        const { cost } = prints[id];
        return cost?.type === 'mox' ? gems | cost.needs : gems;
    }, 0);
    const givesNeeded = (id: string) => !!(getMoxes([initCardFromPrint(prints, id)]) & needs);
    return pool.filter(id => id === known || theirCards.includes(id) || givesNeeded(id) || rand() < MIX_CHANCE);
}
/** Cards that are free or have one of these costs, or every card without any. `costs` is a list like "blood,bone". */
const getPool = memoize((ruleset: RulesetId, costs: string) => {
    const { prints } = rulesets[ruleset];
    const types: string[] = costs ? costs.split(',') : [];
    return Object.keys(prints).filter(id => {
        const { banned, cost } = prints[id];
        return !banned && (!cost || !types.length || types.includes(cost.type));
    });
});

/**
 * A whole game that fits what this seat can see: the opponent's cards, both pile orders and all future dice are
 * made up. Bots plan on these instead of the real game.
 */
export function guessHost<Side extends FightSide>({ side, fight: seen, left, pending }: SeatView<Side>, rand: Rand): FightHost {
    const { prints } = rulesets[seen.opts.ruleset];
    // The opponent's half is missing until it's filled in below
    const fight = copyFight(seen) as Fight<FightSide>;
    const them = oppositeSide(side);

    const theirCards = fight.field[them].flatMap(card => card ? [card.print] : []);
    const theirSideMix = guessSideMix(seen.opts.ruleset, theirCards, rand);
    // Most decks stick to a cost or two, so cards like the ones on their board are likelier
    const costs = new Set(theirCards.flatMap(id => prints[id].cost?.type ?? []));
    const pool = getPool(seen.opts.ruleset, [...costs].sort().join());
    // Starvation is only dealt to a player whose opponent has run out of cards
    const ranOut = (fight.players[side].starvations ?? 0) > 0;
    const guessCard = () => rand() < SIDE_CARD_CHANCE ? pickOne(theirSideMix, rand) : pickOne(pool, rand);
    const noSide = !hasSideDecks(rulesets[seen.opts.ruleset]);
    const theirDeck: DeckCards = ranOut ? { main: [], side: [] } : noSide ? {
        main: Array.from({ length: GUESSED_PILES.main + GUESSED_PILES.side }, guessCard),
        side: [],
    } : {
        main: Array.from({ length: GUESSED_PILES.main }, () => pickOne(pool, rand)),
        side: Array.from({ length: GUESSED_PILES.side }, () => pickOne(theirSideMix, rand)),
    };

    fight.decks[them] = theirDeck;
    fight.players[them].deckSizes = { main: theirDeck.main.length, side: theirDeck.side.length };
    fight.hands[them] ??= Array.from({ length: fight.players[them].handSize }, () => (
        initCardFromPrint(prints, guessCard())
    ));
    // Known to be mid-play, but not with which card
    fight.mustPlay[them] = null;

    const order = (idxs: number[]) => shuffle(idxs.slice(), `${rand()}`);
    const cards: (Card | null)[] = FIGHT_SIDES.flatMap(s => [...fight.field[s], ...fight.hands[s]]);
    return {
        fight,
        decks: {
            [side]: { main: order(left.main), side: order(left.side) },
            [them]: { main: theirDeck.main.map((_, i) => i), side: theirDeck.side.map((_, i) => i) },
        } as FightHost['decks'],
        backlog: pending ? clone(pending.backlog) : [],
        nextUid: Math.max(-1, ...cards.map(card => card?.uid ?? -1)) + 1,
        waitingFor: pending && {
            ...clone({ event: pending.event, sigil: pending.sigil, pos: pending.pos, print: pending.print }),
            side,
            req: clone(seen.waitingFor!.req),
        },
        seed: `guess:${rand()}`,
        rolls: 0,
    };
}
