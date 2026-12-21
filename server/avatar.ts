import { prisma } from '@/server/db';
import { redis } from '@/server/kv';
import { getDiscordImage } from '@/server/auth/provider';
import { DiscordProfile } from '@/server/auth/types';

// How long a looked-up avatar is trusted before asking Discord again
const FRESH_TTL = 60 * 60 * 1000;
// After a failed lookup, wait this long before trying again
const RETRY_TTL = 5 * 60 * 1000;

const avatarKey = (userId: string) => `user:${userId}:avatar`;

// Save an avatar we just learned, such as at sign-in
export async function saveAvatar(userId: string, image: string) {
    await prisma.user.update({ where: { id: userId }, data: { image } });
    await redis.set(avatarKey(userId), image, { PX: FRESH_TTL });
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

// The user's current avatar URL, asking Discord when the cached one is stale
export async function getAvatar(userId: string) {
    const cached = await redis.get(avatarKey(userId));
    if (cached) return cached;

    const user = await prisma.user.findFirst({
        where: { id: userId },
        select: { image: true, connections: { where: { provider: 'discord' }, select: { connectionId: true } } },
    });
    if (!user) return null;

    const discordId = user.connections[0]?.connectionId;
    const discordUser = discordId ? await fetchDiscordUser(discordId) : null;
    if (!discordUser) {
        // Fall back to what we have, and try Discord again soon
        await redis.set(avatarKey(userId), user.image, { PX: RETRY_TTL });
        return user.image;
    }

    const image = getDiscordImage(discordUser);
    if (image !== user.image) await prisma.user.update({ where: { id: userId }, data: { image } });
    await redis.set(avatarKey(userId), image, { PX: FRESH_TTL });
    return image;
}
