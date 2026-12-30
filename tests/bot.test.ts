import { seedRandom } from '@/lib/seedRandom';
import { describe, expect, it } from 'vitest';
import { CardRatings, DECK_THEMES, STARTER_DECK, THEME_SIDE_MIXES, draftDeck, getMixKey, getSideMixes, getThemePool, randomDeck } from '@/lib/bot/decks';
import cardRatings from '@/lib/bot/card-ratings.json';
import { guessHost, pickOne } from '@/lib/bot/guess';
import { BOT_LEVELS, BotLevel, getLevelName, getLevelRank } from '@/lib/bot/levels';
import { Player, playMatch } from '@/lib/bot/match';
import { createPlanner } from '@/lib/bot/planner';
import { WIN_SCORE, scoreFight, scoreTurnEnd } from '@/lib/bot/score';
import { chooseMove } from '@/lib/bot/search';
import { zBotSettings } from '@/lib/bot/settings';
import { getDirectDamage } from '@/lib/bot/threat';
import { getSeatView } from '@/lib/bot/view';
import { RULESET_IDS, rulesets } from '@/lib/defs/prints';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { MoxType } from '@/lib/engine/constants';
import { FightSide } from '@/lib/engine/Fight';
import { FightHost } from '@/lib/engine/Host';
import { getLegalMoves } from '@/lib/engine/moves';
import { clone } from '@/lib/utils';
import { Scenario, scenario } from './harness';
import { checkInvariants, sideOf } from './invariants';
import { playRandomGame } from './random-games';

const LEVELS = Object.keys(BOT_LEVELS) as BotLevel[];
const bot = (level: BotLevel): Player => (view, rand) => chooseMove(view, BOT_LEVELS[level], rand);
const randomPlayer: Player = async ({ fight, side }, rand) => pickOne(getLegalMoves(fight, side), rand);

/** Lets a bot play until its turn ends, or the game does. */
async function takeTurn(s: Scenario, side: FightSide, level: BotLevel, seed = 'turn') {
    const rand = seedRandom(seed);
    for (let i = 0; i < 30 && sideOf(s.host) === side && s.fight.players[side === 'player' ? 'opposing' : 'player'].deaths < 1; i++) {
        const move = await bot(level)(getSeatView(s.host, side), rand);
        if (move.type === 'action') await s.act(side, move.action);
        else await s.respond(side, move.res);
    }
}

/** How many of `games` the first bot wins, with both on the same deck and swapping seats. */
async function countWins(a: Player, b: Player, games: number) {
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const seed = `match-${i >> 1}`;
        const rand = seedRandom(seed);
        const deck = randomDeck('imfComp', [pickOne(DECK_THEMES, rand)], rand);
        const seat = i % 2 ? 'opposing' : 'player';
        const { winner } = await playMatch({ player: deck, opposing: deck }, seat === 'player' ? { player: a, opposing: b } : { player: b, opposing: a }, seed);
        if (winner === seat) wins++;
    }
    return wins;
}

describe('createPlanner', () => {
    it('beats the easy bot', async () => {
        // It remembers its plan, so every game needs a new one
        let wins = 0;
        for (let i = 0; i < 60; i++) {
            const seed = `planner-${i >> 1}`;
            const deck = randomDeck('imfComp', [pickOne(DECK_THEMES, seedRandom(seed))], seedRandom(seed));
            const planner = createPlanner({ depth: 6, width: 2 });
            const seat = i % 2 ? 'opposing' : 'player';
            const players = seat === 'player' ? { player: planner, opposing: bot('easy') } : { player: bot('easy'), opposing: planner };
            const { winner } = await playMatch({ player: deck, opposing: deck }, players, seed);
            if (winner === seat) wins++;
        }
        expect(wins).toBeGreaterThan(30);
    }, 30_000);
});

