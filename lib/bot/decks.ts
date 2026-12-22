import { RulesetId, rulesets } from '../defs/prints';
import { getSideDeckPrintIds, initCardFromPrint } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import { getMoxes } from '../engine/field';
import cardRatings from './card-ratings.json';
import { Rand, pickOne } from './guess';

/** The kinds of deck a bot can play. */
export const DECK_THEMES = ['blood', 'bone', 'energy', 'mox'] as const;
export type DeckTheme = typeof DECK_THEMES[number];

/** The side deck cards each theme can use. Which one a deck has also decides what goes in the rest of it. */
export const THEME_SIDE_CARDS: Record<DeckTheme, readonly string[]> = {
    blood: ['squirrel'],
    bone: ['skeleton'],
    energy: ['emptyVessel'],
    mox: ['moxG', 'moxO', 'moxB'],
};

/**
 * Cards a deck of this theme can hold: free ones, and those that share its kind of cost. Mox decks only get cards
 * that need the gem their side deck gives, along with anything that gives more gems.
 */
export function getThemePool(ruleset: RulesetId, theme: DeckTheme, sideCard: string): string[] {
    const { prints } = rulesets[ruleset];
    const gemsOf = (id: string) => getMoxes([initCardFromPrint(prints, id)]);
    return Object.keys(prints).filter(id => {
        const { banned, cost } = prints[id];
        if (banned) return false;
        if (!cost) return true;
        if (theme !== 'mox') return cost.type === theme;
        return cost.type === 'mox' ? (cost.needs & gemsOf(sideCard)) !== 0 : gemsOf(id) !== 0;
    });
}

/** Fills a deck with the cards `next` offers, skipping ones that would break the ruleset's limits. */
function buildDeck(ruleset: RulesetId, sideCard: string, next: () => string): DeckCards {
    const { prints, sideDecks, deckRules } = rulesets[ruleset];
    const side = Object.values(sideDecks).map(getSideDeckPrintIds).find(ids => ids[0] === sideCard);
    if (!side) throw new Error(`${ruleset} has no side deck of ${sideCard}`);

    const main: string[] = [];
    let rares = 0;
    while (main.length < deckRules.minCards) {
        const id = next();
        if (prints[id].rare) {
            if (rares >= deckRules.maxRares || main.filter(other => other === id).length >= deckRules.maxRareCopies) continue;
            rares++;
        }
        main.push(id);
    }
    return { main, side };
}

/** A legal deck of random cards that fit a theme. */
export function randomDeck(ruleset: RulesetId, theme: DeckTheme, rand: Rand): DeckCards {
    const sideCard = pickOne(THEME_SIDE_CARDS[theme], rand);
    const pool = getThemePool(ruleset, theme, sideCard);
    return buildDeck(ruleset, sideCard, () => pickOne(pool, rand));
}

/**
 * How much more often decks with each card win, e.g. 0.05 for 5% more games, by the deck's side card. Made by
 * `pnpm bots:train`.
 */
export type CardRatings = Partial<Record<RulesetId, Record<string, Record<string, number>>>>;
const ratings: CardRatings = cardRatings;

/** Copies of one common card in a drafted deck. Mox decks have few cards to choose from, so they repeat the good ones. */
const DRAFT_COPIES: Record<DeckTheme, number> = { blood: 2, bone: 2, energy: 2, mox: 4 };

/**
 * A legal deck of the best rated cards for a theme. `noise` shifts each card's rating at random by about that much,
 * so drafts differ: 0 always gives the same deck, apart from the gem color of a mox deck.
 */
export function draftDeck(ruleset: RulesetId, theme: DeckTheme, noise: number, rand: Rand): DeckCards {
    const sideCard = pickOne(THEME_SIDE_CARDS[theme], rand);
    const rated = ratings[ruleset]?.[sideCard];
    if (!rated) throw new Error(`No card ratings for ${ruleset}. Run pnpm bots:train`);
    const offers = getThemePool(ruleset, theme, sideCard)
        .map(id => ({ id, rating: (rated[id] ?? 0) + noise * (2 * rand() - 1) }))
        .sort((a, b) => b.rating - a.rating)
        .flatMap(({ id }) => Array<string>(DRAFT_COPIES[theme]).fill(id));
    return buildDeck(ruleset, sideCard, () => {
        const id = offers.shift();
        if (!id) throw new Error(`${ruleset} has too few cards for a ${theme} deck`);
        return id;
    });
}

/** The first bot's deck, made by hand: cheap creatures early, then hard hitters once its energy has grown. */
export const STARTER_DECK: DeckCards = {
    main: [
        'automaton', 'automaton',
        'minecart', 'minecart',
        'plasmaJimmy',
        'conduitPower', 'conduitPower',
        'leapingBot', 'leapingBot', 'leapingBot',
        'insectodrone', 'insectodrone', 'insectodrone',
        'gamblobot', 'gamblobot',
        'curveHopper',
        'thickBot',
        'bolthound', 'bolthound',
        'steambot',
    ],
    side: Array(10).fill('emptyVessel'),
};
