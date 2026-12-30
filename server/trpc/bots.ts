import { z } from 'zod';
import { sortBy } from 'lodash';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, router } from '.';
import { getBotDecks, startBotGame, startBotTurn } from '../bots';
import { prisma } from '../db';
import { assertPlayable, findDeck, getDeckSettings } from '../decks';
import { kv } from '../kv';
import { logger } from '../logger';
import { zGameSettings } from '@/lib/gameSettings';
import { getLevelName, getLevelRank } from '@/lib/bot/levels';
import { RULESET_IDS } from '@/lib/defs/prints';

export const botRouter = router({
    // Bots you can play against, easiest first
    list: protectedProcedure
        .query(async () => {
            const bots = await prisma.bot.findMany({
                where: { enabled: true },
                select: { settings: true, user: { select: { id: true, name: true, decks: { select: { ruleset: true, cards: true } } } } },
                orderBy: { user: { name: 'asc' } },
            });
            return sortBy(bots, ({ settings }) => getLevelRank(settings))
                .map(({ settings, user: { id, name, decks } }) => ({
                    id,
                    name,
                    level: getLevelName(settings),
                    /** The ones it has a deck for. */
                    rulesets: RULESET_IDS.filter(ruleset => getBotDecks(decks, ruleset).length),
                }));
        }),
    play: protectedProcedure
        .input(z.object({
            botId: z.string(),
            deckId: z.string(),
            settings: zGameSettings.optional(),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const deck = await findDeck(userId, input.deckId);
            if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pick one of your saved decks' });
            const settings = input.settings ?? getDeckSettings(deck);
            assertPlayable(deck, 'Your', settings);
            try {
                const gameId = await startBotGame(input.botId, userId, deck, settings);
                await kv.setLastDeck(userId, deck.id);
                return { gameId };
            } finally {
                logger.flush();
            }
        }),
    // The game page asks for this once it can receive moves, so it shows the opening before a bot that goes first.
    // It also picks a turn back up if the run that was playing it died
    takeTurn: protectedProcedure
        .input(z.object({ gameId: z.string() }))
        .mutation(async ({ ctx, input }) => {
            const sides = await kv.getGameSides(input.gameId);
            if (!sides || !Object.values(sides).includes(ctx.session.user.id))
                throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });
            startBotTurn(input.gameId);
        }),
});
