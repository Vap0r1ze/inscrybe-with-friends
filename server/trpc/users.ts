import { isAdmin, protectedProcedure, publicProcedure, router } from '@/server/trpc';
import { deleteAccount } from '../account';
import { prisma } from '../db';
import { logger } from '../logger';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { MAX_NAME_LENGTH, cleanPlayerName } from '@/lib/playerNames';

export const userRouter = router({
    // Null when signed out
    getSession: publicProcedure
        .query(({ ctx }) => ctx.session?.user.id ? ctx.session : null),
    getUser: protectedProcedure
        .query(async ({ ctx }) => {
            const user = await prisma.user.findFirst({
                where: { id: ctx.session.user.id },
            });
            if (!user) throw new TRPCError({ code: 'UNAUTHORIZED' });
            return user;
        }),
    // What you sign in with. Null for local players
    getProvider: protectedProcedure
        .query(async ({ ctx }) => {
            const connection = await prisma.connection.findFirst({
                where: { userId: ctx.session.user.id },
                select: { provider: true },
            });
            return connection?.provider ?? null;
        }),
    rename: protectedProcedure
        .input(z.object({ name: z.string().max(200).transform(cleanPlayerName).pipe(z.string().min(1).max(MAX_NAME_LENGTH)) }))
        .mutation(async ({ ctx, input: { name } }) => {
            await prisma.user.update({ where: { id: ctx.session.user.id }, data: { name } });
        }),
    // Deletes your account for good
    delete: protectedProcedure
        .mutation(async ({ ctx }) => {
            const { id, name } = ctx.session.user;
            await deleteAccount({ id, name }).finally(() => logger.flush());
        }),
    isAdmin: protectedProcedure
        .query(({ ctx }) => isAdmin(ctx.session.user.id)),
});
