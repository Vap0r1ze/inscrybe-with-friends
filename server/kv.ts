import { isLocalDevelopment } from '@/lib/environment';
import { FightSide } from '@/lib/engine/Fight';
import { FightHost, upgradeHost } from '@/lib/engine/Host';
import type { BotSettings } from '@/lib/bot/search';
import type { GameSettings } from '@/lib/gameSettings';
import { zFightSides } from '@/lib/online/z';
import { RedisClientType, createClient } from 'redis';
import { Cache, memoryCache } from './memory-cache';

const globalForRedis = global as unknown as {
    redis?: RedisClientType
    redisConnected?: WeakSet<RedisClientType>
};

const remoteRedis = globalForRedis.redis ?? createClient({
    url: process.env.REDIS_URL,
});
export const redis: Cache = isLocalDevelopment
    ? memoryCache
    : remoteRedis as unknown as Cache;

if (!isLocalDevelopment) {
    if (process.env.NODE_ENV !== 'production') globalForRedis.redis = remoteRedis;

    if (!globalForRedis.redisConnected?.has(remoteRedis)) {
        globalForRedis.redisConnected ??= new WeakSet();
        globalForRedis.redisConnected.add(remoteRedis);
        remoteRedis.on('error', (error) => {
            if (error.message === 'Socket closed unexpectedly') return;
            if (error.code === 'ENOTFOUND') return console.log('Redis DNS lookup failed; retrying...');
            console.error('Redis error:', error);
        });
        remoteRedis.connect();
    }
}

/** Longer than any bot turn takes, so a run that died doesn't block the next one for long. */
const BOT_TURN_TTL = 2 * 60 * 1000;

/** The bot in a game, with its settings as they were when the game started. */
export type GameBot = {
    side: FightSide;
    settings: BotSettings;
};

/** Longer than any move takes, so a request that died doesn't block its game for long. */
const GAME_LOCK_TTL = 60 * 1000;

const CHALLENGE_TTL = 24 * 60 * 60 * 1000;

export type Challenge = {
    code: string;
    fromId: string;
    deckId: string;
    createdAt: number;
    /** Missing in challenges from before games had settings. */
    settings?: GameSettings;
    // A rematch is aimed at one person and keeps fixed sides
    toId?: string;
    sides?: Record<FightSide, string>;
    rematchOf?: string;
};

const k = {
    challenge: (code: string) => `challenge:${code}`,
    challengeClaim: (code: string) => `challenge:${code}:claim`,
    challengeGame: (code: string) => `challenge:${code}:game`,
    userChallenges: (userId: string) => `user:${userId}:challenges`,
    userRematchOffers: (userId: string) => `user:${userId}:rematch-offers`,
    userLastDeck: (userId: string) => `user:${userId}:last-deck`,
    gameHost: (gameId: string) => `game:${gameId}:host`,
    gameSides: (gameId: string) => `game:${gameId}:sides`,
    gameTurnStart: (gameId: string) => `game:${gameId}:turn-start`,
    gameBot: (gameId: string) => `game:${gameId}:bot`,
    gameBotTurn: (gameId: string) => `game:${gameId}:bot-turn`,
    gameLock: (gameId: string) => `game:${gameId}:lock`,
    gameRematch: (gameId: string) => `game:${gameId}:rematch`,
};

// The challenges listed in a hash, oldest first. Expired ones are dropped from it
async function openChallenges(key: string) {
    const challenges: Challenge[] = [];
    for (const code of Object.keys(await redis.hGetAll(key))) {
        const challenge = await kv.getChallenge(code);
        if (challenge) challenges.push(challenge);
        else await redis.hDel(key, code);
    }
    return challenges.sort((a, b) => a.createdAt - b.createdAt);
}

