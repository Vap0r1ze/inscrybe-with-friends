import styles from './[gameId].module.css';
import { useDocumentVisibility } from '@mantine/hooks';
import { useRouter } from 'next/router';
import { trpc } from '@/lib/trpc';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDebugToggle } from '@/hooks/useDebugToggle';
import { useLiveGame } from '@/hooks/useLiveGame';
import { triggerSound } from '@/hooks/useAudio';
import { useMusic } from '@/hooks/useMusic';
import { isCatchingUp, useClientStore } from '@/hooks/useClientStore';
import { FIGHT_SIDES, FightSide, getMover } from '@/lib/engine/Fight';
import { formatLongDuration } from '@/lib/utils';
import { isDeletedPlayer } from '@/lib/deletedPlayers';
import { CLAIM_AFTER, CLAIM_WARNING } from '@/lib/constants';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import classNames from 'classnames';
import { Text } from '@/components/ui/Text';
import { PageTitle } from '@/components/SiteHead';
import { Client } from '@/components/client/Client';
import { Button } from '@/components/inputs/Button';
import { AcceptGame } from '@/components/play/AcceptGame';
import { Box } from '@/components/ui/Box';

/** Milliseconds the final board stays up before the result covers it. */
const RESULT_DELAY = 500;
const FORFEIT_RESULT_DELAY = 1500;

export default function GamePage() {
    const router = useRouter();
    const gameId = typeof router.query.gameId === 'string' ? router.query.gameId : null;
    if (!gameId) return null;
    // A rematch opens a new game on this same page, so start fresh for each one
    return <GameView key={gameId} gameId={gameId} />;
}

function GameView({ gameId }: { gameId: string }) {
    const router = useRouter();
    const { data, error, isLoading, clientReady, endMessage, forfeitedBy } = useLiveGame(gameId);
    const debug = useDebugToggle();
    // The last life can go a moment before the end message arrives
    const outOfLives = useClientStore(state => {
        const fight = state.clients[gameId]?.fight;
        return !!fight && FIGHT_SIDES.some(side => fight.players[side].deaths >= fight.opts.lives);
    });
    const showResult = useResultDelay(gameId, endMessage, data && forfeitedBy ? getShownSide(data, forfeitedBy) : null);
    const forfeit = useForfeit(gameId);

    // Kept the same between renders, so the board doesn't render again with the page
    const watching = useMemo(() => {
        if (!data || data.side) return null;
        const [player, opposing] = FIGHT_SIDES.map(side => data.players.find(p => p.side === side) ?? { id: '', name: '?' });
        return { player, opposing };
    }, [data]);

    const winner = data?.players.find(p => p.id === data.winnerId);
    const message = endMessage ?? (data?.endedAt ? (winner ? `${winner.name} won!` : 'The game is over') : null);
    const over = !!message || outOfLives;
    const opponent = data?.players.find(p => p.side !== data.side)?.name ?? 'Your opponent';
    const claim = useClaim(gameId, data?.turnStart, opponent);

    const fighting = !!data?.fight && clientReady && !over;
    // Muffled while loading and once it's over
    useMusic(fighting ? 'battle' : over ? 'lobby' : null, { muffled: !fighting, keep: !fighting && (isLoading || !!data) });

    const onBack = () => router.push('/play');

    if (isLoading) return <div className={styles.center}><Text size={12}>Getting game data...</Text></div>;
    if (!data) return <div className={styles.center}>
        <Box className={styles.panel}>
            <Text size={12}>{error?.message ?? 'Game not found'}</Text>
            <Button className={styles.button} onClick={onBack}><Text size={12}>Back to Play</Text></Button>
        </Box>
    </div>;

    const result = message && <ResultPanel gameId={gameId} message={message} players={data.players} side={data.side} onBack={onBack} />;

    const names = (['player', 'opposing'] as const).map(side => data.players.find(p => p.side === side)?.name ?? '?');
    const title = <GameTitle gameId={gameId} name={names.join(' vs ')} showTurn={!!data.side && !data.vsBot && !over} />;

    if (!data.fight) return <div className={styles.center}>{title}{result}</div>;
    if (!clientReady) return <div className={styles.center}><Text size={12}>Client missing</Text></div>;

    return <div className={styles.game}>
        {title}
        <div className={styles.clientRoot}>
            <Client className={styles.client} id={gameId} debug={debug} deckName={data.deckName} ended={over} notice={!over && claim.notice} watching={watching} onForfeit={data.side && !over ? forfeit.ask : undefined} />
            {!over && claim.confirm}
            {!over && forfeit.confirm}
            {result && (showResult || !endMessage
                ? <div className={styles.backdrop}>{result}</div>
                : <div className={styles.blocker} />)}
        </div>
    </div>;
}