describe('guessHost', () => {
    it('makes up a game that looks the same from the bot\'s seat', async () => {
        const hosts: FightHost[] = [];
        for (let i = 0; i < 15; i++) await playRandomGame(`guess-${i}`, { onMove: before => void hosts.push(before) });
        const rand = seedRandom('guess');
        for (const host of hosts) {
            const side = sideOf(host);
            const view = getSeatView(host, side);
            const guess = guessHost(view, rand);
            expect(getSeatView(guess, side)).toEqual(view);
            expect(checkInvariants(guess)).toEqual([]);
            expect(guess.seed).not.toBe(host.seed);
        }
    });

    it('knows the opponent has no cards left once it was dealt a Starvation', () => {
        const s = scenario();
        s.fight.players.player.starvations = 1;
        expect(guessHost(getSeatView(s.host, 'player'), seedRandom('x')).decks.opposing).toEqual({ main: [], side: [] });
    });

    it('guesses a side deck with every gem the opponent\'s board shows or needs', () => {
        const rand = seedRandom('gems');
        const guessSide = (opposing: string[]) => {
            const { host } = scenario({ field: { opposing } });
            const sides = Array.from({ length: 200 }, () => new Set(guessHost(getSeatView(host, 'player'), rand).fight.decks.opposing.side));
            return (id: string) => sides.filter(side => side.has(id)).length / sides.length;
        };
        const mixed = guessSide(['moxG', 'mageKnight']);
        expect(mixed('moxG')).toBeGreaterThan(0.8);
        expect(mixed('moxO')).toBeGreaterThan(0.8);
        expect(mixed('moxB')).toBeLessThan(0.5);
        expect(guessSide(['squirrel'])('squirrel')).toBe(1);
        expect(guessSide(['squirrel'])('moxG')).toBe(0);
    });
});

describe('scoreFight', () => {
    it('is the same size for both sides, and highest for a win', () => {
        const s = scenario({ field: { player: ['grizzly', null, 'moxG'], opposing: [null, 'stoat'] }, bones: { player: 2 } });
        const score = scoreFight(s.fight, 'player');
        expect(score).toBeGreaterThan(0);
        expect(scoreFight(s.fight, 'opposing')).toBeCloseTo(-score);
        s.fight.players.opposing.deaths = s.fight.opts.lives;
        expect(scoreFight(s.fight, 'player')).toBe(WIN_SCORE);
        expect(scoreFight(s.fight, 'opposing')).toBe(-WIN_SCORE);
    });
});

describe('scoreTurnEnd', () => {
    it('sees a lethal attack coming, and that a blocker stops it', () => {
        const start = (player: string[]) => {
            const s = scenario({ turn: 'opposing', phase: 'draw', field: { player, opposing: ['urayuli'] } });
            s.fight.players.player.deaths = s.fight.opts.lives - 1;
            return s.fight;
        };
        expect(scoreTurnEnd(start(['squirrel']), 'player')).toBeGreaterThan(scoreTurnEnd(start([]), 'player') + 50);
    });
});

describe('getDirectDamage', () => {
    const damage = (opposing: (string | null)[], player: (string | null)[]) => getDirectDamage(scenario({ field: { player, opposing } }).fight, 'opposing');

    it('counts power that nothing blocks', () => {
        expect(damage(['grizzly', 'wolf'], ['squirrel'])).toBe(3);
    });

    it('lets flyers past everything but Mighty Leap', () => {
        expect(damage(['hawk'], ['stoat'])).toBe(3);
        expect(damage(['hawk'], ['bullfrog'])).toBe(0);
    });

    it('treats a submerged card as an empty space', () => {
        const { fight } = scenario({ field: { player: ['greatWhite'], opposing: ['wolf'] } });
        expect(getDirectDamage(fight, 'opposing')).toBe(0);
        fight.field.player[0]!.state.flipped = true;
        expect(getDirectDamage(fight, 'opposing')).toBe(3);
    });

    it('sends a Burrower to block', () => {
        expect(damage(['wolf'], [null, 'mole'])).toBe(0);
    });

    it('counts the second strike of a card whose first one kills the blocker', () => {
        expect(damage(['direWolf'], ['squirrel'])).toBe(2);
        expect(damage([null, 'mantisGod'], ['squirrel'])).toBe(2);
    });
});

