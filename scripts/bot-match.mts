// Plays two bots against each other and prints how often each one wins:
//   pnpm bots <a> <b> [games] [seed]
// Both get the same random deck, and each deck is played twice with the seats swapped.
import { seedRandom } from '../lib/seedRandom';
import { DECK_THEMES, randomDeck } from '../lib/bot/decks';
import { pickOne } from '../lib/bot/guess';
import { BOT_LEVELS, isBotLevel } from '../lib/bot/levels';
import { Player, playMatch } from '../lib/bot/match';
import { chooseMove } from '../lib/bot/search';
import { getLegalMoves } from '../lib/engine/moves';
import { inParallel } from './parallel.mjs';

interface Tally { wins: number; losses: number; draws: number; times: number[] }

const [nameA, nameB, gamesArg = '200', seed = '1'] = process.argv.slice(2);

function getPlayer(name: string, times?: number[]): Player {
    if (name === 'random') return async ({ fight, side }, rand) => pickOne(getLegalMoves(fight, side), rand);
    if (!isBotLevel(name)) throw new Error(`Unknown bot "${name}". Pick from: random, ${Object.keys(BOT_LEVELS).join(', ')}`);
    return async (view, rand) => {
        const start = performance.now();
        const move = await chooseMove(view, BOT_LEVELS[name], rand);
        times?.push(performance.now() - start);
        return move;
    };
}

async function play(first: number, step: number, games: number): Promise<Tally> {
    const tally: Tally = { wins: 0, losses: 0, draws: 0, times: [] };
    const a = getPlayer(nameA, tally.times);
    const b = getPlayer(nameB);
    for (let game = first; game < games; game += step) {
        const gameSeed = `${seed}:${game >> 1}`;
        const rand = seedRandom(`${gameSeed}:deck`);
        const deck = randomDeck('imfComp', [pickOne(DECK_THEMES, rand)], rand);
        const seat = game % 2 ? 'opposing' : 'player';
        const { winner } = await playMatch(
            { player: deck, opposing: deck },
            seat === 'player' ? { player: a, opposing: b } : { player: b, opposing: a },
            gameSeed,
        );
        if (!winner) tally.draws++;
        else if (winner === seat) tally.wins++;
        else tally.losses++;
    }
    return tally;
}

const games = Number(gamesArg);
// Fail on a bad name here, not once in every worker
getPlayer(nameA);
getPlayer(nameB);

const tallies = await inParallel((worker, workers) => play(worker, workers, games));
if (tallies) {
    const sum = (key: 'wins' | 'losses' | 'draws') => tallies.reduce((total, tally) => total + tally[key], 0);
    const times = tallies.flatMap(tally => tally.times).sort((a, b) => a - b);
    const at = (part: number) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * part))] ?? 0);
    console.log(`${nameA} beat ${nameB} in ${sum('wins')} of ${games} games (${sum('losses')} lost, ${sum('draws')} unfinished)`);
    if (times.length) console.log(`${nameA} took ${at(0.5)} ms per move, ${at(0.95)} ms at the 95th percentile, ${at(1)} ms at most`);
}
