import styles from './replay.module.css';
import classNames from 'classnames';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageTitle } from '@/components/SiteHead';
import { Client } from '@/components/client/Client';
import { ReplayContext } from '@/components/client/ReplayContext';
import { Button } from '@/components/inputs/Button';
import { Timeline } from '@/components/replay/Timeline';
import { Box } from '@/components/ui/Box';
import { PixelIcon } from '@/components/ui/PixelIcon';
import { Text } from '@/components/ui/Text';
import { triggerActionSound } from '@/hooks/useAudio';
import { useClientStore } from '@/hooks/useClientStore';
import { useMusic } from '@/hooks/useMusic';
import { translateEvent } from '@/lib/engine/Events';
import { Fight, FightSide } from '@/lib/engine/Fight';
import { Replay, buildReplay, viewFight } from '@/lib/engine/replay';
import { oppositeSide } from '@/lib/engine/utils';
import { RouterOutputs, trpc } from '@/lib/trpc';
import { clone } from '@/lib/utils';

const SPEEDS = [0.5, 1, 2, 4];
/** Milliseconds between moves at 1x, so each one can be read. */
const MOVE_GAP = 350;

type ReplayData = RouterOutputs['game']['replay'];

export default function ReplayPage() {
    useMusic('lobby', { muffled: true });
    const router = useRouter();
    const gameId = typeof router.query.gameId === 'string' ? router.query.gameId : null;
    const { data, error } = trpc.game.replay.useQuery({ gameId: gameId! }, {
        enabled: !!gameId,
        retry: false,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
    });
    const replay = useMemo(() => {
        if (!data) return null;
        try {
            return buildReplay(data.start, data.packets);
        } catch (err) {
            // The engine has changed since some old games were played
            console.error(err);
            return null;
        }
    }, [data]);

    if (error || (data && !replay)) return <div className={styles.center}>
        <Box className={styles.over}>
            <Text size={12}>{error?.message ?? 'This game is too old to replay'}</Text>
            <Button className={styles.overButton} onClick={() => router.push('/play')}><Text size={12}>Back to Play</Text></Button>
        </Box>
    </div>;
    if (!gameId || !data || !replay) return <div className={styles.center}><Text size={12}>Loading replay...</Text></div>;
    return <ReplayPlayer key={gameId} id={`replay:${gameId}`} data={data} replay={replay} />;
}

