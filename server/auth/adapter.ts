import { Adapter, AdapterUser } from 'next-auth/adapters';
import { redis } from '@/server/kv';
import { isUniqueError, prisma } from '@/server/db';
import { logger } from '@/server/logger';
import { User } from '@prisma/client';

const toAdapterUser = (user: Pick<User, 'id' | 'name' | 'image'>): AdapterUser => ({
    id: user.id,
    name: user.name,
    image: user.image,
    email: '',
    emailVerified: null,
});
export const adapter: Adapter = {
    async createUser(userInfo) {
        const user = { name: userInfo.name!, image: userInfo.image! };
        const { id } = await prisma.user.create({ data: user });
        logger.event('user.created', 'New player', { userId: id });
        logger.flush();

        return toAdapterUser({ id, ...user });
    },
    async getUser(id) {
        const user = await prisma.user.findFirst({ where: { id } });

        return user ? toAdapterUser(user) : null;
    },
    async getUserByEmail(email) {
        return null;
    },
    async getUserByAccount({ providerAccountId, provider }) {
        const connection = await prisma.connection.findUnique({
            where: { provider_connectionId: { provider, connectionId: providerAccountId } },
            include: { user: true },
        });
        return connection && toAdapterUser(connection.user);
    },
    async updateUser({ id, ...user }) {
        if (id == null) throw new Error('Missing user ID');

        const newUser = await prisma.user.update({ where: { id }, data: {
            name: user.name ?? undefined,
            image: user.image ?? undefined,
        } });

        return toAdapterUser(newUser);
    },
    async deleteUser(userId) {
        // TODO
        return;
    },
    async linkAccount(account) {
        // Auth.js also calls this when someone who is signed in signs in with another account. One player has one account for now
        if (await prisma.connection.count({ where: { userId: account.userId } }))
            throw new Error('This player already signs in with another account');

        await prisma.connection.create({
            data: {
                userId: account.userId,
                provider: account.provider,
                connectionId: account.providerAccountId,
                // Only Discord's are of use to us
                token: account.provider === 'discord' ? {
                    refresh_token: account.refresh_token!,
                    access_token: account.access_token!,
                    expires_at: account.expires_at!,
                    scope: account.scope!,
                } : undefined,
            },
        }).catch(async error => {
            // Another first sign-in with the same account finished just before this one. Auth.js already made a player for
            // this one too, which nobody could ever sign in to. The next try signs in to the other
            if (isUniqueError(error)) await prisma.user.deleteMany({ where: { id: account.userId, connections: { none: {} } } });
            throw error;
        });
    },
    async unlinkAccount({ providerAccountId, provider }) {
        // TODO
        return;
    },
    async createSession({ sessionToken, userId, expires }) {
        await redis.set(`session:${sessionToken}`, userId, { PXAT: expires.getTime() });
        return { sessionToken, userId, expires };
    },
    async getSessionAndUser(sessionToken) {
        const userId = await redis.get(`session:${sessionToken}`);
        if (!userId) return null;

        const expiresIn = await redis.pTTL(`session:${sessionToken}`);
        if (expiresIn === -2) return null;

        const session = { sessionToken, userId, expires: new Date(Date.now() + expiresIn) };

        const user = await prisma.user.findFirst({ where: { id: userId } });

        return user ? { session, user: toAdapterUser(user) } : null;
    },
    async updateSession({ sessionToken, ...session }) {
        const setOptions = session.expires ? { PXAT: session.expires.getTime() } : {};
        const oldId = await redis.get(`session:${sessionToken}`);

        if (!oldId && !session.userId) return;
        const userId = (session.userId ?? oldId) as string;

        await redis.set(`session:${sessionToken}`, userId, setOptions);

        let expiresIn = await redis.pTTL(`session:${sessionToken}`);
        return { sessionToken, userId, expires: new Date(Date.now() + expiresIn) };
    },
    async deleteSession(sessionToken) {
        await redis.del(`session:${sessionToken}`);
        return;
    },
};
