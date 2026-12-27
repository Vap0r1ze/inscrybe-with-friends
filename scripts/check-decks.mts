// Checks how good drafted bot decks are: how often they, and random decks of the same theme, beat random decks.
//   pnpm bots:decks [ruleset] [games per theme] [noise]
import { seedRandom } from '../lib/seedRandom';
import { DECK_THEMES, DeckTheme, draftDeck, randomDeck } from '../lib/bot/decks';
import { RulesetId, isRulesetId } from '../lib/defs/prints';
import { pickOne } from '../lib/bot/guess';
import { Player, playMatch } from '../lib/bot/match';
import { chooseMove } from '../lib/bot/search';
import { inParallel } from './parallel.mjs';

const args = process.argv.slice(2);
const RULESET: RulesetId = args.length && isRulesetId(args[0]) ? args.shift() as RulesetId : 'imfComp';
const [games = 200, noise = 0] = args.map(Number);

const player: Player = (view, rand) => chooseMove(view, { depth: 8, width: 3, guesses: 1, reply: false, temperature: 0 }, rand);

const playAll = await inParallel(async ({ theme, game }: { theme: DeckTheme; game: number }) => {
    const seed = `check:${theme}:${game}`;
    const rand = seedRandom(`${seed}:decks`);
    // Both kinds of deck face the same opponents, from the same seat
    const opponent = randomDeck(RULESET, [pickOne(DECK_THEMES, rand)], rand);
    const seat = game % 2 ? 'opposing' : 'player';
    const won = { drafted: false, random: false };
    for (const kind of ['drafted', 'random'] as const) {
        const deck = kind === 'drafted' ? draftDeck(RULESET, [theme], noise, rand) : randomDeck(RULESET, [theme], rand);
        const decks = seat === 'player' ? { player: deck, opposing: opponent } : { player: opponent, opposing: deck };
        const { winner } = await playMatch(decks, { player, opposing: player }, seed, RULESET);
        won[kind] = winner === seat;
    }
    return { theme, won };
});

if (playAll) {
    const results = await playAll(DECK_THEMES.flatMap(theme => Array.from({ length: games }, (_, game) => ({ theme, game }))));
    for (const theme of DECK_THEMES) {
        const total = (kind: 'drafted' | 'random') => results.filter(result => result.theme === theme && result.won[kind]).length;
        console.log(`${theme}: drafted decks won ${total('drafted')} of ${games}, random ones ${total('random')} of ${games}`);
    }
}
