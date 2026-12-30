import styles from './[gameId].module.css';
import { useRouter } from 'next/router';
import { trpc } from '@/lib/trpc';
import { useEffect, useMemo, useState } from 'react';
import { useDeckPick } from '@/hooks/useDeckPick';
import { useGameStore } from '@/hooks/useGameStore';
import { useMusic } from '@/hooks/useMusic';
import { isCatchingUp, useClientStore } from '@/hooks/useClientStore';
import { FIGHT_SIDES, createFight, getMover } from '@/lib/engine/Fight';
import { clone, formatLongDuration } from '@/lib/utils';
import type { GameSettings } from '@/lib/gameSettings';
import { isDeletedPlayer } from '@/lib/deletedPlayers';
import { CLAIM_AFTER, CLAIM_WARNING } from '@/lib/constants';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import classNames from 'classnames';
import { Text } from '@/components/ui/Text';
import { subscribeGameEnd, subscribeGamePacket, subscribeRematch, subscribeSpectating, waitForUserEvents } from '@/lib/pusher';
import type { NumberedPacket, RematchMessage } from '@/server/pusher';
import { PageTitle } from '@/components/SiteHead';
import { Client } from '@/components/client/Client';
import { Button } from '@/components/inputs/Button';
import { DeckPicker, DeckProblems } from '@/components/play/DeckPicker';
import { ChangedSettings } from '@/components/play/GameSettings';
import { Box } from '@/components/ui/Box';

/** Milliseconds the final board stays up before the result covers it. */
const RESULT_DELAY = 500;

export default function GamePage() {
    const router = useRouter();
    const gameId = typeof router.query.gameId === 'string' ? router.query.gameId : null;
    if (!gameId) return null;
    // A rematch opens a new game on this same page, so start fresh for each one
    return <GameView key={gameId} gameId={gameId} />;
}

