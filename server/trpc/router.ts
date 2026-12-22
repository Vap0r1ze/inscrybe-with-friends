import { router } from '@/server/trpc';
import { botRouter } from './bots';
import { deckRouter } from './decks';
import { challengesRouter } from './challenges';
import { userRouter } from './users';
import { pusherRouter } from './pusher';
import { gameRouter } from './game';


export const trpcRouter = router({
    bots: botRouter,
    decks: deckRouter,
    challenges: challengesRouter,
    user: userRouter,
    pusher: pusherRouter,
    game: gameRouter,
});

export type AppRouter = typeof trpcRouter;
