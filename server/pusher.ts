import { isLocalDevelopment } from '@/lib/environment';
import { FightPacket } from '@/lib/engine/Tick';
import PusherServer from 'pusher';
import { publishLocalRealtime } from './local-realtime';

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

export function authorizeChannel(socketId: string, channelName: string) {
    return pusherServer?.authorizeChannel(socketId, channelName) ?? { auth: 'local' };
}

export function authenticateUser(socketId: string, user: { id: string; name: string; image: string }) {
    return pusherServer?.authenticateUser(socketId, user) ?? {
        auth: 'local',
        user_data: JSON.stringify(user),
    };
}

export function triggerLobbyRefetch(lobbyId: string, fromUser?: string) {
    return publishChannel(`private-lobby@${lobbyId}`, 'refetch', { from: fromUser });
}
export function triggerLobbyGameStart(lobbyId: string) {
    return publishChannel(`private-lobby@${lobbyId}`, 'game-start', {});
}

export function triggerFightPacket(toUser: string, gameId: string, packet: FightPacket) {
    return publishUser(toUser, 'game-packet', {
        gameId,
        packet,
    } satisfies UserGamePacket);
}

export function triggerGameEnd(toUser: string, gameId: string, message: string) {
    return publishUser(toUser, 'game-end', {
        gameId,
        message,
    } satisfies GameEndMessage);
}

export type LobbyGameEnd = {
    message: string;
};

export type UserGamePacket = {
    gameId: string;
    packet: FightPacket;
};

export type GameEndMessage = {
    gameId: string;
    message: string;
};
