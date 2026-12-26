import { waitUntil } from '@vercel/functions';

import { prisma } from '@/server/db';
import { redis } from '@/server/kv';
import { getDiscordImage } from '@/server/auth/provider';
import { DiscordProfile } from '@/server/auth/types';

// How long a looked-up avatar is trusted before asking Discord again
const FRESH_TTL = 60 * 60 * 1000;
// After a failed lookup, wait this long before trying again
const RETRY_TTL = 5 * 60 * 1000;
// How long an avatar past its fresh time can still be shown while a new one is looked up
const STALE_TTL = 24 * 60 * 60 * 1000;

const avatarKey = (userId: string) => `user:${userId}:avatar`;
// Exists while the avatar doesn't need a lookup
const freshKey = (userId: string) => `user:${userId}:avatar:fresh`;

async function cacheAvatar(userId: string, image: string, freshFor: number) {
    await Promise.all([
        redis.set(avatarKey(userId), image, { PX: freshFor + STALE_TTL }),
        redis.set(freshKey(userId), '1', { PX: freshFor }),
    ]);
}

export async function forgetAvatar(userId: string) {
    await Promise.all([redis.del(avatarKey(userId)), redis.del(freshKey(userId))]);
}

// Save an avatar we just learned, such as at sign-in
export async function saveAvatar(userId: string, image: string) {
    await prisma.user.update({ where: { id: userId }, data: { image } });
    await cacheAvatar(userId, image, FRESH_TTL);
}

async function fetchDiscordUser(discordId: string) {
    const token = process.env.DISCORD_CLIENT_TOKEN;
    if (!token) return null;

    try {
        const response = await fetch(`https://discord.com/api/v10/users/${discordId}`, {
            headers: { Authorization: `Bot ${token}` },
        });
        if (!response.ok) {
            console.error(`Discord user lookup failed: ${response.status}`);
            return null;
        }
        return await response.json() as Pick<DiscordProfile, 'id' | 'avatar' | 'discriminator'>;
    } catch (error) {
        console.error('Discord user lookup failed:', error);
        return null;
    }
}

// Ask Discord for the user's avatar and save it
async function refreshAvatar(userId: string) {
    const user = await prisma.user.findFirst({
        where: { id: userId },
        select: { image: true, connections: { where: { provider: 'discord' }, select: { connectionId: true } } },
    });
    if (!user) return null;

    const discordId = user.connections[0]?.connectionId;
    const discordUser = discordId ? await fetchDiscordUser(discordId) : null;
    if (!discordUser) {
        // Fall back to what we have, and try Discord again soon
        await cacheAvatar(userId, user.image, RETRY_TTL);
        return user.image;
    }

    const image = getDiscordImage(discordUser);
    if (image !== user.image) await prisma.user.update({ where: { id: userId }, data: { image } });
    await cacheAvatar(userId, image, FRESH_TTL);
    return image;
}

// The user's avatar URL. A stale one is returned right away and refreshed in the background.
export async function getAvatar(userId: string) {
    const cached = await redis.get(avatarKey(userId));
    if (!cached) return refreshAvatar(userId);

    // Only the first request to find it stale starts a lookup
    const claimed = await redis.set(freshKey(userId), '1', { PX: RETRY_TTL, NX: true });
    if (claimed) {
        waitUntil(refreshAvatar(userId).catch(error => console.error('Avatar refresh failed:', error)));
    }
    return cached;
}