describe('chooseMove', () => {
    // Mistakes from games played by hand against the bots
    describe.each(['normal', 'hard', 'master'] as const)('%s', level => {
        const opposing = { main: ['stoat', 'wolf', 'grizzly', 'stoat'], side: Array(8).fill('squirrel') };
        const printsOf = (s: Scenario) => s.fight.field.player.map(card => card?.print ?? null);

        it('blocks an attack that would lose it the game', async () => {
            const s = scenario({ field: { opposing: ['urayuli'] }, hands: { player: ['squirrel', 'mummy'] }, decks: { player: { main: ['bat'] }, opposing } });
            s.fight.players.player.deaths = s.fight.opts.lives - 1;
            await takeTurn(s, 'player', level);
            expect(s.fight.field.player[0]?.print).toBe('squirrel');
        });

        it('keeps a card that is about to evolve', async () => {
            const s = scenario({
                field: { player: ['strangePupa', 'stoat'], opposing: [null, 'stoat', 'wolf'] },
                hands: { player: ['bloodhound', 'squirrel'] },
                decks: { player: { main: ['wolf'] }, opposing },
            });
            await takeTurn(s, 'player', level);
            expect(printsOf(s)).toContain('strangePupa');
        });

        it('makes room for a strong card by hammering a wall', async () => {
            const s = scenario({
                field: { player: ['strangeLarva', 'emptyVessel', 'emptyVessel', 'automaton'], opposing: ['stoat'] },
                hands: { player: ['steambot'] },
                energy: { player: 6 },
                decks: { player: { main: ['steambot'] }, opposing },
            });
            await takeTurn(s, 'player', level);
            expect(printsOf(s).sort()).toEqual(['automaton', 'emptyVessel', 'steambot', 'strangeLarva']);
        });
    });

    it.each(['hard', 'master'] as const)('%s draws what its hand is missing', async level => {
        const opposing = { main: ['stoat', 'wolf', 'grizzly', 'stoat'], side: Array(8).fill('squirrel') };
        const draw = async (s: Scenario) => bot(level)(getSeatView(s.host, 'player'), seedRandom('draw'));
        const noFodder = scenario({
            phase: 'draw',
            hands: { player: ['wolf', 'grizzly', 'adder'] },
            decks: { player: { main: ['wolf', 'stoat', 'grizzly', 'adder', 'raven'], side: Array(8).fill('squirrel') }, opposing },
        });
        expect(await draw(noFodder)).toMatchObject({ action: { type: 'draw', deck: 'side' } });

        const enoughGems = scenario({
            phase: 'draw',
            field: { player: ['moxO', 'moxO'] },
            decks: { player: { main: ['mageKnight', 'mageKnight', 'rubyGolem', 'mageKnight', 'orangeMage'], side: Array(8).fill('moxO') }, opposing },
        });
        expect(await draw(enoughGems)).toMatchObject({ action: { type: 'draw', deck: 'main' } });
    });

    it.each(LEVELS)('%s takes a win that is on the board', async level => {
        for (const side of ['player', 'opposing'] as const) {
            for (const seed of ['a', 'b', 'c', 'd']) {
                const s = scenario({ turn: side, field: { [side]: ['grizzly', 'grizzly'] }, hands: { [side]: ['squirrel'] } });
                const them = side === 'player' ? 'opposing' : 'player';
                s.fight.players[them].deaths = s.fight.opts.lives - 1;
                const rand = seedRandom(seed);
                for (let i = 0; i < 10 && s.fight.players[them].deaths < s.fight.opts.lives; i++) {
                    const move = await bot(level)(getSeatView(s.host, side), rand);
                    expect(sideOf(s.host)).toBe(side);
                    if (move.type === 'action') await s.act(side, move.action);
                }
                expect(s.fight.players[them].deaths).toBe(s.fight.opts.lives);
            }
        }
    });

    it('sacrifices for a better card and then plays it', async () => {
        const s = scenario({ hands: { player: ['squirrel', 'stoat'] }, decks: { opposing: { side: ['squirrel'] } } });
        await takeTurn(s, 'player', 'hard');
        expect(s.fight.field.player.map(card => card?.print)).toContain('stoat');
        expect(s.fight.turn.side).toBe('opposing');
    });

    it('answers a Sniper in the middle of an attack', async () => {
        const s = scenario({ field: { player: ['stoat'], opposing: ['stoat', 'stoat', 'stoat', null] }, decks: { opposing: { side: ['squirrel'] } } });
        s.addSigils('player', 0, 'sniper');
        await s.act('player', { type: 'bellRing' });
        expect(await bot('master')(getSeatView(s.host, 'player'), seedRandom('x'))).toEqual({ type: 'response', res: { type: 'pick', idx: 3 } });
    });

    it('easy makes room when its board is full of walls', async () => {
        const s = scenario({
            field: { player: ['emptyVessel', 'emptyVessel', 'emptyVessel', 'emptyVessel'], opposing: ['stoat'] },
            hands: { player: ['bolthound'] },
            energy: { player: 6 },
            decks: { player: { main: ['steambot'] }, opposing: { main: ['stoat', 'wolf', 'stoat'], side: ['squirrel'] } },
        });
        await takeTurn(s, 'player', 'easy');
        expect(s.fight.field.player.map(card => card?.print)).toContain('bolthound');
    });

    it('never passes or hammers its own cards by mistake', async () => {
        const s = scenario({ field: { player: ['grizzly'] }, hands: { player: ['automaton', 'automaton'] }, energy: { player: 6 } });
        const view = getSeatView(s.host, 'player');
        for (let i = 0; i < 40; i++) {
            const move = await bot('easy')(view, seedRandom(`odd-${i}`));
            expect(move).toMatchObject({ action: { type: 'play' } });
        }
    });

    it('leaves the view it was given alone', async () => {
        const s = scenario({ hands: { player: ['squirrel', 'stoat', 'squirrel'] }, decks: { player: { main: ['stoat'] } } });
        const view = getSeatView(s.host, 'player');
        const before = clone(view);
        await bot('master')(view, seedRandom('x'));
        expect(view).toEqual(before);
    });

    it('refuses to move for the other player', async () => {
        const s = scenario({ turn: 'opposing' });
        await expect(bot('easy')(getSeatView(s.host, 'player'), Math.random)).rejects.toThrow();
    });
});

