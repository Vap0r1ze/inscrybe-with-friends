import { TRPCError, initTRPC } from '@trpc/server';
import { CreateNextContextOptions } from '@trpc/server/adapters/next';
import { prisma } from '../db';
import { auth } from '../auth';
import { logger } from '../logger';

type Session = {
    user: {
        name: string;
        image: string;
        id: string;
    };
    expires: string;
};
export const createContext = async (opts: CreateNextContextOptions) => {
    const session = await auth(opts.req, opts.res) as Session | null;

    return {
        session,
    };
};

export type Context = Awaited<ReturnType<typeof createContext>>;
const t = initTRPC.context<Context>().create({
    errorFormatter({ shape }) {
        return shape;
    },
});

const isAuthed = t.middleware(({ next, ctx, path }) => {
    if (!ctx.session?.user.id) {
        throw new TRPCError({
            code: 'UNAUTHORIZED',
        });
    }
    console.log('[trpc] %s', path);
    return next({
        ctx: {
            session: ctx.session,
        },
    });
});

/** Requests that take longer than this get logged. */
const SLOW_MS = 1000;

const logSlow = t.middleware(async ({ next, ctx, path }) => {
    const start = performance.now();
    const result = await next();
    const ms = Math.round(performance.now() - start);
    if (ms > SLOW_MS) {
        logger.event('request.slow', `${path} took ${ms} ms`, { endpoint: path, ms, userId: ctx.session?.user.id });
        logger.flush();
    }
    return result;
});

export const router = t.router;
export const middleware = t.middleware;
export const publicProcedure = t.procedure.use(logSlow);
export const protectedProcedure = publicProcedure.use(isAuthed);

/** Set on `User.permissions`, one bit each. */
export const PERMISSIONS = { admin: 1 << 0 } as const;

export async function isAdmin(userId: string) {
    const user = await prisma.user.findFirst({ where: { id: userId }, select: { permissions: true } });
    return !!user && !!(user.permissions & PERMISSIONS.admin);
}

export const adminProcedure = protectedProcedure.use(async ({ next, ctx }) => {
    if (!await isAdmin(ctx.session.user.id))
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Only admins can do this' });
    return next();
});