function GameTitle({ gameId, name, showTurn }: { gameId: string; name: string; showTurn: boolean }) {
    const hidden = useDocumentVisibility() === 'hidden';
    const yourTurn = useClientStore(state => {
        const client = state.clients[gameId];
        return !!client && getMover(client) === 'player';
    });
    return <PageTitle name={name} status={showTurn && hidden && yourTurn && 'Your turn'} />;
}

function useResultDelay(gameId: string, endMessage: string | null, forfeitedSide: FightSide | null): boolean {
    const [showResult, setShowResult] = useState(false);
    const active = useClientStore(state => {
        const client = state.clients[gameId];
        return !!client && isCatchingUp(client);
    });
    // The end arrives along with the last move, so let that finish playing first
    useEffect(() => {
        if (!endMessage || active) return;
        if (forfeitedSide) blowOutCandles(gameId, forfeitedSide);
        const timer = setTimeout(() => setShowResult(true), forfeitedSide ? FORFEIT_RESULT_DELAY : RESULT_DELAY);
        return () => clearTimeout(timer);
    }, [gameId, endMessage, forfeitedSide, active]);
    return showResult;
}

function getShownSide({ side, players }: { side: FightSide | null; players: Player[] }, userId: string): FightSide {
    const seat = players.find(p => p.id === userId)?.side ?? 'player';
    if (!side) return seat;
    return seat === side ? 'player' : 'opposing';
}

function blowOutCandles(gameId: string, side: FightSide) {
    const client = useClientStore.getState().clients[gameId];
    if (!client || client.fight.players[side].deaths >= client.fight.opts.lives) return;
    triggerSound('loseLife');
    useClientStore.getState().setClient(gameId, client => ({
        ...client,
        fight: {
            ...client.fight,
            players: {
                ...client.fight.players,
                [side]: { ...client.fight.players[side], deaths: client.fight.opts.lives },
            },
        },
    }));
}

function useForfeit(gameId: string) {
    const [asking, setAsking] = useState(false);
    const forfeit = trpc.game.forfeit.useMutation();
    const ask = useCallback(() => setAsking(true), []);
    const confirm = asking && <ConfirmModal
        title="Really, forfeit?"
        confirmLabel="Yes.."
        cancelLabel="Wait go back"
        confirmFirst
        busy={forfeit.isPending || forfeit.isSuccess}
        error={forfeit.error?.message}
        onConfirm={() => forfeit.mutate({ gameId })}
        onCancel={() => setAsking(false)}
    />;
    return { ask, confirm };
}

function useClaim(gameId: string, turnStart: number | null | undefined, opponent: string) {
    const [claiming, setClaiming] = useState(false);
    const claim = trpc.game.claimWin.useMutation();
    // Kept the same between renders, so the board doesn't render again with the page
    const notice = useMemo(() => !!turnStart && <ClaimNotice
        key={turnStart}
        gameId={gameId}
        turnStart={turnStart}
        opponent={opponent}
        onClaim={() => setClaiming(true)}
    />, [gameId, turnStart, opponent]);
    const confirm = claiming && <ConfirmModal
        title="Claim the win?"
        confirmLabel="Claim Win"
        busy={claim.isPending}
        error={claim.error?.message}
        onConfirm={() => claim.mutate({ gameId })}
        onCancel={() => setClaiming(false)}
    >
        This ends the game. It counts as a win for you and a loss for {opponent}.
    </ConfirmModal>;
    return { notice, confirm };
}

