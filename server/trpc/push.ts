import { z } from 'zod';
import { protectedProcedure, router } from '.';
import { prisma } from '../db';
import { getPushKey, isPushEndpoint, saveSubscription } from '../push';

const zEndpoint = z.string().max(2000).refine(isPushEndpoint, 'Unknown push service');

export const pushRouter = router({
    status: protectedProcedure
        .input(z.object({ endpoint: z.string().max(2000).nullable() }))
        .query(async ({ ctx, input }) => {
            const key = getPushKey();
            const devices = key ? await prisma.pushSubscription.findMany({
                where: { userId: ctx.session.user.id },
                select: { endpoint: true },
            }) : [];
            return {
                key,
                thisDevice: devices.some(({ endpoint }) => endpoint === input.endpoint),
                anyDevice: !!devices.length,
            };
        }),
    subscribe: protectedProcedure
        .input(z.object({
            endpoint: zEndpoint,
            p256dh: z.string().regex(/^[\w-]{87}=?$/),
            auth: z.string().regex(/^[\w-]{22}(==)?$/),
        }))
        .mutation(async ({ ctx, input }) => await saveSubscription(ctx.session.user.id, input)),
    unsubscribe: protectedProcedure
        .input(z.object({ endpoint: z.string().max(2000) }))
        .mutation(async ({ ctx, input }) => {
            await prisma.pushSubscription.deleteMany({ where: { endpoint: input.endpoint, userId: ctx.session.user.id } });
        }),
});
