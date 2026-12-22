import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { protectedProcedure, router } from '.';
import { startBotGame } from '../bots';
import { prisma } from '../db';
import { assertPlayable, findDeck } from '../decks';
import { kv } from '../kv';
import { logger } from '../logger';

export const botRouter = router({
    // Bots you can play against
    list: protectedProcedure
        .query(async () => {
            const bots = await prisma.bot.findMany({
                where: { enabled: true },
                select: { ruleset: true, user: { select: { id: true, name: true, image: true } } },
                orderBy: { user: { name: 'asc' } },
            });
            return bots.map(({ ruleset, user }) => ({ ...user, ruleset }));
        }),
    play: protectedProcedure
        .input(z.object({
            botId: z.string(),
            deckId: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const deck = await findDeck(userId, input.deckId);
            if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pick one of your saved decks' });
            assertPlayable(deck, 'Your');
            try {
                const gameId = await startBotGame(input.botId, userId, deck);
                await kv.setLastDeck(userId, deck.id);
                return { gameId };
            } finally {
                logger.flush();
            }
        }),
});
