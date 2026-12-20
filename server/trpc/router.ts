import { router } from '@/server/trpc';
import { deckRouter } from './decks';
import { challengesRouter } from './challenges';
import { userRouter } from './users';
import { pusherRouter } from './pusher';
import { gameRouter } from './game';


export const trpcRouter = router({
    decks: deckRouter,
    challenges: challengesRouter,
    user: userRouter,
    pusher: pusherRouter,
    game: gameRouter,
});

export type AppRouter = typeof trpcRouter;
