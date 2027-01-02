import { router } from '@/server/trpc';
import { adminBotRouter } from './admin-bots';
import { botRouter } from './bots';
import { deckRouter } from './decks';
import { challengesRouter } from './challenges';
import { userRouter } from './users';
import { pushRouter } from './push';
import { pusherRouter } from './pusher';
import { gameRouter } from './game';


export const trpcRouter = router({
    bots: botRouter,
    adminBots: adminBotRouter,
    decks: deckRouter,
    challenges: challengesRouter,
    user: userRouter,
    push: pushRouter,
    pusher: pusherRouter,
    game: gameRouter,
});

export type AppRouter = typeof trpcRouter;
