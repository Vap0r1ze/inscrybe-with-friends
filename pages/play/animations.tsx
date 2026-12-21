import styles from './animations.module.css';
import classNames from 'classnames';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Client } from '@/components/client/Client';
import { Button } from '@/components/inputs/Button';
import { Select } from '@/components/inputs/Select';
import { Text } from '@/components/ui/Text';
import { useClientStore } from '@/hooks/useClientStore';
import { eventPresentation } from '@/hooks/eventPresentation';
import { useSettingsStore } from '@/hooks/useSettings';
import { Event, eventSettlers } from '@/lib/engine/Events';
import { Fight, FightSide } from '@/lib/engine/Fight';
import { sigilInfos, Sigil } from '@/lib/defs/sigils';
import { clone } from '@/lib/utils';
import { scenarios } from '@/components/sandbox/scenarios';
import { Reel, ScenarioDef, reelFromScenario } from '@/components/sandbox/reels';
import { ExampleQuery, findExample } from '@/components/sandbox/examples';

const ID = 'sandbox';
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
const EVENT_TYPES = Object.keys(eventPresentation).sort() as Event['type'][];

/** The board before each event: `[i]` is the state event `i` starts from, the last is the end. */
function snapshotsOf(reel: Reel) {
    const out: Fight<'player'>[] = [clone(reel.start)];
    let fight = clone(reel.start);
    for (const event of reel.events) {
        eventSettlers[event.type](fight as Fight<FightSide>, clone(event) as never);
        out.push(fight = clone(fight));
    }
    return out;
}

/** One line of an event's fields, like `from: player 1, to: opposing 1, damage: 4`. */
const summary = (event: Event) => {
    const { type: _type, ...data } = event;
    const show = (value: unknown): string => Array.isArray(value) ? value.map(show).join(' ')
        : value && typeof value === 'object' ? ('print' in value ? String(value.print) : JSON.stringify(value))
            : String(value);
    return Object.entries(data).map(([key, value]) => `${key}: ${show(value)}`).join(', ');
};

interface Toggles { reduced: boolean; sound: boolean; hidden: boolean; log: boolean }

