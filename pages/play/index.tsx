import styles from './index.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { trpc } from '@/lib/trpc';
import { BotRow, ChallengeRow, EndedGameRow, LiveGameRow, useGameActions, useRematchUpdates } from '@/components/play/GameRows';
import { useRouter } from 'next/router';
import { useDeckPick } from '@/hooks/useDeckPick';

export default function Play() {
    const router = useRouter();
    const queryOpts = { refetchOnWindowFocus: false } as const;
    const { decks: deckList, deckId, problems, pick: setPickedDeckId, isFetched: decksFetched } = useDeckPick();
    const home = trpc.challenges.home.useQuery(void 0, queryOpts);
    const games = trpc.game.listOwn.useQuery(void 0, queryOpts);

    const createChallenge = trpc.challenges.create.useMutation({
        onSuccess: ({ code }) => router.push(`/play/vs/${code}`),
    });
    const onChallenge = () => {
        if (deckId) createChallenge.mutate({ deckId });
    };

    const bots = trpc.bots.list.useQuery(void 0, queryOpts);
    const playBot = trpc.bots.play.useMutation({
        onSuccess: ({ gameId }) => router.push(`/play/game/${gameId}`),
    });

    const actions = useGameActions(() => games.refetch());
    useRematchUpdates();

    const now = Date.now();
    const liveGames = games.data?.live ?? [];
    const rematchOffers = games.data?.rematchOffers ?? [];
    const endedGames = (games.data?.ended ?? []).filter(game => !rematchOffers.some(offer => offer.id === game.id));
    const challenges = home.data?.challenges ?? [];
    const loading = games.isLoading || home.isLoading;
    const empty = !loading && !liveGames.length && !rematchOffers.length && !endedGames.length && !challenges.length;
    const totalGames = liveGames.length + challenges.length + (games.data?.finished ?? 0);

    return <div className={styles.playMenu}>
        <div className={styles.column}>
            <Box className={styles.panel}>
                <Text size={16}>New Game</Text>
                <Text>Your deck</Text>
                <div className={styles.deckRow}>
                    {deckList.map(deck => (
                        <Button
                            key={deck.id}
                            className={classNames(styles.deck, { [styles.picked]: deck.id === deckId })}
                            onClick={() => setPickedDeckId(deck.id)}
                        >
                            <span className={styles.deckIcon}>
                                <span className={classNames(styles.deckCount, { [styles.invalid]: deck.problems.length })}><Text size={7}>{deck.cards.main.length}</Text></span>
                            </span>
                            <Text size={7} className={styles.deckName}>{deck.name}</Text>
                        </Button>
                    ))}
                    {decksFetched && !deckList.length && (
                        <Text className={styles.muted}>Make a deck in Edit Decks first</Text>
                    )}
                </div>
                <Button
                    className={styles.challenge}
                    onClick={onChallenge}
                    disabled={!deckId || !!problems.length || createChallenge.isPending}
                >
                    <Text size={12}>Challenge a Friend</Text>
                </Button>
                {!!problems.length && <div role="status">
                    <Text>This deck can&apos;t be played yet:</Text>
                    {problems.map(({ message }) => <div key={message}>
                        <Text className={styles.error}>{message}</Text>
                    </div>)}
                </div>}
                {createChallenge.error && <Text className={styles.error}>{createChallenge.error.message}</Text>}
                {!!bots.data?.length && <>
                    <Text>Or play a bot</Text>
                    {bots.data.map(bot => <BotRow
                        key={bot.id}
                        bot={bot}
                        disabled={!deckId || !!problems.length || playBot.isPending}
                        onPlay={() => deckId && playBot.mutate({ botId: bot.id, deckId })}
                    />)}
                    {playBot.error && <Text className={styles.error}>{playBot.error.message}</Text>}
                </>}
            </Box>
        </div>
        <div className={styles.column}>
            <Box className={classNames(styles.panel, { [styles.fetching]: games.isFetching })}>
                <div className={styles.panelHeader}>
                    <Text size={16}>Your games</Text>
                    {!!totalGames && <Button className={styles.seeAll} onClick={() => router.push('/play/games')}>
                        <Text>See All ({totalGames})</Text>
                    </Button>}
                </div>
                {rematchOffers.map(game => <EndedGameRow key={game.id} game={game} actions={actions} rematchOffered />)}
                {liveGames.map(game => <LiveGameRow key={game.id} game={game} actions={actions} />)}
                {challenges.map(challenge => <ChallengeRow key={challenge.code} challenge={challenge} now={now} />)}
                {endedGames.map(game => <EndedGameRow key={game.id} game={game} actions={actions} now={now} />)}
                {loading && <Text className={styles.muted}>Loading...</Text>}
                {empty && <Text className={styles.muted}>No games yet</Text>}
                {actions.error && <Text className={styles.error}>{actions.error}</Text>}
            </Box>
            <Button className={styles.editDecks} onClick={() => router.push('/play/edit-decks')}>
                <span className={styles.pencil}><Sprite sheet={Spritesheets.icons} name="pencil" /></span>
                <Text size={12} outline="var(--flow)">Edit Decks</Text>
            </Button>
        </div>
    </div>;
}
