import { isAdmin, protectedProcedure, publicProcedure, router } from '@/server/trpc';
import { prisma } from '../db';
import { TRPCError } from '@trpc/server';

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
    isAdmin: protectedProcedure
        .query(({ ctx }) => isAdmin(ctx.session.user.id)),
});