export default function AnimationSandbox() {
    const [reel, setReel] = useState<Reel | null>(null);
    const [selected, setSelected] = useState(scenarios[0].id);
    const [cursor, setCursor] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [loop, setLoop] = useState(false);
    const [speedIdx, setSpeedIdx] = useState(3);
    const [toggles, setToggles] = useState<Toggles>({ reduced: false, sound: true, hidden: false, log: false });
    const [error, setError] = useState<string | null>(null);
    const [query, setQuery] = useState<string>('event:shoot');
    const [searching, setSearching] = useState(false);
    const [skip, setSkip] = useState(0);
    const [custom, setCustom] = useState<string | null>(null);
    const baseRef = useRef(0);

    const clientNonce = useClientStore(state => state.clients[ID]?.nonce);
    const settledCount = useClientStore(state => state.clients[ID]?.settled.length ?? 0);
    const animating = useClientStore(state => state.clients[ID]?.animating ?? null);
    const queued = useClientStore(state => state.clients[ID]?.queue.length ?? 0);

    const snapshots = useMemo(() => reel ? snapshotsOf(reel) : [], [reel]);
    const total = reel?.events.length ?? 0;
    const position = baseRef.current + (settledCount ?? 0);

    // While mounted, the page owns the speed and sound settings; put the player's back afterwards.
    useEffect(() => {
        const { animationSpeed, volume } = useSettingsStore.getState();
        return () => void useSettingsStore.setState({ animationSpeed, volume });
    }, []);
    useEffect(() => {
        useSettingsStore.setState({ animationSpeed: SPEEDS[speedIdx] });
    }, [speedIdx]);
    useEffect(() => {
        const { volume } = useSettingsStore.getState();
        useSettingsStore.setState({ volume: { ...volume, sfx: toggles.sound ? 1 : 0 } });
    }, [toggles.sound]);

    /** Shows the board as it was before event `i`, paused. */
    const load = useCallback((i: number, from = snapshots) => {
        if (!from.length) return;
        const at = Math.max(0, Math.min(i, from.length - 1));
        baseRef.current = at;
        useClientStore.getState().newClient(ID, clone(from[at]));
        setCursor(at);
        setPlaying(false);
    }, [snapshots]);

    const send = useCallback((events: Event[]) => {
        useClientStore.getState().addPacket(ID, { settled: clone(events) });
        if (toggles.hidden) setTimeout(() => useClientStore.getState().flush(ID), 0);
    }, [toggles.hidden]);

    const openReel = useCallback((next: Reel) => {
        const snaps = snapshotsOf(next);
        setReel(next);
        setError(null);
        load(0, snaps);
    }, [load]);

    const openScenario = useCallback(async (def: ScenarioDef) => {
        setSelected(def.id);
        try {
            openReel(await reelFromScenario(def));
        } catch (err) {
            setError(`${def.name}: ${err}`);
        }
    }, [openReel]);

    // Open the scenario named in the URL, or the first one.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const def = scenarios.find(s => s.id === params.get('scenario')) ?? scenarios[0];
        openScenario(def).then(() => {
            const event = Number(params.get('event'));
            if (event) setTimeout(() => window.__sandbox?.jump(event), 0);
        });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const pause = useCallback(() => {
        const client = useClientStore.getState().clients[ID];
        if (!client) return;
        useClientStore.getState().setClient(ID, client => ({ ...client, queue: [] }));
        setPlaying(false);
    }, []);

    const play = useCallback(() => {
        if (!reel) return;
        let from = position;
        if (from >= total) {
            load(0);
            from = 0;
        }
        setPlaying(true);
        send(reel.events.slice(from));
    }, [reel, position, total, load, send]);

    const step = useCallback(() => {
        if (!reel || animating) return;
        if (playing) return pause();
        if (position >= total) return load(0);
        send([reel.events[position]]);
    }, [reel, animating, playing, position, total, load, pause, send]);

    // Playback ends when the queue drains: stop, or go round again.
    useEffect(() => {
        if (!playing || animating || queued) return;
        if (position < total) return;
        setPlaying(false);
        if (!loop) return;
        const timer = setTimeout(() => {
            load(0);
            setTimeout(() => window.__sandbox?.play(), 50);
        }, 600);
        return () => clearTimeout(timer);
    }, [playing, animating, queued, position, total, loop, load]);

    const onFind = async (nextSkip: number) => {
        const [kind, value] = query.split(':');
        const q: ExampleQuery = kind === 'event' ? { kind: 'event', type: value as Event['type'] } : { kind: 'sigil', sigil: value as Sigil };
        setSearching(true);
        setSkip(nextSkip);
        try {
            const found = await findExample(q, nextSkip);
            if (found) {
                setSelected(found.id);
                openReel(found);
            } else setError(`No random game in the first 150 produced ${value}.`);
        } finally {
            setSearching(false);
        }
    };

    const onRunCustom = async () => {
        if (custom == null) return;
        try {
            const parsed = JSON.parse(custom) as { board: ScenarioDef['board'], moves: unknown[] };
            await openScenario({
                id: 'custom', name: 'Custom board', action: 'Custom moves', board: parsed.board,
                run: async s => {
                    for (const move of parsed.moves as Record<string, never>[]) {
                        if ('event' in move) await s.run(move.event);
                        else if ('res' in move) await s.respond(move.side ?? 'player', move.res);
                        else await s.act(move.side ?? 'player', move.action);
                    }
                },
            });
            setCustom(null);
        } catch (err) {
            setError(`Custom board: ${err}`);
        }
    };

    const current = animating ? position : null;
    useEffect(() => {
        window.__sandbox = {
            scenarios: scenarios.map(s => s.id),
            open: (id: string) => openScenario(scenarios.find(s => s.id === id)!),
            jump: (i: number) => load(i),
            play,
            step,
            events: () => reel?.events ?? [],
            durations: () => (reel?.events ?? []).map(event => eventPresentation[event.type].duration),
            animating: () => !!useClientStore.getState().clients[ID]?.animating,
            busy: () => {
                const client = useClientStore.getState().clients[ID];
                return !!(client?.animating || client?.queue.length);
            },
        };
    }, [openScenario, load, play, step, reel]);

    const sinceStart = reel ? reel.events.slice(0, position).reduce((t, e) => t + eventPresentation[e.type].duration, 0) : 0;
    const totalTime = reel ? reel.events.reduce((t, e) => t + eventPresentation[e.type].duration, 0) : 0;
    const speed = SPEEDS[speedIdx];
    const toggle = (key: keyof Toggles) => setToggles(t => ({ ...t, [key]: !t[key] }));

    const queryOptions: [string, string][] = [
        ...EVENT_TYPES.map(type => [`event:${type}`, `Event: ${type}`] as [string, string]),
        ...Object.entries(sigilInfos).map(([id, info]) => [`sigil:${id}`, `Sigil: ${info.name}`] as [string, string]),
    ];

    return <div className={styles.page}>
        <div className={styles.header}>
            <Text size={16}>Animation sandbox</Text>
        </div>

        <div className={styles.main}>
            <div className={classNames(styles.panel, styles.scenarios)}>
                <div className={styles.panelHead}><Text size={12}>Scenarios</Text><Text className={styles.panelSub}>Board + one action</Text></div>
                <div className={styles.list}>
                    {scenarios.map(def => (
                        <button key={def.id} className={classNames(styles.row, { [styles.on]: selected === def.id })} onClick={() => openScenario(def)}>
                            <Text>{def.name}</Text>
                        </button>
                    ))}
                </div>
                <div className={styles.panelFoot}>
                    <div><Text className={styles.panelSub}>Find an example in random games</Text></div>
                    <Select options={queryOptions} value={query} onSelect={setQuery} />
                    <div className={styles.buttons}>
                        <Button disabled={searching} onClick={() => onFind(0)}><Text>{searching ? 'Looking…' : 'Find'}</Text></Button>
                        <Button disabled={searching || !reel?.id.startsWith('example')} onClick={() => onFind(skip + 1)}><Text>Next</Text></Button>
                    </div>
                    <Button onClick={() => setCustom(custom == null ? JSON.stringify({
                        board: scenarios.find(s => s.id === selected)?.board ?? scenarios[0].board,
                        moves: [{ side: 'player', action: { type: 'bellRing' } }],
                    }, null, 2) : null)}><Text>Custom board…</Text></Button>
                </div>
            </div>

            <div className={styles.center}>
                <div className={styles.stage}>
                    {clientNonce && <Client key={clientNonce} id={ID} debug={toggles.log} className={styles.client} forceReducedMotion={toggles.reduced} />}
                    <div className={styles.nowPlaying}>
                        <Text>{current != null && reel ? `${reel.events[current]?.type ?? ''}` : position >= total ? 'end' : 'paused'}</Text>
                    </div>
                    <div className={styles.speedTag}><Text>{speed}x</Text></div>
                </div>

                <div className={styles.timeline} aria-hidden>
                    <div className={styles.fill} style={{ width: totalTime ? `${sinceStart / totalTime * 100}%` : position >= total ? '100%' : '0%' }} />
                    {reel?.events.map((event, i) => {
                        const at = reel.events.slice(0, i).reduce((t, e) => t + eventPresentation[e.type].duration, 0);
                        return <div key={i} className={classNames(styles.tick, { [styles.tickOn]: i === current })} style={{ left: `${totalTime ? at / totalTime * 100 : 0}%` }} />;
                    })}
                </div>
                <div className={styles.timelineLabels}>
                    <Text className={styles.muted}>event {Math.min(position + 1, total)} of {total}</Text>
                    <Text className={styles.muted}>{(sinceStart / speed).toFixed(2)}s of {(totalTime / speed).toFixed(2)}s</Text>
                </div>

                <div className={styles.controls}>
                    <Button title="Restart" onClick={() => load(0)}><Text>|&lt;</Text></Button>
                    <Button title="Step back" onClick={() => load(position - 1)}><Text>&lt; Back</Text></Button>
                    <Button onClick={playing ? pause : play}><Text>{playing ? 'Pause' : 'Play'}</Text></Button>
                    <Button onClick={step}><Text>Step &gt;</Text></Button>
                    <Button className={classNames({ [styles.btnOn]: loop })} onClick={() => setLoop(l => !l)}><Text>Loop</Text></Button>
                </div>
                <div className={styles.controls}>
                    <Text className={styles.muted}>Speed</Text>
                    {SPEEDS.map((s, i) => (
                        <Button key={s} className={classNames({ [styles.btnOn]: i === speedIdx })} onClick={() => setSpeedIdx(i)}><Text>{s}x</Text></Button>
                    ))}
                </div>
                <div className={styles.controls}>
                    {([['reduced', 'Reduced motion'], ['sound', 'Sound'], ['hidden', 'Pretend tab is hidden'], ['log', 'Event log panel']] as const).map(([key, label]) => (
                        <Button key={key} className={classNames({ [styles.btnOn]: toggles[key] })} onClick={() => toggle(key)}>
                            <Text>{toggles[key] ? '[x]' : '[ ]'} {label}</Text>
                        </Button>
                    ))}
                </div>
                {error && <div className={styles.error}><Text>{error}</Text></div>}
            </div>

            <div className={classNames(styles.panel, styles.events)}>
                <div className={styles.panelHead}><Text size={12}>Events</Text><Text className={styles.panelSub}>{reel?.source ?? ''}</Text></div>
                <div className={styles.list}>
                    {reel?.events.map((event, i) => (
                        <button key={i} className={classNames(styles.row, styles.eventRow, {
                            [styles.on]: i === current,
                            [styles.done]: i < position && i !== current,
                        })} onClick={() => load(i)}>
                            <span className={styles.eventHead}>
                                <Text>{event.type}</Text>
                                <Text>{eventPresentation[event.type].duration}s{eventPresentation[event.type].quiet ? ' q' : ''}</Text>
                            </span>
                            <Text className={styles.eventDetail}>{summary(event)}</Text>
                        </button>
                    ))}
                </div>
            </div>
        </div>

        <Filmstrip reel={reel} index={current ?? Math.min(position, Math.max(0, total - 1))} />

        {custom != null && <div className={styles.modalBackdrop} onClick={() => setCustom(null)}>
            <div className={classNames(styles.panel, styles.modal)} onClick={e => e.stopPropagation()}>
                <div className={styles.panelHead}><Text size={12}>Custom board</Text><Text className={styles.panelSub}>board: scenario() options (field, hands, decks, bones, energy, turn, phase). moves: {'{ side, action }'}, {'{ side, res }'} or {'{ event }'}.</Text></div>
                <textarea className={styles.json} value={custom} onChange={e => setCustom(e.target.value)} spellCheck={false} />
                <div className={styles.buttons}>
                    <Button onClick={onRunCustom}><Text>Run</Text></Button>
                    <Button onClick={() => setCustom(null)}><Text>Cancel</Text></Button>
                </div>
            </div>
        </div>}
    </div>;
}

