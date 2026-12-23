import { prisma } from './db';
import { kv } from './kv';

export type ChallengePreview = {
    status: 'open';
    code: string;
    fromId: string;
    from: string;
    /** Set on rematches, which are aimed at one person. */
    to: string | null;
} | {
    status: 'started';
    players: string[];
};

/** What a challenge link shows before anyone signs in, or null when the challenge is gone. */
export async function getChallengePreview(code: string): Promise<ChallengePreview | null> {
    if (!/^[A-Z0-9]{1,16}$/.test(code)) return null;

    const challenge = await kv.getChallenge(code);
    if (challenge) {
        const ids = [challenge.fromId, challenge.toId].filter(id => id != null);
        const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
        const nameOf = (id?: string) => users.find(user => user.id === id)?.name ?? null;
        const from = nameOf(challenge.fromId);
        return from ? { status: 'open', code, fromId: challenge.fromId, from, to: nameOf(challenge.toId) } : null;
    }

    const gameId = await kv.getChallengeGame(code);
    if (!gameId) return null;
    const players = await prisma.gamePlayer.findMany({ where: { gameId }, select: { user: { select: { name: true } } } });
    return players.length ? { status: 'started', players: players.map(player => player.user.name) } : null;
}
