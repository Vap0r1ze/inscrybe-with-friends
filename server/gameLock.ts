import { TRPCError } from '@trpc/server';
import { kv } from './kv';

/** How long a request waits for the game's current move to finish. */
const GAME_LOCK_WAIT = 5000;

/**
 * Runs `run` while nothing else can change the game. Read the game inside it: a game read before
 * another move finished would undo that move when saved.
 */
export async function withGameLock<T>(gameId: string, run: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + GAME_LOCK_WAIT;
    while (!await kv.claimGame(gameId)) {
        if (Date.now() >= deadline) throw new TRPCError({ code: 'CONFLICT', message: 'Game is already processing an action' });
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    try {
        return await run();
    } finally {
        await kv.releaseGame(gameId);
    }
}