const FRAMES = [0, 25, 50, 75, 100];

/** Frames the Playwright filmstrip script saved for this event, if it has been run. */
function Filmstrip({ reel, index }: { reel: Reel | null, index: number }) {
    const event = reel?.events[index];
    const [missing, setMissing] = useState(false);
    useEffect(() => setMissing(false), [reel, index]);
    const isScenario = !!reel && scenarios.some(s => s.id === reel.id);
    const command = `pnpm tsx scripts/animation-filmstrip.mts ${reel?.id ?? ''}`;

    return <div className={styles.filmstrip}>
        <div className={styles.header}>
            <Text size={12}>Filmstrip</Text>
            <Text className={styles.muted}>{event ? `${event.type} at 0, 25, 50, 75 and 100%` : ''}</Text>
            <span className={styles.grow} />
            <Button onClick={() => navigator.clipboard?.writeText(command)}><Text>Copy test command</Text></Button>
        </div>
        {!isScenario ? <Text className={styles.muted}>Filmstrips are saved for hand-written scenarios only.</Text>
            : missing || !event ? <Text className={styles.muted}>No frames saved for this event yet. Run: {command}</Text>
                : <div className={styles.frames}>
                    {FRAMES.map(pct => (
                        <figure key={pct} className={styles.frame}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/sandbox-shots/${reel!.id}/${index}-${pct}.png?${Date.now() >> 12}`} alt={`${event.type} at ${pct}%`} onError={() => setMissing(true)} />
                            <figcaption><Text className={styles.muted}>{pct}%</Text></figcaption>
                        </figure>
                    ))}
                </div>}
    </div>;
}

declare global {
    interface Window {
        __sandbox?: {
            scenarios: string[];
            open(id: string): Promise<void>;
            jump(i: number): void;
            play(): void;
            step(): void;
            events(): Event[];
            durations(): number[];
            animating(): boolean;
            busy(): boolean;
        };
    }
}
