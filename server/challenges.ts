import { Challenge, kv } from './kv';
import { logger } from './logger';
import { triggerRematch } from './pusher';
import { minutesSince } from '@/lib/utils';

/** Takes back a challenge or rematch offer, and tells both players if it was a rematch. */
export async function cancelChallenge(challenge: Challenge) {
    await kv.deleteChallenge(challenge);
    logger.event('challenge.cancelled', 'Challenge cancelled', {
        userId: challenge.fromId,
        challenge: challenge.code,
        rematch: !!challenge.rematchOf,
        ageMinutes: minutesSince(challenge.createdAt),
    });
    if (!challenge.rematchOf) return;
    await kv.setGameRematch(challenge.rematchOf, null);
    await triggerRematch([challenge.fromId, challenge.toId!].filter(Boolean), {
        gameId: challenge.rematchOf,
        code: null,
    });
}
