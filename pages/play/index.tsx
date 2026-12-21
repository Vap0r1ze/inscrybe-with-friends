import styles from './index.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Box } from '@/components/ui/Box';
import { Text } from '@/components/ui/Text';
import { trpc } from '@/lib/trpc';
import { formatDuration } from '@/lib/utils';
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

    const rematch = trpc.challenges.rematch.useMutation();
    const onRematch = (gameId: string) => {
        rematch.mutate({ gameId }, { onSuccess: () => router.push(`/play/game/${gameId}`) });
    };

    // Forfeit takes a second tap to confirm
    const [forfeiting, setForfeiting] = useState<string | null>(null);
    const forfeit = trpc.game.forfeit.useMutation({ onSuccess: () => games.refetch() });
    const onForfeit = (gameId: string) => {
        if (forfeiting !== gameId) return setForfeiting(gameId);
        setForfeiting(null);
        forfeit.mutate({ gameId });
    };

    const now = Date.now();
    const liveGames = games.data?.live ?? [];
    const endedGames = games.data?.ended ?? [];
    const challenges = home.data?.challenges ?? [];
    const loading = games.isLoading || home.isLoading;
    const empty = !loading && !liveGames.length && !endedGames.length && !challenges.length;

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
                            <span className={styles.deckIcon} />
                            <Text fit>{deck.name} ({deck.cards.main.length})</Text>
                        </Button>
                    ))}
                    {decks.isFetched && !deckList.length && (
                        <Text className={styles.muted}>Make a deck in Edit Decks first</Text>
                    )}
                </div>
                <Text className={styles.muted}>Default rules. A coin flip picks who goes first.</Text>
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
                <Text size={16}>Your games</Text>
                {liveGames.map(game => (
                    <GameRow
                        key={game.id}
                        name={game.opponent?.name}
                        userId={game.opponent?.id}
                        title={`vs ${game.opponent?.name ?? '?'}`}
                        detail={game.yourTurn ? 'Your turn' : 'Their turn'}
                        action="Resume"
                        dark
                        onClick={() => router.push(`/play/game/${game.id}`)}
                        secondary={forfeiting === game.id ? 'Sure?' : 'Forfeit'}
                        onSecondary={() => onForfeit(game.id)}
                    />
                ))}
                {challenges.map(challenge => (
                    <GameRow
                        key={challenge.code}
                        name={challenge.to?.name}
                        userId={challenge.to?.id}
                        title={challenge.to ? `Rematch for ${challenge.to.name}` : `Challenge ${challenge.code}`}
                        detail={`Waiting, ${formatDuration(challenge.expiresAt - now)} left`}
                        action="Share"
                        onClick={() => router.push(`/play/vs/${challenge.code}`)}
                    />
                ))}
                {endedGames.map(game => (
                    <GameRow
                        key={game.id}
                        name={game.opponent?.name}
                        userId={game.opponent?.id}
                        title={`vs ${game.opponent?.name ?? '?'}`}
                        detail={`${!game.winnerId ? 'Ended' : game.winnerId === game.opponent?.id ? 'You lost' : 'You won'}, ${formatDuration(now - +new Date(game.endedAt!))} ago`}
                        action="Rematch"
                        disabled={rematch.isPending}
                        onClick={() => onRematch(game.id)}
                    />
                ))}
                {loading && <Text className={styles.muted}>Loading...</Text>}
                {empty && <Text className={styles.muted}>No games yet</Text>}
                {rematch.error && <Text className={styles.error}>{rematch.error.message}</Text>}
                {forfeit.error && <Text className={styles.error}>{forfeit.error.message}</Text>}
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

interface GameRowProps {
    name?: string;
    userId?: string;
    title: string;
    detail: string;
    action: string;
    dark?: boolean;
    disabled?: boolean;
    onClick: () => void;
    secondary?: string;
    onSecondary?: () => void;
}
function GameRow({ name, userId, title, detail, action, dark, disabled, onClick, secondary, onSecondary }: GameRowProps) {
    return <div className={styles.gameRow}>
        <Avatar name={name ?? '?'} userId={userId} size={18} />
        <div className={styles.gameText}>
            <Text fit>{title}</Text>
            <Text size={8} className={styles.detail}>{detail}</Text>
        </div>
        {secondary && <Button className={styles.rowAction} onClick={onSecondary}>
            <Text>{secondary}</Text>
        </Button>}
        <Button className={classNames(styles.rowAction, { [styles.dark]: dark })} onClick={onClick} disabled={disabled}>
            <Text>{action}</Text>
        </Button>
    </div>;
}