function GameView({ gameId }: { gameId: string }) {
    const router = useRouter();
    const game = trpc.game.get.useQuery({ gameId, includeInitPacket: true }, {
        refetchOnMount: true,
        refetchOnWindowFocus: false,
    });
    const data = game.data;
    const spectating = !!data && !data.side;

    const clientReady = useClientStore(state => !!state.clients[gameId]) && !game.isError;

    const [debug, setDebug] = useState(false);
    const [sentEnd, setEndMessage] = useState<string | null>(null);
    const missedEnd = useClientStore(state => state.clients[gameId]?.endMessage);
    const endMessage = sentEnd ?? missedEnd ?? null;
    const [showResult, setShowResult] = useState(false);
    const active = useClientStore(state => {
        const client = state.clients[gameId];
        return !!client && isCatchingUp(client);
    });
    // The last life can go a moment before the end message arrives
    const outOfLives = useClientStore(state => {
        const fight = state.clients[gameId]?.fight;
        return !!fight && FIGHT_SIDES.some(side => fight.players[side].deaths >= fight.opts.lives);
    });
    const takeBotTurn = trpc.bots.takeTurn.useMutation({ retry: 3 });
    const rematchUtils = trpc.useUtils().challenges.getRematch;

    const onRematch = (message: RematchMessage) => {
        if (message.newGameId) router.push(`/play/game/${message.newGameId}`);
        else rematchUtils.invalidate({ gameId });
    };

    useEffect(() => {
        if (!data?.fight) return;

        const cloudGame = useGameStore.getState().getCloudGame(data.id, true);
        if (spectating) useGameStore.getState().setCloudGame(data.id, old => ({ ...old, spectating: true }));
        const willPlayInit = data.initPacket && !cloudGame.playedInit;

        let client = useClientStore.getState().clients[data.id];
        if (!client) {
            const fightData = clone(data.fight);
            const fight = willPlayInit ? createFight(fightData.opts, ['player'], fightData.decks) : fightData;
            useClientStore.getState().newClient(data.id, fight);
            useClientStore.getState().setClient(data.id, client => ({ ...client, received: willPlayInit ? 0 : data.updates }));
            client = useClientStore.getState().clients[data.id]!;
        }

        const opponentName = data.side && data.players.find(p => p.side !== data.side)?.name;
        if (opponentName) useClientStore.getState().setClient(data.id, client => ({ ...client, opponent: { name: opponentName } }));

        const onPacket = (packet: NumberedPacket) => useGameStore.getState().receiveCloudPacket(data.id, packet);
        const catchUp = () => void useGameStore.getState().catchUp(data.id);
        if (willPlayInit) onPacket({ n: 1, packet: data.initPacket! });
        // Moves were made while this page was closed
        else if ((client.received ?? 0) < data.updates) catchUp();

        if (spectating) return subscribeSpectating(data.id, { onPacket, onConnect: catchUp, onEnd: setEndMessage, onRematch });
        const unsubscribe = subscribeGamePacket(data.id, onPacket, catchUp);
        // Only now, or its moves could be missed
        if (data.vsBot) waitForUserEvents().then(() => takeBotTurn.mutate({ gameId: data.id }));
        return unsubscribe;
    }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!data?.side) return;
        const unsubEnd = subscribeGameEnd(gameId, setEndMessage);
        const unsubRematch = subscribeRematch(gameId, onRematch);
        return () => {
            unsubEnd();
            unsubRematch();
        };
    }, [data?.side]); // eslint-disable-line react-hooks/exhaustive-deps

    // Watchers of a finished game still follow a rematch
    useEffect(() => {
        if (!data?.endedAt || data.side) return;
        return subscribeSpectating(gameId, { onPacket: () => {}, onEnd: () => {}, onRematch });
    }, [data?.endedAt, data?.side]); // eslint-disable-line react-hooks/exhaustive-deps

    // The end arrives along with the last move, so let that finish playing first
    useEffect(() => {
        if (!endMessage || active) return;
        const timer = setTimeout(() => setShowResult(true), RESULT_DELAY);
        return () => clearTimeout(timer);
    }, [endMessage, active]);

    useEffect(() => {
        const onClientKeyDown = (e: KeyboardEvent) => {
            if (e.code === 'KeyD' && e.shiftKey) setDebug(debug => !debug);
        };
        window.addEventListener('keydown', onClientKeyDown);
        return () => window.removeEventListener('keydown', onClientKeyDown);
    }, []);

    const turnStart = data?.turnStart;
    const opponent = data?.players.find(p => p.side !== data.side)?.name ?? 'Your opponent';
    const [claiming, setClaiming] = useState(false);
    const claim = trpc.game.claimWin.useMutation();
    // Kept the same between renders, so the board doesn't render again with the page
    const claimNotice = useMemo(() => !!turnStart && <ClaimNotice
        key={turnStart}
        gameId={gameId}
        turnStart={turnStart}
        opponent={opponent}
        onClaim={() => setClaiming(true)}
    />, [gameId, turnStart, opponent]);

    // Kept the same between renders too
    const watching = useMemo(() => {
        if (!data || data.side) return null;
        const [player, opposing] = FIGHT_SIDES.map(side => data.players.find(p => p.side === side) ?? { id: '', name: '?' });
        return { player, opposing };
    }, [data]);

    const onBack = () => router.push('/play');

    const winner = data?.players.find(p => p.id === data.winnerId);
    const message = endMessage ?? (data?.endedAt ? (winner ? `${winner.name} won!` : 'The game is over') : null);
    const over = !!message || outOfLives;
    const fighting = !!data?.fight && clientReady && !over;
    // Muffled while loading and once it's over
    useMusic(fighting ? 'full' : data || game.isLoading ? 'muffled' : null);

    if (game.isLoading) return <div className={styles.center}><Text size={12}>Getting game data...</Text></div>;
    if (!data) return <div className={styles.center}>
        <Box className={styles.panel}>
            <Text size={12}>{game.error?.message ?? 'Game not found'}</Text>
            <Button className={styles.button} onClick={onBack}><Text size={12}>Back to Play</Text></Button>
        </Box>
    </div>;

    const result = message && <ResultPanel gameId={gameId} message={message} players={data.players} side={data.side} onBack={onBack} />;

    const names = (['player', 'opposing'] as const).map(side => data.players.find(p => p.side === side)?.name ?? '?');
    const title = <PageTitle name={names.join(' vs ')} />;

    if (!data.fight) return <div className={styles.center}>{title}{result}</div>;
    if (!clientReady) return <div className={styles.center}><Text size={12}>Client missing</Text></div>;

    return <div className={styles.game}>
        {title}
        <div className={styles.clientRoot}>
            <Client className={styles.client} id={gameId} debug={debug} deckName={data.deckName} ended={over} notice={!over && claimNotice} watching={watching} />
            {claiming && !over && <ConfirmModal
                title="Claim the win?"
                confirmLabel="Claim Win"
                busy={claim.isPending}
                error={claim.error?.message}
                onConfirm={() => claim.mutate({ gameId })}
                onCancel={() => setClaiming(false)}
            >
                This ends the game. It counts as a win for you and a loss for {opponent}.
            </ConfirmModal>}
            {result && (showResult || !endMessage
                ? <div className={styles.backdrop}>{result}</div>
                : <div className={styles.blocker} />)}
        </div>
    </div>;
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
            <AcceptRematch code={offer.code} ruleset={offer.ruleset} settings={offer.settings} lastDeckId={rematch.data?.yourDeckId} />
        </>}
        {!isPlayer && <Text size={12}>If they play again, you&apos;ll follow them to the next game.</Text>}
        <Button className={styles.button} onClick={() => router.push(`/play/replay/${gameId}`)}><Text size={12}>Watch Replay</Text></Button>
        <Button className={styles.button} onClick={onBack}><Text size={12}>{signedOut ? 'Sign In to Play' : 'Back to Play'}</Text></Button>
        {error && <Text size={12} className={styles.error}>{error.message}</Text>}
    </Box>;
}

function AcceptRematch({ code, ruleset, settings, lastDeckId }: { code: string; ruleset?: string; settings: GameSettings; lastDeckId?: string | null }) {
    const router = useRouter();
    const decks = useDeckPick(ruleset, lastDeckId, settings.deckRestrictions);
    const { deckId, problems } = decks;
    const accept = trpc.challenges.accept.useMutation({
        onSuccess: ({ gameId }) => router.push(`/play/game/${gameId}`),
    });

    return <>
        <ChangedSettings settings={settings} ruleset={ruleset} />
        <Text size={12}>Your deck</Text>
        <DeckPicker decks={decks} filtered />
        <DeckProblems problems={problems} />
        <Button
            className={styles.primary}
            onClick={() => deckId && accept.mutate({ code, deckId })}
            disabled={!deckId || !!problems.length || accept.isPending}
        >
            <Text size={12}>Accept Rematch</Text>
        </Button>
        {accept.error && <Text size={12} className={styles.error}>{accept.error.message}</Text>}
    </>;
}
