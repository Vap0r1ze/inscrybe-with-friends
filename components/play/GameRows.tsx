import styles from './GameRows.module.css';
import classNames from 'classnames';
import { Button } from '@/components/inputs/Button';
import { PixelIcon } from '@/components/ui/PixelIcon';
import { Avatar } from '@/components/ui/Avatar';
import { Text } from '@/components/ui/Text';
import { RouterOutputs, trpc } from '@/lib/trpc';
import { formatDuration } from '@/lib/utils';
import { CLAIM_AFTER, CLAIM_WARNING } from '@/lib/constants';
import { useRouter } from 'next/router';
import { isDeletedPlayer } from '@/lib/deletedPlayers';
import { subscribeOwnGames, subscribeRematches } from '@/lib/pusher';
import { ReactNode, useEffect, useState } from 'react';

type LiveGame = RouterOutputs['game']['listOwn']['live'][number];
type EndedGame = RouterOutputs['game']['history']['games'][number];
type OpenChallenge = RouterOutputs['challenges']['home']['challenges'][number];

export function useGameUpdates() {
    const utils = trpc.useUtils();
    useEffect(() => {
        const refreshOpen = () => {
            utils.game.listOwn.invalidate();
            utils.challenges.home.invalidate();
        };
        const refreshEnded = () => {
            utils.game.listOwn.invalidate();
            utils.game.history.invalidate();
        };
        const unsubscribeRematches = subscribeRematches(refreshOpen);
        const unsubscribeGames = subscribeOwnGames({
            onMove: ({ gameId, yourTurn }) => utils.game.listOwn.setData(void 0, games => games && {
                ...games,
                live: games.live.map(game => game.id !== gameId || game.yourTurn === yourTurn ? game : {
                    ...game,
                    yourTurn,
                    claimAt: game.claimAt == null ? null : Date.now() + CLAIM_AFTER,
                }),
            }),
            onEnd: refreshEnded,
            onAccepted: refreshOpen,
            onReconnect: () => {
                refreshOpen();
                refreshEnded();
            },
        });
        return () => {
            unsubscribeRematches();
            unsubscribeGames();
        };
    }, [utils]);
}

// Rematch and Forfeit (which takes a second tap to confirm), shared by every list of games
export function useGameActions(onForfeited: () => void) {
    const router = useRouter();
    const rematch = trpc.challenges.rematch.useMutation();
    const onRematch = (gameId: string) => {
        rematch.mutate({ gameId }, { onSuccess: ({ newGameId }) => router.push(`/play/game/${newGameId ?? gameId}`) });
    };

    const [forfeiting, setForfeiting] = useState<string | null>(null);
    const forfeit = trpc.game.forfeit.useMutation({ onSuccess: onForfeited });
    const onForfeit = (gameId: string) => {
        if (forfeiting !== gameId) return setForfeiting(gameId);
        setForfeiting(null);
        forfeit.mutate({ gameId });
    };

    const [claiming, setClaiming] = useState<string | null>(null);
    const claim = trpc.game.claimWin.useMutation({ onSuccess: onForfeited });
    const onClaim = (gameId: string) => {
        if (claiming !== gameId) return setClaiming(gameId);
        setClaiming(null);
        claim.mutate({ gameId });
    };

    return {
        claiming,
        onClaim,
        rematching: rematch.isPending,
        onRematch,
        forfeiting,
        onForfeit,
        error: rematch.error?.message ?? forfeit.error?.message ?? claim.error?.message ?? null,
    };
}
export type GameActions = ReturnType<typeof useGameActions>;