export const kv = {
    // Challenge
    getChallenge: async (code: string) => {
        const json = await redis.get(k.challenge(code));
        if (!json) return null;
        try {
            return JSON.parse(json) as Challenge;
        } catch {
            return null;
        }
    },
    setChallenge: async (challenge: Challenge) => {
        const expiresAt = challenge.createdAt + CHALLENGE_TTL;
        await redis.set(k.challenge(challenge.code), JSON.stringify(challenge), { PXAT: expiresAt });
        await redis.hSet(k.userChallenges(challenge.fromId), challenge.code, `${expiresAt}`);
        if (challenge.toId) await redis.hSet(k.userRematchOffers(challenge.toId), challenge.code, `${expiresAt}`);
    },
    deleteChallenge: async (challenge: Challenge) => {
        const multi = redis.multi()
            .del(k.challenge(challenge.code))
            .hDel(k.userChallenges(challenge.fromId), challenge.code);
        if (challenge.toId) multi.hDel(k.userRematchOffers(challenge.toId), challenge.code);
        await multi.exec();
    },
    // Only one caller gets true until releaseChallenge
    claimChallenge: async (code: string) => await redis.incr(k.challengeClaim(code)) === 1,
    releaseChallenge: async (code: string) => void await redis.del(k.challengeClaim(code)),
    getUserChallenges: async (userId: string) => await openChallenges(k.userChallenges(userId)),
    // Rematches other people are waiting on this user to answer
    getRematchOffers: async (userId: string) => await openChallenges(k.userRematchOffers(userId)),
    // Where an accepted challenge's link now points
    getChallengeGame: async (code: string) => await redis.get(k.challengeGame(code)),
    setChallengeGame: async (code: string, gameId: string) => {
        await redis.set(k.challengeGame(code), gameId, { PX: CHALLENGE_TTL });
    },

    getLastDeck: async (userId: string) => await redis.get(k.userLastDeck(userId)),
    setLastDeck: async (userId: string, deckId: string) => void await redis.set(k.userLastDeck(userId), deckId),

    /** Drops what is saved for a user. Their open challenges have to be cancelled first. */
    forgetUser: async (userId: string) => {
        await redis.multi()
            .del(k.userChallenges(userId))
            .del(k.userRematchOffers(userId))
            .del(k.userLastDeck(userId))
            .exec();
    },

    getGameRematch: async (gameId: string) => await redis.get(k.gameRematch(gameId)),
    setGameRematch: async (gameId: string, code: string | null) => {
        if (code) await redis.set(k.gameRematch(gameId), code, { PX: CHALLENGE_TTL });
        else await redis.del(k.gameRematch(gameId));
    },

    // Game
    getHost: async (gameId: string) => {
        const hostJson = await redis.get(k.gameHost(gameId));
        if (!hostJson) return null;

        try {
            const hostParsed = JSON.parse(hostJson);
            // FIXME: create zFightHost
            return upgradeHost(hostParsed as FightHost);
        } catch {
            return null;
        }
    },
    getGameSides: async (gameId: string) => zFightSides.nullable().catch(null).parse(await redis.hGetAll(k.gameSides(gameId))),

    setHost: async (gameId: string, host: FightHost) => {
        await redis.set(k.gameHost(gameId), JSON.stringify(host));
    },
    // When whoever has to move now got the turn. Missing in games from before this was saved
    getTurnStart: async (gameId: string) => {
        const time = await redis.get(k.gameTurnStart(gameId));
        return time ? Number(time) : null;
    },
    setTurnStart: async (gameId: string, time: number) => void await redis.set(k.gameTurnStart(gameId), `${time}`),
    getGameBot: async (gameId: string) => {
        const json = await redis.get(k.gameBot(gameId));
        return json ? JSON.parse(json) as GameBot : null;
    },
    setGameBot: async (gameId: string, bot: GameBot) => void await redis.set(k.gameBot(gameId), JSON.stringify(bot)),
    // Only one caller gets true until releaseBotTurn
    claimBotTurn: async (gameId: string) => await redis.set(k.gameBotTurn(gameId), 1, { NX: true, PX: BOT_TURN_TTL }) != null,
    releaseBotTurn: async (gameId: string) => void await redis.del(k.gameBotTurn(gameId)),
    // Only one caller gets true until releaseGame
    claimGame: async (gameId: string) => await redis.set(k.gameLock(gameId), 1, { NX: true, PX: GAME_LOCK_TTL }) != null,
    releaseGame: async (gameId: string) => void await redis.del(k.gameLock(gameId)),
    setGameSides: async (gameId: string, sides: Record<FightSide, string>) => {
        await redis.hSet(k.gameSides(gameId), sides);
    },

    flushGame: async (gameId: string) => {
        await redis.multi()
            .del(k.gameHost(gameId))
            .del(k.gameSides(gameId))
            .del(k.gameTurnStart(gameId))
            .del(k.gameBot(gameId))
            .exec();
    },
};
