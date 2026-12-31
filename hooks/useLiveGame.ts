import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { createFight } from '@/lib/engine/Fight';
import { subscribeGameEnd, subscribeGamePacket, subscribeRematch, subscribeSpectating, waitForUserEvents } from '@/lib/pusher';
import { RouterOutputs, trpc } from '@/lib/trpc';
import { clone } from '@/lib/utils';
import type { GameEndMessage, NumberedPacket, RematchMessage } from '@/server/pusher';
import { useClientStore } from './useClientStore';
import { useGameStore } from './useGameStore';

type LiveGame = Extract<RouterOutputs['game']['get'], { updates: number }>;

function openClient(data: LiveGame, playsOpening: boolean) {
    const store = useClientStore.getState();
    if (!store.clients[data.id]) {
        const fightData = clone(data.fight);
        const fight = playsOpening ? createFight(fightData.opts, ['player'], fightData.decks) : fightData;
        store.newClient(data.id, fight);
        store.setClient(data.id, client => ({ ...client, received: playsOpening ? 0 : data.updates }));
    }

    const opponentName = data.side && data.players.find(p => p.side !== data.side)?.name;
    if (opponentName) store.setClient(data.id, client => ({ ...client, opponent: { name: opponentName } }));
}

export function useLiveGame(gameId: string) {
    const router = useRouter();
    const game = trpc.game.get.useQuery({ gameId, includeInitPacket: true }, {
        refetchOnMount: true,
        refetchOnWindowFocus: false,
    });
    const data = game.data;

    const clientReady = useClientStore(state => !!state.clients[gameId]) && !game.isError;
    const [sentEnd, setSentEnd] = useState<GameEndMessage | null>(null);
    const missedEnd = useClientStore(state => state.clients[gameId]?.endMessage);
    const takeBotTurn = trpc.bots.takeTurn.useMutation({ retry: 3 });
    const rematchUtils = trpc.useUtils().challenges.getRematch;

    const onRematch = (message: RematchMessage) => {
        if (message.newGameId) router.push(`/play/game/${message.newGameId}`);
        else rematchUtils.invalidate({ gameId });
    };

    useEffect(() => {
        if (!data?.fight) return;

        const spectating = !data.side;
        const cloudGame = useGameStore.getState().getCloudGame(data.id, true);
        if (spectating) useGameStore.getState().setCloudGame(data.id, old => ({ ...old, spectating: true }));
        const playsOpening = !!data.initPacket && !cloudGame.playedInit;
        openClient(data, playsOpening);

        const onPacket = (packet: NumberedPacket) => useGameStore.getState().receiveCloudPacket(data.id, packet);
        const catchUp = () => void useGameStore.getState().catchUp(data.id);
        const received = useClientStore.getState().clients[data.id]?.received ?? 0;
        if (playsOpening) onPacket({ n: 1, packet: data.initPacket! });
        // Moves were made while this page was closed
        else if (received < data.updates) catchUp();

        if (spectating) return subscribeSpectating(data.id, { onPacket, onConnect: catchUp, onEnd: setSentEnd, onRematch });
        const unsubscribe = subscribeGamePacket(data.id, onPacket, catchUp);
        // Only now, or its moves could be missed
        if (data.vsBot) waitForUserEvents().then(() => takeBotTurn.mutate({ gameId: data.id }));
        return unsubscribe;
    }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!data?.side) return;
        const unsubEnd = subscribeGameEnd(gameId, setSentEnd);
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

    return { data, error: game.error, isLoading: game.isLoading, clientReady, endMessage: sentEnd?.message ?? missedEnd ?? null, forfeitedBy: sentEnd?.forfeitedBy };
}
