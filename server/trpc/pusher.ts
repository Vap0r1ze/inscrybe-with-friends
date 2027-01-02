import { protectedProcedure, publicProcedure, router } from '@/server/trpc';
import { z } from 'zod';
import { authenticateUser, authorizeChannel } from '../pusher';
import { entries } from '@/lib/utils';
import { TRPCError } from '@trpc/server';
import { prisma } from '../db';
import { logger } from '../logger';

const privateChannels = entries({
    game: 'game@{id}',
    viewing: 'viewing@{id}@{page}',
}).map(([name, pattern]) => ({
    name,
    pattern: new RegExp(`^private-${pattern
        .replace('{id}', '([a-z0-9-]+)')
        .replace('{page}', '[A-Za-z0-9-]+')}$`),
}));

export const pusherRouter = router({
    // Provide access to private channels
    authorize: publicProcedure
        .input(z.object({
            socketId: z.string(),
            channelName: z.string(),
        }))
        .query(async ({ ctx, input }) => {
            const channel = privateChannels.find(c => input.channelName.match(c.pattern));
            if (!channel) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Unkown private channel' });
            const match = input.channelName.match(channel.pattern)!;

            // Auth checks
            switch (channel.name) {
                // Anyone can watch a game, signed in or not
                case 'game': {
                    const [, gameId] = match;
                    const game = await prisma.game.findFirst({ where: { id: gameId } });
                    if (!game) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Game not found' });
                    // Only watchers' pages ask for this, once each time they connect
                    if (!game.endedAt) {
                        logger.event('game.watched', 'Watching game', { gameId, userId: ctx.session?.user.id });
                        logger.flush();
                    }
                    break;
                }
                case 'viewing':
                    if (match[1] !== ctx.session?.user.id) throw new TRPCError({ code: 'FORBIDDEN', message: 'This channel isn\'t yours' });
            }

            return authorizeChannel(input.socketId, input.channelName);
        }),

    // Get user data
    authenticate: protectedProcedure
        .input(z.object({
            socketId: z.string(),
        }))
        .query(async ({ ctx, input }) => {
            const authUser = authenticateUser(input.socketId, {
                id: ctx.session.user.id,
                name: ctx.session.user.name,
                image: ctx.session.user.image,
            });
            return authUser;
        }),
});