/** Warns you before your opponent can claim the win, or lets you claim it once theirs has run out. */
function ClaimNotice({ gameId, turnStart, opponent, onClaim }: { gameId: string; turnStart: number; opponent: string; onClaim: () => void }) {
    const yourTurn = useClientStore(state => {
        const client = state.clients[gameId];
        return !!client && getMover(client) === 'player';
    });
    // The server's time is for the turn the page loaded on. Turns after that start when they arrive here
    const [turn, setTurn] = useState({ yourTurn, start: turnStart });
    if (turn.yourTurn !== yourTurn) setTurn({ yourTurn, start: Date.now() });

    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);

    const left = turn.start + CLAIM_AFTER - now;
    if (yourTurn) return left <= CLAIM_WARNING && <div className={styles.claim}>
        <Text className={styles.claimName}>{opponent}</Text>
        <Text>can claim the win {left > 0 ? `in ${formatLongDuration(left)}` : 'now'}</Text>
    </div>;
    return left <= 0 && <div className={classNames(styles.claim, styles.claimable)}>
        <Text className={styles.claimName}>{opponent}</Text>
        <Text>has not moved in {formatLongDuration(now - turn.start)}</Text>
        <Button className={styles.claimButton} onClick={onClaim}><Text>Claim Win</Text></Button>
    </div>;
}

type Player = { id: string; name: string; side: 'player' | 'opposing' };

function ResultPanel({ gameId, message, players, side, onBack }: {
    gameId: string;
    message: string;
    players: Player[];
    side: 'player' | 'opposing' | null;
    onBack: () => void;
}) {
    const router = useRouter();
    const session = trpc.user.getSession.useQuery(void 0, { refetchOnWindowFocus: false });
    const signedOut = !session.data && !session.isPending;
    const myId = session.data?.user.id;
    const isPlayer = !!side;

    const rematch = trpc.challenges.getRematch.useQuery({ gameId }, { enabled: isPlayer });

    const offer = rematch.data?.offer;
    const them = players.find(p => p.id !== myId);
    // Sides swap for a rematch, so whoever went second goes first
    const nextFirst = players.find(p => p.side === 'opposing');

    const offerRematch = trpc.challenges.rematch.useMutation({
        // Bots accept right away, people have to answer first
        onSuccess: ({ newGameId }) => { newGameId ? router.push(`/play/game/${newGameId}`) : rematch.refetch(); },
    });
    const cancel = trpc.challenges.cancel.useMutation({ onSuccess: () => rematch.refetch() });
    const error = offerRematch.error ?? cancel.error;

    return <Box className={styles.panel}>
        <Text size={16}>{message}</Text>
        {isPlayer && !offer && (
            <Button className={styles.primary} onClick={() => offerRematch.mutate({ gameId })} disabled={offerRematch.isPending || rematch.isLoading || isDeletedPlayer(them?.id)}>
                <Text size={12}>Rematch</Text>
            </Button>
        )}
        {isPlayer && offer && offer.fromId === myId && <>
            <Text size={12}>Waiting for {them?.name ?? 'them'} to accept the rematch...</Text>
            <Button className={styles.button} onClick={() => cancel.mutate({ code: offer.code })} disabled={cancel.isPending}>
                <Text size={12}>Cancel Rematch</Text>
            </Button>
        </>}
        {isPlayer && offer && offer.fromId !== myId && <>
            <Text size={12}>{them?.name ?? 'They'} want{them ? 's' : ''} a rematch. {nextFirst?.id === myId ? 'You go' : `${nextFirst?.name ?? 'They'} goes`} first this time.</Text>
            <AcceptGame
                code={offer.code}
                ruleset={offer.ruleset}
                settings={offer.settings}
                lastDeckId={rematch.data?.yourDeckId}
                label="Accept Rematch"
                buttonClass={styles.primary}
                errorClass={styles.error}
            />
        </>}
        {!isPlayer && <Text size={12}>If they play again, you&apos;ll follow them to the next game.</Text>}
        <Button className={styles.button} onClick={() => router.push(`/play/replay/${gameId}`)}><Text size={12}>Watch Replay</Text></Button>
        <Button className={styles.button} onClick={onBack}><Text size={12}>{signedOut ? 'Sign In to Play' : 'Back to Play'}</Text></Button>
        {error && <Text size={12} className={styles.error}>{error.message}</Text>}
    </Box>;
}
