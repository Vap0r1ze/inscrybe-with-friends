import { RulesetId, rulesets } from '../defs/prints';
import { Cost, getSideDeckPrintIds } from '../engine/Card';
import { DeckCards } from '../engine/Deck';
import { Rand, pickOne } from './guess';

/** The kinds of deck a bot can play. Mox decks need cards that work together, which picking at random won't give. */
export const DECK_THEMES = ['blood', 'bone', 'energy'] as const satisfies Cost['type'][];
export type DeckTheme = typeof DECK_THEMES[number];

const THEME_SIDE_CARDS: Record<DeckTheme, string> = { blood: 'squirrel', bone: 'skeleton', energy: 'emptyVessel' };

/** A legal deck of random cards that are free or share one kind of cost. */
export function randomDeck(ruleset: RulesetId, theme: DeckTheme, rand: Rand): DeckCards {
    const { prints, sideDecks, deckRules } = rulesets[ruleset];
    const pool = Object.keys(prints).filter(id => !prints[id].banned && (prints[id].cost?.type ?? theme) === theme);
    const side = Object.values(sideDecks).map(getSideDeckPrintIds).find(ids => ids[0] === THEME_SIDE_CARDS[theme]);
    if (!side) throw new Error(`${ruleset} has no side deck for ${theme} decks`);

    const main: string[] = [];
    let rares = 0;
    while (main.length < deckRules.minCards) {
        const id = pickOne(pool, rand);
        if (prints[id].rare) {
            if (rares >= deckRules.maxRares || main.filter(other => other === id).length >= deckRules.maxRareCopies) continue;
            rares++;
        }
        main.push(id);
    }
    return { main, side };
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
