import { isLocalDevelopment } from '@/lib/environment';
import { FightPacket } from '@/lib/engine/Tick';
import PusherServer from 'pusher';
import { getLocalTargets, publishLocalRealtime } from './local-realtime';
import { TAB_CHANNEL_PREFIX, viewingPrefix } from '@/lib/realtimeChannels';

const pusherServer = isLocalDevelopment ? null : new PusherServer({
    appId: process.env.PUSHER_APP_ID,
    secret: process.env.PUSHER_SECRET,
    key: process.env.NEXT_PUBLIC_PUSHER_KEY,
    cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
    useTLS: true,
});

function publishChannel(channel: string, event: string, data: unknown) {
    if (pusherServer) return pusherServer.trigger(channel, event, data);
    publishLocalRealtime(`channel:${channel}`, event, data);
}

function publishUser(userId: string, event: string, data: unknown) {
    if (pusherServer) return pusherServer.sendToUser(userId, event, data);
    publishLocalRealtime(`user:${userId}`, event, data);
}

async function listChannels(prefix: string) {
    if (!pusherServer) return getLocalTargets(`channel:${prefix}`).map(target => target.slice('channel:'.length));
    const response = await pusherServer.get({ path: '/channels', params: { filter_by_prefix: prefix } });
    const { channels } = await response.json() as { channels: Record<string, unknown> };
    return Object.keys(channels);
}

export const countConnections = async () => (await listChannels(TAB_CHANNEL_PREFIX)).length;

export async function getViewedPages(userId: string) {
    const prefix = viewingPrefix(userId);
    return (await listChannels(prefix)).map(channel => channel.slice(prefix.length));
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

export function triggerFightPacket(toUser: string, gameId: string, n: number, packet: FightPacket, yourTurn: boolean) {
    return publishUser(toUser, 'game-packet', {
        gameId,
        n,
        packet,
        yourTurn,
    } satisfies PlayerGamePacket);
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

export type PlayerGamePacket = UserGamePacket & {
    yourTurn: boolean;
};

export type GameEndMessage = {
    gameId: string;
    message: string;
    forfeitedBy?: string;
};