export function LiveGameRow({ game, actions, now }: { game: LiveGame; actions: GameActions; now: number }) {
    const router = useRouter();
    // How long whoever's turn it is has left before the other player can claim the win
    const left = game.claimAt == null ? Infinity : game.claimAt - now;
    const claimable = !game.yourTurn && left <= 0;
    const detail = game.yourTurn
        ? left <= 0 ? 'Out of time' : left <= CLAIM_WARNING ? `${formatDuration(left)} to move` : 'Your turn'
        : claimable ? `No move in ${formatDuration(CLAIM_AFTER - left)}` : 'Their turn';
    return <GameRow
        name={game.opponent?.name}
        userId={game.opponent?.id}
        title={`vs ${game.opponent?.name ?? '?'}`}
        detail={detail}
        action="Resume"
        dark
        highlight={game.yourTurn || claimable}
        onClick={() => router.push(`/play/game/${game.id}`)}
        secondary={(claimable ? actions.claiming : actions.forfeiting) === game.id ? 'Sure?' : claimable ? 'Claim' : 'Forfeit'}
        onSecondary={() => claimable ? actions.onClaim(game.id) : actions.onForfeit(game.id)}
    />;
}

export function ChallengeRow({ challenge, now }: { challenge: OpenChallenge; now: number }) {
    const router = useRouter();
    return <GameRow
        name={challenge.to?.name}
        userId={challenge.to?.id}
        title={challenge.to ? `Rematch for ${challenge.to.name}` : `Challenge ${challenge.code}`}
        detail={`Waiting, ${formatDuration(challenge.expiresAt - now)} left`}
        action="Share"
        onClick={() => router.push(`/play/vs/${challenge.code}`)}
    />;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const yearFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric' });

function isOverYearAgo(date: Date) {
    const yearAgo = new Date();
    yearAgo.setFullYear(yearAgo.getFullYear() - 1);
    return date < yearAgo;
}

// `now` shows how long ago it ended; without it, the date and year if over a year ago, or the date (and time on wide screens)
export function EndedGameRow({ game, actions, now, rematchOffered }: { game: EndedGame; actions: GameActions; now?: number; rematchOffered?: boolean }) {
    const router = useRouter();
    const result = !game.winnerId ? 'Ended' : game.winnerId === game.opponent?.id ? 'You lost' : 'You won';
    const endedAt = new Date(game.endedAt!);
    const when = now != null
        ? now - +endedAt < 60_000 ? 'just now' : `${formatDuration(now - +endedAt)} ago`
        : isOverYearAgo(endedAt)
            ? `${dateFormat.format(endedAt)}, ${yearFormat.format(endedAt)}`
            : <>{dateFormat.format(endedAt)}<span className={styles.wideOnly}>, {timeFormat.format(endedAt)}</span></>;

    return <GameRow
        name={game.opponent?.name}
        userId={game.opponent?.id}
        title={`vs ${game.opponent?.name ?? '?'}`}
        detail={rematchOffered ? 'Wants a rematch' : <>{result}, {when}</>}
        highlight={rematchOffered}
        dark={rematchOffered}
        secondary={<PixelIcon name="play" />}
        secondaryTitle="Watch replay"
        onSecondary={() => router.push(`/play/replay/${game.id}`)}
        action="Rematch"
        disabled={actions.rematching || isDeletedPlayer(game.opponent?.id)}
        onClick={() => actions.onRematch(game.id)}
    />;
}

interface GameRowProps {
    name?: string;
    userId?: string;
    title: string;
    detail: ReactNode;
    action: string;
    dark?: boolean;
    highlight?: boolean;
    disabled?: boolean;
    onClick: () => void;
    secondary?: ReactNode;
    /** Names an icon-only second button. */
    secondaryTitle?: string;
    onSecondary?: () => void;
}
function GameRow({ name, userId, title, detail, action, dark, highlight, disabled, onClick, secondary, secondaryTitle, onSecondary }: GameRowProps) {
    return <div className={classNames(styles.gameRow, { [styles.highlight]: highlight })}>
        <Avatar name={name ?? '?'} userId={userId} size={18} />
        <div className={styles.gameText}>
            <Text fit>{title}</Text>
            <Text size={8} className={styles.detail}>{detail}</Text>
        </div>
        {secondary && <Button className={classNames(styles.rowAction, { [styles.icon]: secondaryTitle })} title={secondaryTitle} onClick={onSecondary}>
            {secondaryTitle ? secondary : <Text>{secondary}</Text>}
        </Button>}
        <Button className={classNames(styles.rowAction, { [styles.dark]: dark })} onClick={onClick} disabled={disabled}>
            <Text>{action}</Text>
        </Button>
    </div>;
}