describe('bot matches', () => {
    it('play out the same way for the same seed', async () => {
        const rand = seedRandom('deck');
        const deck = randomDeck('imfComp', ['blood'], rand);
        const play = () => playMatch({ player: deck, opposing: deck }, { player: bot('normal'), opposing: bot('easy') }, 'same');
        const first = await play();
        expect(first.winner).not.toBeNull();
        expect(await play()).toEqual(first);
    }, 30_000);

    // Seeded, so these always give the same result until the engine, cards or bots change
    it('easy beats random moves', async () => {
        expect(await countWins(bot('easy'), randomPlayer, 20)).toBeGreaterThanOrEqual(16);
    }, 30_000);

    it('hard beats easy', async () => {
        expect(await countWins(bot('hard'), bot('easy'), 16)).toBeGreaterThanOrEqual(11);
    }, 60_000);
});

describe('BOT_LEVELS', () => {
    it('all fit the limits for bot settings', () => {
        for (const level of LEVELS) expect(zBotSettings.parse(BOT_LEVELS[level])).toEqual(BOT_LEVELS[level]);
    });

    it('are named and ranked by their settings', () => {
        expect(LEVELS.map(level => getLevelName({ ...BOT_LEVELS[level] }))).toEqual(['Easy', 'Normal', 'Hard', 'Master']);
        expect(LEVELS.map(level => getLevelRank(BOT_LEVELS[level]))).toEqual([0, 1, 2, 3]);
        const custom = { ...BOT_LEVELS.easy, temperature: 3 };
        expect(getLevelName(custom)).toBe('Custom');
        expect(getLevelRank(custom)).toBe(Infinity);
    });
});

