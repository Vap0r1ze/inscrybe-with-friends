import randGen from 'seed-random';
import { describe, expect, it } from 'vitest';
import { DECK_THEMES, STARTER_DECK, THEME_SIDE_CARDS, draftDeck, getThemePool, randomDeck } from '@/lib/bot/decks';
import cardRatings from '@/lib/bot/card-ratings.json';
import { guessHost, pickOne } from '@/lib/bot/guess';
import { BOT_LEVELS, BotLevel, getLevelName, getLevelRank } from '@/lib/bot/levels';
import { Player, playMatch } from '@/lib/bot/match';
import { WIN_SCORE, scoreFight } from '@/lib/bot/score';
import { chooseMove } from '@/lib/bot/search';
import { zBotSettings } from '@/lib/bot/settings';
import { getSeatView } from '@/lib/bot/view';
import { rulesets } from '@/lib/defs/prints';
import { getDeckProblems } from '@/lib/defs/deckRules';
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
    const rand = randGen(seed);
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
        const rand = randGen(seed);
        const deck = randomDeck('imfComp', [pickOne(DECK_THEMES, rand)], rand);
        const seat = i % 2 ? 'opposing' : 'player';
        const { winner } = await playMatch({ player: deck, opposing: deck }, seat === 'player' ? { player: a, opposing: b } : { player: b, opposing: a }, seed);
        if (winner === seat) wins++;
    }
    return wins;
}

describe('guessHost', () => {
    it('makes up a game that looks the same from the bot\'s seat', async () => {
        const hosts: FightHost[] = [];
        for (let i = 0; i < 15; i++) await playRandomGame(`guess-${i}`, { onMove: before => void hosts.push(before) });
        const rand = randGen('guess');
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
        expect(guessHost(getSeatView(s.host, 'player'), randGen('x')).decks.opposing).toEqual({ main: [], side: [] });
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

describe('chooseMove', () => {
    it.each(LEVELS)('%s takes a win that is on the board', async level => {
        for (const side of ['player', 'opposing'] as const) {
            for (const seed of ['a', 'b', 'c', 'd']) {
                const s = scenario({ turn: side, field: { [side]: ['grizzly', 'grizzly'] }, hands: { [side]: ['squirrel'] } });
                const them = side === 'player' ? 'opposing' : 'player';
                s.fight.players[them].deaths = s.fight.opts.lives - 1;
                const rand = randGen(seed);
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
        const s = scenario({ field: { player: ['stoat'], opposing: ['grizzly', 'grizzly', 'grizzly', null] }, decks: { opposing: { side: ['squirrel'] } } });
        s.addSigils('player', 0, 'sniper');
        await s.act('player', { type: 'bellRing' });
        expect(await bot('hard')(getSeatView(s.host, 'player'), randGen('x'))).toEqual({ type: 'response', res: { type: 'snipe', lane: 3 } });
    });

    it('never passes or hammers its own cards by mistake', async () => {
        const s = scenario({ field: { player: ['grizzly'] }, hands: { player: ['automaton', 'automaton'] }, energy: { player: 6 } });
        const view = getSeatView(s.host, 'player');
        for (let i = 0; i < 40; i++) {
            const move = await bot('easy')(view, randGen(`odd-${i}`));
            expect(move).toMatchObject({ action: { type: 'play' } });
        }
    });

    it('leaves the view it was given alone', async () => {
        const s = scenario({ hands: { player: ['squirrel', 'stoat', 'squirrel'] }, decks: { player: { main: ['stoat'] } } });
        const view = getSeatView(s.host, 'player');
        const before = clone(view);
        await bot('master')(view, randGen('x'));
        expect(view).toEqual(before);
    });

    it('refuses to move for the other player', async () => {
        const s = scenario({ turn: 'opposing' });
        await expect(bot('easy')(getSeatView(s.host, 'player'), Math.random)).rejects.toThrow();
    });
});

describe('bot matches', () => {
    it('play out the same way for the same seed', async () => {
        const rand = randGen('deck');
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
        const rand = randGen('decks');
        for (const theme of DECK_THEMES)
            for (let i = 0; i < 50; i++) expect(getDeckProblems('imfComp', randomDeck('imfComp', [theme], rand))).toEqual([]);
    });

    it('only drafts legal decks, whatever the noise', () => {
        const rand = randGen('drafts');
        for (const theme of DECK_THEMES)
            for (const noise of [0, 0.05, 1])
                for (let i = 0; i < 20; i++) expect(getDeckProblems('imfComp', draftDeck('imfComp', [theme], noise, rand))).toEqual([]);
    });

    it('mixes themes, with a fair share of each and the side deck it can\'t do without', () => {
        const { prints } = rulesets.imfComp;
        const countCost = (main: string[], type: string) => main.filter(id => prints[id].cost?.type === type).length;
        const rand = randGen('mixed');
        for (let i = 0; i < 20; i++) {
            const drafted = draftDeck('imfComp', ['blood', 'bone'], 0.03, rand);
            expect(drafted.side[0]).toBe('squirrel');
            for (const type of ['blood', 'bone']) expect(countCost(drafted.main, type)).toBeGreaterThanOrEqual(4);

            const all = draftDeck('imfComp', DECK_THEMES, 0.03, rand);
            expect(THEME_SIDE_CARDS.mox).toContain(all.side[0]);
            for (const deck of [drafted, all, randomDeck('imfComp', DECK_THEMES, rand)]) expect(getDeckProblems('imfComp', deck)).toEqual([]);
        }
    });

    it('drafts the same deck without noise, and different ones with it', () => {
        const rand = randGen('drafts');
        const draft = (noise: number) => draftDeck('imfComp', ['bone'], noise, rand);
        expect(draft(0)).toEqual(draft(0));
        expect(draft(0.1)).not.toEqual(draft(0.1));
    });

    // Fails when cards were added or removed since: run pnpm bots:train
    it('has a rating for every card it can draft', () => {
        const ratings: Record<string, object> = cardRatings.imfComp;
        for (const theme of DECK_THEMES)
            for (const side of THEME_SIDE_CARDS[theme])
                expect(Object.keys(ratings[side]).sort()).toEqual(getThemePool('imfComp', theme, side).sort());
    });

    it('only puts cards in a mox deck that its own gems help pay for', () => {
        const pool = getThemePool('imfComp', 'mox', 'moxO');
        expect(pool).toEqual(expect.arrayContaining(['mageKnight', 'masterGO', 'moxBG', 'gemModule']));
        for (const id of ['hoverMage', 'masterBG', 'stoat', 'steambot']) expect(pool).not.toContain(id);
    });
});
