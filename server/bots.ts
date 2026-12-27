import { waitUntil } from '@vercel/functions';
import { TRPCError } from '@trpc/server';
import { randomUUID } from 'crypto';
import { seedRandom } from '@/lib/seedRandom';
import { prisma } from './db';
import { GameBot, kv } from './kv';
import { logger } from './logger';
import { GameDeck, createGame, gameSeed, playMove } from './games';
import { pickOne } from '@/lib/bot/guess';
import { getLevelName } from '@/lib/bot/levels';
import { zBotSettings } from '@/lib/bot/settings';
import { chooseMove } from '@/lib/bot/search';
import { getSeatView } from '@/lib/bot/view';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { FightSide, getMover } from '@/lib/engine/Fight';
import type { GameSettings } from '@/lib/gameSettings';
import { zDeckCards } from '@/lib/online/z';

/** The game as it is now, if the bot has a move to make in it. */
async function getBotMove(gameId: string, bot: GameBot) {
    const host = await kv.getHost(gameId);
    return host && getMover(host) === bot.side ? host : null;
}

/** Plays the bot's moves until it's the other player's turn or the game is over. */
async function runBotTurn(gameId: string) {
    const bot = await kv.getGameBot(gameId);
    const sides = await kv.getGameSides(gameId);
    if (!bot || !sides) return;

    // Checked again after letting go, in case the other player moved just before that and found this run still busy
    while (await getBotMove(gameId, bot) && await kv.claimBotTurn(gameId)) {
        let moves = 0;
        let thinkMs = 0;
        try {
            for (let host = await getBotMove(gameId, bot); host; host = await getBotMove(gameId, bot)) {
                // Its guesses use their own randomness, so it can't foresee the game's dice
                const start = performance.now();
                const move = await chooseMove(getSeatView(host, bot.side), bot.settings, Math.random);
                thinkMs += performance.now() - start;
                moves++;
                if (!await playMove(gameId, sides, bot.side, move)) return;
            }
        } finally {
            if (moves) logger.event('bot.turn', 'Bot turn', { gameId, botLevel: getLevelName(bot.settings), moves, thinkMs: Math.round(thinkMs) });
            await kv.releaseBotTurn(gameId);
        }
    }
}

/** Lets the bot take its turn after the response goes out. Does nothing in games without one, or if it isn't up. */
export function startBotTurn(gameId: string) {
    waitUntil(runBotTurn(gameId)
        .catch(async (err) => {
            const bot = await kv.getGameBot(gameId).catch(() => null);
            logger.event('bot.failed', `Bot turn failed: ${err instanceof Error ? err.stack : String(err)}`, {
                gameId,
                botLevel: bot ? getLevelName(bot.settings) : undefined,
                reason: err instanceof Error ? err.message : String(err),
            }, 'error');
        })
        .finally(() => logger.flush()));
}

/** The decks a bot can play in this ruleset. */
export function getBotDecks<D extends { ruleset: string, cards: unknown }>(decks: D[], ruleset: RulesetId) {
    return decks.filter(deck => {
        const cards = zDeckCards.safeParse(deck.cards);
        return deck.ruleset === ruleset && cards.success && !getDeckProblems(ruleset, cards.data).length;
    });
}

/**
 * Starts a game against a bot, with one of its decks for your deck's ruleset. The game's seed picks the deck and who goes first, except in
 * a rematch: that keeps the bot's deck, if it still has it, and passes the side it plays.
 * If the bot goes first, it waits for the player's page to ask for its turn.
 */
export async function startBotGame(
    botId: string,
    userId: string,
    deck: GameDeck & { ruleset: string },
    settings: GameSettings,
    rematch?: { side: FightSide, deckId: string | null },
) {
    const bot = await prisma.bot.findFirst({
        where: { userId: botId, enabled: true },
        include: { user: { include: { decks: { orderBy: { id: 'asc' } } } } },
    });
    if (!bot) throw new TRPCError({ code: 'NOT_FOUND', message: 'This bot isn\'t available' });
    const { ruleset } = deck;
    if (!isRulesetId(ruleset)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Your deck\'s ruleset doesn\'t exist' });

    const botDecks = getBotDecks(bot.user.decks, ruleset);
    if (!botDecks.length) throw new TRPCError({ code: 'BAD_REQUEST', message: `This bot has no ${rulesets[ruleset].name} deck to play` });

    const gameId = randomUUID();
    const rand = seedRandom(`${gameSeed(gameId)}:setup`);
    const botDeck = botDecks.find(({ id }) => id === rematch?.deckId) ?? pickOne(botDecks, rand);
    const side: FightSide = rematch?.side ?? (rand() < 0.5 ? 'player' : 'opposing');
    await createGame(
        side === 'player' ? { player: botId, opposing: userId } : { player: userId, opposing: botId },
        side === 'player' ? { player: botDeck, opposing: deck } : { player: deck, opposing: botDeck },
        ruleset,
        { userId },
        { gameId, settings, bot: { side, settings: zBotSettings.parse(bot.settings) } },
    );
    return gameId;
}
