import { TRPCError, initTRPC } from '@trpc/server';
import { CreateNextContextOptions } from '@trpc/server/adapters/next';
import { prisma } from '../db';
import { auth } from '../auth';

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

export const router = t.router;
export const middleware = t.middleware;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(isAuthed);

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
