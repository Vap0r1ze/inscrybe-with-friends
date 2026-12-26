import { cancelChallenge } from './challenges';
import { forgetAvatar } from './avatar';
import { prisma } from './db';
import { forfeitGame } from './games';
import { kv } from './kv';
import { logger } from './logger';
import { DELETED_PLAYER_NAME, newDeletedPlayerId } from '@/lib/deletedPlayers';

/**
 * Deletes a player for good, with their decks and Discord details. Their challenges are cancelled and their live games
 * forfeited. Finished games stay, with a stand-in in their place, so the other players keep their history and replays.
 * Their sessions stop working, because the player those belong to is gone.
 */
export async function deleteAccount(user: { id: string, name: string }) {
    // Before the games, so nobody can start a new one with them meanwhile
    for (const challenge of [...await kv.getUserChallenges(user.id), ...await kv.getRematchOffers(user.id)])
        await cancelChallenge(challenge);

    const live = await prisma.gamePlayer.findMany({ where: { userId: user.id, game: { endedAt: null } }, select: { gameId: true } });
    for (const { gameId } of live) {
        // Games whose host is gone can't be resumed, so there is nothing to forfeit
        if (await kv.getHost(gameId)) await forfeitGame(gameId, user);
    }

    await prisma.$transaction(async tx => {
        if (await tx.gamePlayer.count({ where: { userId: user.id } })) {
            const { id } = await tx.user.create({
                data: {
                    id: newDeletedPlayerId(),
                    name: DELETED_PLAYER_NAME,
                    image: 'https://cdn.discordapp.com/embed/avatars/0.png',
                },
            });
            await tx.gamePlayer.updateMany({ where: { userId: user.id }, data: { userId: id, deckId: null } });
            await tx.game.updateMany({ where: { winnerId: user.id }, data: { winnerId: id } });
        }
        // Takes their decks and Discord connection with it
        await tx.user.delete({ where: { id: user.id } });
    });
    await Promise.all([kv.forgetUser(user.id), forgetAvatar(user.id)]);
    logger.info('A player deleted their account');
}