function ReplayPlayer({ id, data, replay }: { id: string, data: ReplayData, replay: Replay }) {
    const router = useRouter();
    const session = trpc.user.getSession.useQuery(void 0, { refetchOnWindowFocus: false });
    const signedOut = !session.data && !session.isPending;
    /** Moves played so far. */
    const [at, setAt] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speedIdx, setSpeedIdx] = useState(1);
    /** Who is drawn at the bottom. */
    const [below, setBelow] = useState<FightSide>(data.side ?? 'player');
    const [dragging, setDragging] = useState(false);
    const [dismissed, setDismissed] = useState(false);
    /** Whether to go on playing when a drag ends. */
    const resume = useRef(false);
    /** Whether move `at` has been sent to the client, and is playing or just finished. */
    const sent = useRef(false);

    const speed = SPEEDS[speedIdx];
    const total = replay.steps.length;
    const nonce = useClientStore(state => state.clients[id]?.nonce);
    const active = useClientStore(state => !!(state.clients[id]?.animating || state.clients[id]?.queue.length));

    /** Jumps to the board after `i` moves. */
    const show = useCallback((i: number, side = below) => {
        const next = Math.max(0, Math.min(total, i));
        sent.current = false;
        // The client only knows its own hand's type, but keeps and draws both when they are there
        const fight = viewFight(replay.steps[next]?.before ?? replay.end, side) as Fight<'player'>;
        useClientStore.getState().newClient(id, fight, speed);
        setAt(next);
    }, [below, id, replay, speed, total]);

    useEffect(() => {
        show(0);
        return () => useClientStore.getState().deleteClient(id);
    }, [id, replay]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        useClientStore.getState().setClient(id, client => ({ ...client, speed }));
    }, [id, speed]);

    // Play one move, wait for it to finish, then go on to the next
    useEffect(() => {
        if (!playing || active) return;
        if (at >= total) return setPlaying(false);
        const timer = setTimeout(() => {
            if (sent.current) {
                sent.current = false;
                return setAt(at + 1);
            }
            sent.current = true;
            const settled = clone(replay.steps[at].events).map(event => translateEvent(event, below, false));
            // A live game plays these sounds on your click, except the opponent's bell, which comes with its event
            const { type, side } = replay.steps[at];
            if (type && type !== 'response' && type !== 'sacrifice' && (type !== 'bellRing' || side === below)) triggerActionSound(type, Math.min(1, speed));
            useClientStore.getState().addPacket(id, { settled });
        }, sent.current ? MOVE_GAP / speed : 0);
        return () => clearTimeout(timer);
    }, [playing, replay, active, at, total, below, speed, id]);

    const pause = () => {
        setPlaying(false);
        if (sent.current) show(at + 1);
    };
    const toggle = () => {
        if (playing) return pause();
        if (at >= total) show(0);
        setPlaying(true);
    };
    const jump = (i: number) => {
        setPlaying(false);
        show(i);
    };
    const jumpTurn = (dir: 1 | -1) => {
        const starts = [...replay.turns.map(turn => turn.from), total];
        jump(dir > 0 ? starts.find(from => from > at) ?? total : starts.findLast(from => from < at) ?? 0);
    };
    // The end screen comes back whenever you return to the end
    useEffect(() => {
        if (at < total) setDismissed(false);
    }, [at, total]);
    const onScrub = (i: number) => {
        setDragging(true);
        if (playing) resume.current = true;
        setPlaying(false);
        if (i !== at || sent.current) show(i);
    };
    const onScrubEnd = () => {
        setDragging(false);
        if (resume.current) setPlaying(true);
        resume.current = false;
    };
    const swap = () => {
        const next = oppositeSide(below);
        setBelow(next);
        show(at, next);
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLInputElement) return;
            if (e.code === 'Space') toggle();
            else if (e.code === 'ArrowRight') e.shiftKey ? jumpTurn(1) : jump(at + 1);
            else if (e.code === 'ArrowLeft') e.shiftKey ? jumpTurn(-1) : jump(at - 1);
            else return;
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    // Nobody is watching a hidden tab
    useEffect(() => {
        const onVisibility = () => {
            if (document.hidden && playing) pause();
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    });

    const nameOf = (side: FightSide) => data.players.find(player => player.side === side)?.name ?? '?';
    const [topName, bottomName] = [nameOf(oppositeSide(below)), nameOf(below)];
    const view = useMemo(() => ({
        names: { player: bottomName, opposing: topName },
        piles: { player: !!data.start.deckSizes[below], opposing: !!data.start.deckSizes[oppositeSide(below)] },
    }), [topName, bottomName, below, data.start]);

    // While playing, the move on screen; while paused, the one that led here
    const step = replay.steps[playing ? Math.min(at, total - 1) : at - 1];
    const winner = data.players.find(player => player.id === data.winnerId);
    const loser = winner && data.players.find(player => player.id !== winner.id);
    const forfeited = loser && replay.end.players[loser.side].deaths < replay.end.opts.lives;

    if (!nonce) return null;
    return <div className={styles.page}>
        <PageTitle name={`Replay: ${nameOf('player')} vs ${nameOf('opposing')}`} />
        <div className={styles.stage}>
            <ReplayContext.Provider value={view}>
                <Client key={nonce} id={id} className={styles.client} />
            </ReplayContext.Provider>
            {at >= total && !dragging && !dismissed && <div className={styles.backdrop} onClick={() => setDismissed(true)}>
                <div onClick={e => e.stopPropagation()}>
                    <Box className={styles.over}>
                        <Text size={16} fit>{winner ? `${winner.name} won!` : 'Game over'}</Text>
                        {forfeited && <Text size={12}>{loser.name} forfeited</Text>}
                        <Text size={12}>{count(replay.turns.length, 'turn')}, {count(total, 'move')}</Text>
                        {total > 0 && <Button className={classNames(styles.overButton, styles.primary)} onClick={() => {
                            show(0);
                            setPlaying(true);
                        }}><Text size={12}>Watch Again</Text></Button>}
                        <Button className={styles.overButton} onClick={() => setDismissed(true)}><Text size={12}>See Final Board</Text></Button>
                        <Button className={styles.overButton} onClick={() => router.push('/play')}><Text size={12}>{signedOut ? 'Sign In to Play' : 'Back to Play'}</Text></Button>
                    </Box>
                </div>
            </div>}
        </div>
        <div className={styles.bar}>
            <Text className={styles.move}>{step ? `${nameOf(step.side)} ${step.text}` : 'Start of the game'}</Text>
            <Text className={styles.turn}>Turn {step?.turn ?? 1} of {Math.max(1, replay.turns.length)}</Text>
            <div className={styles.controls}>
                <Button title="Previous turn" onClick={() => jumpTurn(-1)}><PixelIcon name="nextTurn" flip /></Button>
                <Button title="Previous move" onClick={() => jump(at - 1)}><PixelIcon name="next" flip /></Button>
                <Button title={playing ? 'Pause' : 'Play'} className={styles.play} onClick={toggle}><PixelIcon name={playing ? 'pause' : 'play'} /></Button>
                <Button title="Next move" onClick={() => jump(at + 1)}><PixelIcon name="next" /></Button>
                <Button title="Next turn" onClick={() => jumpTurn(1)}><PixelIcon name="nextTurn" /></Button>
            </div>
            <div className={styles.timeline}>
                <div className={styles.names}>
                    <Text>{topName}</Text>
                    <Text>{bottomName}</Text>
                </div>
                <div className={styles.track}>
                    <Timeline replay={replay} at={at} below={below} onScrub={onScrub} onScrubEnd={onScrubEnd} />
                </div>
            </div>
            <div className={classNames(styles.controls, styles.options)}>
                <Button title="Speed" className={styles.speed} onClick={() => setSpeedIdx(i => (i + 1) % SPEEDS.length)}><Text>{speed}x</Text></Button>
                <Button title="Swap sides" onClick={swap}><PixelIcon name="swap" /></Button>
            </div>
        </div>
    </div>;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
