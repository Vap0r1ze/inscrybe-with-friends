// Checks how good drafted bot decks are: how often they, and random decks of the same theme, beat random decks.
//   pnpm bots:decks [games per theme] [noise]
import { seedRandom } from '../lib/seedRandom';
import { DECK_THEMES, draftDeck, randomDeck } from '../lib/bot/decks';
import { pickOne } from '../lib/bot/guess';
import { Player, playMatch } from '../lib/bot/match';
import { chooseMove } from '../lib/bot/search';
import { inParallel } from './parallel.mjs';

const RULESET = 'imfComp';
const [games = 200, noise = 0] = process.argv.slice(2).map(Number);

const player: Player = (view, rand) => chooseMove(view, { depth: 8, width: 3, guesses: 1, reply: false, temperature: 0 }, rand);

const results = await inParallel(async (worker, workers) => {
    const wins = DECK_THEMES.map(() => ({ drafted: 0, random: 0 }));
    for (let game = worker; game < games; game += workers) {
        for (const [i, theme] of DECK_THEMES.entries()) {
            const seed = `check:${theme}:${game}`;
            const rand = seedRandom(`${seed}:decks`);
            // Both kinds of deck face the same opponents, from the same seat
            const opponent = randomDeck(RULESET, [pickOne(DECK_THEMES, rand)], rand);
            const seat = game % 2 ? 'opposing' : 'player';
            for (const kind of ['drafted', 'random'] as const) {
                const deck = kind === 'drafted' ? draftDeck(RULESET, [theme], noise, rand) : randomDeck(RULESET, [theme], rand);
                const decks = seat === 'player' ? { player: deck, opposing: opponent } : { player: opponent, opposing: deck };
                const { winner } = await playMatch(decks, { player, opposing: player }, seed, RULESET);
                if (winner === seat) wins[i][kind]++;
            }
        }
    }
    return wins;
});

if (results) for (const [i, theme] of DECK_THEMES.entries()) {
    const total = (kind: 'drafted' | 'random') => results.reduce((sum, wins) => sum + wins[i][kind], 0);
    console.log(`${theme}: drafted decks won ${total('drafted')} of ${games}, random ones ${total('random')} of ${games}`);
}
