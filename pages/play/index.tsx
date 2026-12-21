import styles from './index.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { trpc } from '@/lib/trpc';
import { ChallengeRow, EndedGameRow, LiveGameRow, useGameActions } from '@/components/play/GameRows';
import { useRouter } from 'next/router';
import { useState } from 'react';

export default function Play() {
    const router = useRouter();
    const queryOpts = { refetchOnWindowFocus: false } as const;
    const decks = trpc.decks.getOwn.useQuery(void 0, queryOpts);
    const home = trpc.challenges.home.useQuery(void 0, queryOpts);
    const games = trpc.game.listOwn.useQuery(void 0, queryOpts);

    const [pickedDeckId, setPickedDeckId] = useState<string | null>(null);
    const deckList = decks.data ?? [];
    const deckId = pickedDeckId
        ?? deckList.find(d => d.id === home.data?.lastDeckId)?.id
        ?? deckList[0]?.id
        ?? null;

    const createChallenge = trpc.challenges.create.useMutation({
        onSuccess: ({ code }) => router.push(`/play/vs/${code}`),
    });
    const onChallenge = () => {
        if (deckId) createChallenge.mutate({ deckId });
    };

    const actions = useGameActions(() => games.refetch());

    const now = Date.now();
    const liveGames = games.data?.live ?? [];
    const endedGames = games.data?.ended ?? [];
    const challenges = home.data?.challenges ?? [];
    const loading = games.isLoading || home.isLoading;
    const empty = !loading && !liveGames.length && !endedGames.length && !challenges.length;
    const totalGames = liveGames.length + challenges.length + (games.data?.finished ?? 0);

    return <div className={styles.playMenu}>
        <div className={styles.column}>
            <Box className={styles.panel}>
                <Text size={16}>Play a Friend</Text>
                <Text>Your deck</Text>
                <div className={styles.deckRow}>
                    {deckList.map(deck => (
                        <Button
                            key={deck.id}
                            className={classNames(styles.deck, { [styles.picked]: deck.id === deckId })}
                            onClick={() => setPickedDeckId(deck.id)}
                        >
                            <span className={styles.deckIcon}>
                                <span className={styles.deckCount}><Text size={7}>{deck.cards.main.length}</Text></span>
                            </span>
                            <Text size={7} className={styles.deckName}>{deck.name}</Text>
                        </Button>
                    ))}
                    {decks.isFetched && !deckList.length && (
                        <Text className={styles.muted}>Make a deck in Edit Decks first</Text>
                    )}
                </div>
                <Button
                    className={styles.challenge}
                    onClick={onChallenge}
                    disabled={!deckId || createChallenge.isPending}
                >
                    <Text size={12}>Challenge a Friend</Text>
                </Button>
                {createChallenge.error && <Text className={styles.error}>{createChallenge.error.message}</Text>}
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
                {liveGames.map(game => <LiveGameRow key={game.id} game={game} actions={actions} />)}
                {challenges.map(challenge => <ChallengeRow key={challenge.code} challenge={challenge} now={now} />)}
                {endedGames.map(game => <EndedGameRow key={game.id} game={game} actions={actions} now={now} />)}
                {loading && <Text className={styles.muted}>Loading...</Text>}
                {empty && <Text className={styles.muted}>No games yet</Text>}
                {actions.error && <Text className={styles.error}>{actions.error}</Text>}
            </Box>
            <Box className={styles.panel}>
                <Text size={16}>Decks</Text>
                <div className={styles.menuBtns}>
                    <Button className={styles.menuBtn} onClick={() => router.push('/play/edit-decks')}>
                        <Text size={12}>Edit Decks</Text>
                    </Button>
                    <Button className={styles.menuBtn} onClick={() => router.push('/play/playtest')}>
                        <Text size={12}>Playtest</Text>
                    </Button>
                </div>
            </Box>
        </div>
    </div>;
}
