import { waitUntil } from '@vercel/functions';
import { WebPushError, sendNotification } from 'web-push';
import { CLAIM_AFTER, SITE_URL } from '@/lib/constants';
import { GAME_LISTS } from '@/lib/realtimeChannels';
import { prisma } from './db';
import type { Challenge } from './kv';
import { GameEnding, logger } from './logger';
import { getViewedPages } from './pusher';

const MAX_DEVICES = 10;
const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

const vapidKeys = () => {
    const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
    return publicKey && privateKey ? { subject: SITE_URL, publicKey, privateKey } : null;
};

export const getPushKey = () => vapidKeys()?.publicKey ?? null;

export function isPushEndpoint(endpoint: string) {
    if (!URL.canParse(endpoint)) return false;
    const { protocol, hostname, port } = new URL(endpoint);
    return protocol === 'https:' && !port && PUSH_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`));
}

export type PushMessage = {
    title: string;
    body: string;
    tag: string;
    url: string;
};

export async function saveSubscription(userId: string, { endpoint, p256dh, auth }: { endpoint: string, p256dh: string, auth: string }) {
    const device = { userId, p256dh, auth, createdAt: new Date() };
    await prisma.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...device }, update: device });
    const old = await prisma.pushSubscription.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: MAX_DEVICES,
        select: { endpoint: true },
    });
    if (old.length) await prisma.pushSubscription.deleteMany({ where: { endpoint: { in: old.map(device => device.endpoint) } } });
}

async function send(userId: string, seenOn: string[], getMessage: () => Promise<PushMessage>) {
    const vapidDetails = vapidKeys();
    if (!vapidDetails) return;
    const devices = await prisma.pushSubscription.findMany({ where: { userId } });
    if (!devices.length) return;
    const viewed = await getViewedPages(userId).catch(error => {
        logger.error(`Couldn't check which pages are open: ${error}`, { userId });
        return [];
    });
    if (viewed.some(page => seenOn.includes(page))) return;

    const message = await getMessage();
    await Promise.all(devices.map(async ({ endpoint, p256dh, auth }) => {
        try {
            await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify(message), {
                vapidDetails,
                TTL: CLAIM_AFTER / 1000,
                urgency: 'high',
                topic: message.tag.replaceAll('-', '').slice(0, 32),
                timeout: 10_000,
            });
        } catch (error) {
            const status = error instanceof WebPushError ? error.statusCode : null;
            if (status === 404 || status === 410) await prisma.pushSubscription.deleteMany({ where: { endpoint } });
            else logger.error(`Couldn't send a notification: ${status ?? error}`, { userId });
        }
    }));
}

function notify(userId: string, seenOn: string[], getMessage: () => Promise<PushMessage>) {
    waitUntil(send(userId, [GAME_LISTS, ...seenOn], getMessage)
        .catch(error => logger.error(`Couldn't send notifications: ${error}`, { userId }))
        .finally(() => logger.flush()));
}

async function getName(userId: string | undefined) {
    const user = userId ? await prisma.user.findFirst({ where: { id: userId }, select: { name: true } }) : null;
    return user?.name || 'your opponent';
}

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);
const gamePath = (gameId: string) => `/play/game/${gameId}`;

export function notifyTurn(gameId: string, toId: string, opponentId: string) {
    const url = gamePath(gameId);
    notify(toId, [gameId], async () => {
        const name = await getName(opponentId);
        return { title: `Your turn against ${name}`, body: `${capitalize(name)} made their move.`, tag: gameId, url };
    });
}

export function notifyAccepted(challenge: Challenge, gameId: string, acceptedBy: string, firstId: string) {
    const url = gamePath(gameId);
    const seenOn = [gameId, challenge.code, ...challenge.rematchOf ? [challenge.rematchOf] : []];
    notify(challenge.fromId, seenOn, async () => {
        const name = capitalize(await getName(acceptedBy));
        return {
            title: `${name} accepted your ${challenge.rematchOf ? 'rematch' : 'challenge'}`,
            body: firstId === challenge.fromId ? 'You go first.' : `${name} goes first.`,
            tag: gameId,
            url,
        };
    });
}

export function notifyRematch(gameId: string, toId: string, fromId: string) {
    const url = gamePath(gameId);
    notify(toId, [gameId], async () => ({
        title: `${capitalize(await getName(fromId))} wants a rematch`,
        body: 'Open the game to accept.',
        tag: gameId,
        url,
    }));
}

export function notifyGameOver(
    gameId: string,
    players: string[],
    { winnerId, ending, forfeitedBy }: { winnerId: string | null, ending: GameEnding, forfeitedBy?: string },
) {
    const url = gamePath(gameId);
    const endedBy = ending === 'claimed' ? winnerId : forfeitedBy;
    for (const userId of players.filter(id => id !== endedBy)) {
        notify(userId, [gameId], async () => {
            const name = await getName(players.find(id => id !== userId));
            const title = !winnerId ? `Your game against ${name} is over` : winnerId === userId ? `You won against ${name}` : `You lost to ${name}`;
            const body = ending === 'forfeit' ? `${capitalize(name)} forfeited.`
                : ending === 'claimed' ? 'You ran out of time.'
                    : 'Open the game for the replay or a rematch.';
            return { title, body, tag: gameId, url };
        });
    }
}
