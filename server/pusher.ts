import { isLocalDevelopment } from '@/lib/environment';
import { FightPacket } from '@/lib/engine/Tick';
import PusherServer from 'pusher';
import { publishLocalRealtime } from './local-realtime';
import { logger } from './logger';
import { TAB_CHANNEL_PREFIX } from '@/lib/realtimeChannels';

const pusherServer = isLocalDevelopment ? null : new PusherServer({
    appId: process.env.PUSHER_APP_ID,
    secret: process.env.PUSHER_SECRET,
    key: process.env.NEXT_PUBLIC_PUSHER_KEY,
    cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
    useTLS: true,
});

async function publishChannel(channel: string, event: string, data: unknown) {
    if (pusherServer) {
        await pusherServer.trigger(channel, event, data);
        logger.event('pusher.sent', 'Sent to watchers', { name: event });
        return;
    }
    publishLocalRealtime(`channel:${channel}`, event, data);
}

async function publishUser(userId: string, event: string, data: unknown) {
    if (pusherServer) {
        await pusherServer.sendToUser(userId, event, data);
        logger.event('pusher.sent', 'Sent to a player', { name: event, recipientId: userId });
        return;
    }
    publishLocalRealtime(`user:${userId}`, event, data);
}

export async function countConnections() {
    if (!pusherServer) return 0;
    const response = await pusherServer.get({ path: '/channels', params: { filter_by_prefix: TAB_CHANNEL_PREFIX } });
    const { channels } = await response.json() as { channels: Record<string, unknown> };
    return Object.keys(channels).length;
}

export function authorizeChannel(socketId: string, channelName: string) {
    return pusherServer?.authorizeChannel(socketId, channelName) ?? { auth: 'local' };
}

export function authenticateUser(socketId: string, user: { id: string; name: string; image: string }) {
    return pusherServer?.authenticateUser(socketId, user) ?? {
        auth: 'local',
        user_data: JSON.stringify(user),
    };
}

export const gameChannel = (gameId: string) => `private-game@${gameId}`;

export function triggerChallengeAccepted(toUser: string, code: string, gameId: string) {
    return publishUser(toUser, 'challenge-accepted', {
        code,
        gameId,
    } satisfies ChallengeAcceptedMessage);
}

// Players hear about rematches on their own channel, watchers on the game's
export function triggerRematch(toUsers: string[], message: RematchMessage) {
    return Promise.all([
        ...toUsers.map(userId => publishUser(userId, 'rematch', message)),
        publishChannel(gameChannel(message.gameId), 'rematch', message),
    ]);
}

export function triggerSpectatorPacket(gameId: string, n: number, packet: FightPacket) {
    return publishChannel(gameChannel(gameId), 'game-packet', {
        gameId,
        n,
        packet,
    } satisfies UserGamePacket);
}

export function triggerSpectatorGameEnd(gameId: string, message: string, forfeitedBy?: string) {
    return publishChannel(gameChannel(gameId), 'game-end', {
        gameId,
        message,
        forfeitedBy,
    } satisfies GameEndMessage);
}

export function triggerFightPacket(toUser: string, gameId: string, n: number, packet: FightPacket) {
    return publishUser(toUser, 'game-packet', {
        gameId,
        n,
        packet,
    } satisfies UserGamePacket);
}

export function triggerGameEnd(toUser: string, gameId: string, message: string, forfeitedBy?: string) {
    return publishUser(toUser, 'game-end', {
        gameId,
        message,
        forfeitedBy,
    } satisfies GameEndMessage);
}

export type ChallengeAcceptedMessage = {
    code: string;
    gameId: string;
};

export type RematchMessage = {
    gameId: string;
    // The open rematch challenge, or null once it's gone
    code: string | null;
    fromId?: string;
    // Set once the rematch has started
    newGameId?: string;
};

/** A packet with its place in the game: the opening is 1. */
export type NumberedPacket = {
    n: number;
    packet: FightPacket;
};

export type UserGamePacket = NumberedPacket & {
    gameId: string;
};

export type GameEndMessage = {
    gameId: string;
    message: string;
    forfeitedBy?: string;
};
