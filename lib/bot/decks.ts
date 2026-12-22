import { RulesetId, rulesets } from '../defs/prints';
import { Cost, getSideDeckPrintIds } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import cardRatings from './card-ratings.json';
import { Rand, pickOne } from './guess';

/** The kinds of deck a bot can play. Mox decks need cards that work together, which picking at random won't give. */
export const DECK_THEMES = ['blood', 'bone', 'energy'] as const satisfies Cost['type'][];
export type DeckTheme = typeof DECK_THEMES[number];

const THEME_SIDE_CARDS: Record<DeckTheme, string> = { blood: 'squirrel', bone: 'skeleton', energy: 'emptyVessel' };

/** Cards a deck of this theme can hold: free ones, and those that share its kind of cost. */
export function getThemePool(ruleset: RulesetId, theme: DeckTheme): string[] {
    const { prints } = rulesets[ruleset];
    return Object.keys(prints).filter(id => !prints[id].banned && (prints[id].cost?.type ?? theme) === theme);
}

/** Fills a deck with the cards `next` offers, skipping ones that would break the ruleset's limits. */
function buildDeck(ruleset: RulesetId, theme: DeckTheme, next: () => string): DeckCards {
    const { prints, sideDecks, deckRules } = rulesets[ruleset];
    const side = Object.values(sideDecks).map(getSideDeckPrintIds).find(ids => ids[0] === THEME_SIDE_CARDS[theme]);
    if (!side) throw new Error(`${ruleset} has no side deck for ${theme} decks`);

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

/** A legal deck of random cards that are free or share one kind of cost. */
export function randomDeck(ruleset: RulesetId, theme: DeckTheme, rand: Rand): DeckCards {
    const pool = getThemePool(ruleset, theme);
    return buildDeck(ruleset, theme, () => pickOne(pool, rand));
}

/** How much more often decks with each card win, e.g. 0.05 for 5% more games. Made by `pnpm bots:train`. */
export type CardRatings = Partial<Record<RulesetId, Record<DeckTheme, Record<string, number>>>>;
const ratings: CardRatings = cardRatings;

/** Copies of one common card in a drafted deck. */
const DRAFT_COPIES = 2;

/**
 * A legal deck of the best rated cards for a theme. `noise` shifts each card's rating at random by about that much,
 * so drafts differ: 0 always gives the same deck.
 */
export function draftDeck(ruleset: RulesetId, theme: DeckTheme, noise: number, rand: Rand): DeckCards {
    const rated = ratings[ruleset]?.[theme];
    if (!rated) throw new Error(`No card ratings for ${ruleset}. Run pnpm bots:train`);
    const offers = getThemePool(ruleset, theme)
        .map(id => ({ id, rating: (rated[id] ?? 0) + noise * (2 * rand() - 1) }))
        .sort((a, b) => b.rating - a.rating)
        .flatMap(({ id }) => Array<string>(DRAFT_COPIES).fill(id));
    return buildDeck(ruleset, theme, () => {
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
