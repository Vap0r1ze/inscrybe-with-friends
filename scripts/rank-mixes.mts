import lodash from 'lodash';
import { seedRandom } from '../lib/seedRandom';
import { draftDeck, randomDeck } from '../lib/bot/decks';
import { Rand } from '../lib/bot/guess';
import { BOT_LEVELS, BotLevel, getDraftNoise } from '../lib/bot/levels';
import { Player, playMatch } from '../lib/bot/match';
import { ALL_MIXES, LEVELS, LevelMixes, MIXES_PER_LEVEL, Mix, MixPlan, encodeMixPlan, getMixName, getMixes } from '../lib/bot/mixes';
import { chooseMove } from '../lib/bot/search';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '../lib/defs/prints';
import { fromEntries, upperFirst } from '../lib/utils';
import { inParallel } from './parallel.mjs';

const { mean, sortBy, sum } = lodash;

const ROUND_GAMES = 4;
const FIRST_CUT = 8;
const CERTAINTY = 2.5;

const args = process.argv.slice(2);
const named = args.length && !Number(args[0]) ? args.shift()! : null;
if (named && !isRulesetId(named)) throw new Error(`Unknown ruleset "${named}". Pick from: ${RULESET_IDS.join(', ')}`);
const RULESETS = named ? [named as RulesetId] : RULESET_IDS;
const MAX_GAMES = Number(args[0] ?? 40);

interface Task { ruleset: RulesetId; level: BotLevel; a: number; b: number; game: number }

const makeDeck = (ruleset: RulesetId, level: BotLevel, mix: Mix, rand: Rand) => {
    const noise = getDraftNoise(BOT_LEVELS[level]);
    return noise == null ? randomDeck(ruleset, mix, rand) : draftDeck(ruleset, mix, noise, rand);
};

const getPlayer = (level: BotLevel): Player => (view, rand) => {
    const settings = BOT_LEVELS[level];
    const isDraw = view.fight.turn.phase === 'draw';
    return chooseMove(view, { ...settings, guesses: 1, ...isDraw && { width: 1, reply: false, drawGuesses: 2 } }, rand);
};

const playAll = await inParallel(async ({ ruleset, level, a, b, game }: Task): Promise<number> => {
    const seed = `mixes:${ruleset}:${level}:${a}:${b}:${game}`;
    const rand = seedRandom(`${seed}:decks`);
    const [first, second] = [a, b].map(i => makeDeck(ruleset, level, ALL_MIXES[i], rand));
    const seat = game % 2 ? 'opposing' : 'player';
    const decks = seat === 'player' ? { player: first, opposing: second } : { player: second, opposing: first };
    const player = getPlayer(level);
    const { winner } = await playMatch(decks, { player, opposing: player }, seed, ruleset);
    return !winner ? 0.5 : Number(winner === seat);
});

class Ranking {
    private wins = ALL_MIXES.map(() => ALL_MIXES.map(() => 0));
    private games = ALL_MIXES.map(() => ALL_MIXES.map(() => 0));
    private mixes: number[];
    private pairs: (readonly [number, number])[];
    private open: Set<number>;
    private rounds = 0;

    constructor(readonly ruleset: RulesetId, readonly level: BotLevel) {
        this.mixes = getMixes(ruleset).map(mix => ALL_MIXES.indexOf(mix));
        this.pairs = this.mixes.flatMap((a, i) => this.mixes.slice(i + 1).map(b => [a, b] as const));
        this.open = new Set(this.mixes);
    }

    getTasks(): Task[] {
        const { ruleset, level, rounds } = this;
        const count = Math.min(ROUND_GAMES, MAX_GAMES - rounds * ROUND_GAMES);
        if (count <= 0) return [];
        return this.pairs.filter(([a, b]) => this.open.has(a) || this.open.has(b)).flatMap(([a, b]) => (
            Array.from({ length: count }, (_, i) => ({ ruleset, level, a, b, game: rounds * ROUND_GAMES + i }))
        ));
    }

    addResults(tasks: Task[], results: number[]) {
        for (const [i, { a, b }] of tasks.entries()) {
            this.wins[a][b] += results[i];
            this.wins[b][a] += 1 - results[i];
            this.games[a][b]++;
            this.games[b][a]++;
        }
        this.rounds++;
        if (this.rounds * ROUND_GAMES < FIRST_CUT) return;
        const ranked = this.rank();
        const cutoff = (ranked[MIXES_PER_LEVEL - 1].rate + ranked[MIXES_PER_LEVEL].rate) / 2;
        this.open = new Set(ranked.filter(({ rate, error }) => Math.abs(rate - cutoff) < CERTAINTY * error).map(({ mix }) => mix));
    }

    rank() {
        return sortBy(this.mixes.map(mix => {
            const rivals = this.mixes.filter(rival => rival !== mix);
            const rate = mean(rivals.map(rival => this.wins[mix][rival] / this.games[mix][rival]));
            const spread = sum(rivals.map(rival => {
                const games = this.games[mix][rival];
                const likely = (this.wins[mix][rival] + 1) / (games + 2);
                return likely * (1 - likely) / games;
            }));
            return { mix, rate, error: Math.sqrt(spread) / rivals.length };
        }), ({ rate }) => -rate);
    }
}

if (playAll) {
    const rankings = RULESETS.flatMap(ruleset => LEVELS.map(level => new Ranking(ruleset, level)));
    const start = performance.now();
    let played = 0;
    for (let round = 1; ; round++) {
        const batches = rankings.map(ranking => ({ ranking, tasks: ranking.getTasks() })).filter(({ tasks }) => tasks.length);
        if (!batches.length) break;
        const results = await playAll(batches.flatMap(({ tasks }) => tasks));
        for (const { ranking, tasks } of batches) ranking.addResults(tasks, results.splice(0, tasks.length));
        played += batches.reduce((total, { tasks }) => total + tasks.length, 0);
        console.log(`Round ${round}: ${played} games so far, ${Math.round((performance.now() - start) / 1000)}s`);
    }

    const plan: MixPlan = {};
    for (const ruleset of RULESETS) {
        const levels = rankings.filter(ranking => ranking.ruleset === ruleset).map(ranking => ({ level: ranking.level, ranked: ranking.rank() }));
        plan[ruleset] = fromEntries(levels.map(({ level, ranked }) => [level, ranked.slice(0, MIXES_PER_LEVEL).map(({ mix }) => ALL_MIXES[mix])])) as LevelMixes;
        for (const { level, ranked } of levels) {
            console.log(`\n${rulesets[ruleset].name}, ${upperFirst(level)}`);
            for (const [i, { mix, rate }] of ranked.entries()) {
                if (i === MIXES_PER_LEVEL) console.log('  --');
                console.log(`  ${getMixName(ALL_MIXES[mix]).padEnd(24)}${Math.round(rate * 100)}%`);
            }
        }
    }
    console.log(`\nRedraft code, for the bots page:\n${encodeMixPlan(plan)}`);
}
