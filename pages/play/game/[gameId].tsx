import styles from './[gameId].module.css';
import { useRouter } from 'next/router';
import { trpc } from '@/lib/trpc';
import { useEffect, useState } from 'react';
import { useDeckPick } from '@/hooks/useDeckPick';
import { useGameStore } from '@/hooks/useGameStore';
import { isCatchingUp, useClientStore } from '@/hooks/useClientStore';
import { FIGHT_SIDES, createFight } from '@/lib/engine/Fight';
import { FightPacket } from '@/lib/engine/Tick';
import { clone } from '@/lib/utils';
import { Text } from '@/components/ui/Text';
import { subscribeGameEnd, subscribeGamePacket, subscribeRematch, subscribeSpectating, waitForUserEvents } from '@/lib/pusher';
import type { RematchMessage } from '@/server/pusher';
import { PageTitle } from '@/components/SiteHead';
import { Client } from '@/components/client/Client';
import { Button } from '@/components/inputs/Button';
import { DeckPicker, DeckProblems } from '@/components/play/DeckPicker';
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
    const [endMessage, setEndMessage] = useState<string | null>(null);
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
            client = useClientStore.getState().clients[data.id]!;
        }

        if (willPlayInit) useGameStore.getState().handleCloudPacket(data.id, data.initPacket!);

        const onPacket = (packet: FightPacket) => useGameStore.getState().handleCloudPacket(data.id, packet);
        if (spectating) return subscribeSpectating(data.id, { onPacket, onEnd: setEndMessage, onRematch });
        const unsubscribe = subscribeGamePacket(data.id, onPacket);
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

    const onBack = () => router.push('/play');

    if (game.isLoading) return <div className={styles.center}><Text size={12}>Getting game data...</Text></div>;
    if (!data) return <div className={styles.center}>
        <Box className={styles.panel}>
            <Text size={12}>{game.error?.message ?? 'Game not found'}</Text>
            <Button className={styles.button} onClick={onBack}><Text size={12}>Back to Play</Text></Button>
        </Box>
    </div>;

    const winner = data.players.find(p => p.id === data.winnerId);
    const message = endMessage ?? (data.endedAt ? (winner ? `${winner.name} won!` : 'The game is over') : null);
    const result = message && <ResultPanel gameId={gameId} message={message} players={data.players} side={data.side} onBack={onBack} />;

    const names = (['player', 'opposing'] as const).map(side => data.players.find(p => p.side === side)?.name ?? '?');
    const title = <PageTitle name={names.join(' vs ')} />;

    if (!data.fight) return <div className={styles.center}>{title}{result}</div>;
    if (!clientReady) return <div className={styles.center}><Text size={12}>Client missing</Text></div>;

    return <div className={styles.game}>
        {title}
        <div className={styles.clientRoot}>
            <Client className={styles.client} id={gameId} debug={debug} deckName={data.deckName} ended={!!message || outOfLives} />
            {spectating && <div className={styles.watching}>
                <Text>Watching {names[0]} vs {names[1]}</Text>
            </div>}
            {result && (showResult || !endMessage
                ? <div className={styles.backdrop}>{result}</div>
                : <div className={styles.blocker} />)}
        </div>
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
            <Button className={styles.primary} onClick={() => offerRematch.mutate({ gameId })} disabled={offerRematch.isPending || rematch.isLoading}>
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
            <AcceptRematch code={offer.code} ruleset={offer.ruleset} lastDeckId={rematch.data?.yourDeckId} />
        </>}
        {!isPlayer && <Text size={12}>If they play again, you&apos;ll follow them to the next game.</Text>}
        <Button className={styles.button} onClick={() => router.push(`/play/replay/${gameId}`)}><Text size={12}>Watch Replay</Text></Button>
        <Button className={styles.button} onClick={onBack}><Text size={12}>Back to Play</Text></Button>
        {error && <Text size={12} className={styles.error}>{error.message}</Text>}
    </Box>;
}

function AcceptRematch({ code, ruleset, lastDeckId }: { code: string; ruleset?: string; lastDeckId?: string | null }) {
    const router = useRouter();
    const decks = useDeckPick(ruleset, lastDeckId);
    const { deckId, problems } = decks;
    const accept = trpc.challenges.accept.useMutation({
        onSuccess: ({ gameId }) => router.push(`/play/game/${gameId}`),
    });

    return <>
        <Text size={12}>Your deck</Text>
        <DeckPicker decks={decks} empty="No decks for these rules" />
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