describe('bot decks', () => {
    it('starts bots off with a legal deck', () => {
        expect(getDeckProblems('imfComp', STARTER_DECK)).toEqual([]);
    });

    it('only makes legal random decks', () => {
        const rand = seedRandom('decks');
        for (const theme of DECK_THEMES)
            for (let i = 0; i < 50; i++) expect(getDeckProblems('imfComp', randomDeck('imfComp', [theme], rand))).toEqual([]);
    });

    it('only drafts legal decks, whatever the noise', () => {
        const rand = seedRandom('drafts');
        for (const theme of DECK_THEMES)
            for (const noise of [0, 0.05, 1])
                for (let i = 0; i < 20; i++) expect(getDeckProblems('imfComp', draftDeck('imfComp', [theme], noise, rand))).toEqual([]);
    });

    it('mixes themes, with a fair share of each and the side deck it can\'t do without', () => {
        const { prints } = rulesets.imfComp;
        const countCost = (main: string[], type: string) => main.filter(id => prints[id].cost?.type === type).length;
        const rand = seedRandom('mixed');
        for (let i = 0; i < 20; i++) {
            const drafted = draftDeck('imfComp', ['blood', 'bone'], 0.03, rand);
            expect(drafted.side[0]).toBe('squirrel');
            for (const type of ['blood', 'bone']) expect(countCost(drafted.main, type)).toBeGreaterThanOrEqual(4);

            const all = draftDeck('imfComp', DECK_THEMES, 0.03, rand);
            expect(THEME_SIDE_MIXES.mox.map(getMixKey)).toContain(getMixKey(all.side));
            for (const deck of [drafted, all, randomDeck('imfComp', DECK_THEMES, rand)]) expect(getDeckProblems('imfComp', deck)).toEqual([]);
        }
    });

    it('drafts the same deck without noise, and different ones with it', () => {
        const rand = seedRandom('drafts');
        const draft = (noise: number) => draftDeck('imfComp', ['bone'], noise, rand);
        expect(draft(0)).toEqual(draft(0));
        expect(draft(0.1)).not.toEqual(draft(0.1));
    });

    // Fails when cards were added or removed since: run pnpm bots:train
    it('has a rating for every card it can draft', () => {
        for (const ruleset of RULESET_IDS) {
            const ratings = (cardRatings as CardRatings)[ruleset];
            if (!ratings) continue;
            for (const theme of DECK_THEMES)
                for (const mix of getSideMixes(ruleset, theme))
                    expect(Object.keys(ratings[getMixKey(mix)] ?? {}).sort(), `${ruleset} ${getMixKey(mix)}`).toEqual(getThemePool(ruleset, theme, mix).sort());
        }
    });

    it('leaves out cards that need another kind of deck', () => {
        for (const [theme, side] of [['bone', 'skeleton'], ['energy', 'emptyVessel']] as const) {
            const pool = getThemePool('imfComp', theme, [side]);
            for (const id of ['magePupil', 'moxBG', 'gemModule', 'squirrel', 'rabbit']) expect(pool).not.toContain(id);
        }
        expect(getThemePool('imfComp', 'blood', ['squirrel'])).toContain('rabbit');
        expect(getThemePool('imfComp', 'energy', ['emptyVessel'])).not.toContain('boneHeap');
    });

    it('only puts cards in a mox deck that its own gems help pay for', () => {
        const pool = getThemePool('imfComp', 'mox', ['moxO']);
        expect(pool).toEqual(expect.arrayContaining(['mageKnight', 'magePupil', 'moxBG', 'gemModule']));
        for (const id of ['hoverMage', 'masterBG', 'masterGO', 'stoat', 'steambot', 'squirrel']) expect(pool).not.toContain(id);

        const mixed = getThemePool('imfComp', 'mox', ['moxG', 'moxO']);
        expect(mixed).toEqual(expect.arrayContaining(['mageKnight', 'greenMage']));
        for (const id of ['hoverMage', 'masterBG', 'masterOB']) expect(mixed).not.toContain(id);
    });

    it('gives a mixed mox deck at least 2 of each gem, and more of those its cards need', () => {
        const { prints } = rulesets.imfComp;
        const rand = seedRandom('gems');
        const gems = [['moxG', MoxType.Green], ['moxO', MoxType.Orange], ['moxB', MoxType.Blue]] as const;
        let mixes = 0;
        for (let i = 0; i < 100; i++) {
            const { main, side } = randomDeck('imfComp', ['mox'], rand);
            const used = gems.filter(([id]) => side.includes(id)).map(([id, gem]) => ({
                copies: side.filter(card => card === id).length,
                needed: main.filter(card => { const { cost } = prints[card]; return cost?.type === 'mox' && cost.needs & gem; }).length,
            }));
            if (used.length === 1) continue;
            mixes++;
            for (const a of used) {
                expect(a.copies).toBeGreaterThanOrEqual(2);
                for (const b of used) if (a.needed > b.needed) expect(a.copies).toBeGreaterThanOrEqual(b.copies);
            }
        }
        expect(mixes).toBeGreaterThan(20);
    });
});
