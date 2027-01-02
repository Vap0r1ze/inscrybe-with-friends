import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Event, translateEvent } from '@/lib/engine/Events';
import { translateFight } from '@/lib/engine/Fight';
import { clone } from '@/lib/utils';
import { scenario, ScenarioOpts } from './harness';

// The store plays sounds and can send messages; neither exists outside a browser.
vi.mock('@/hooks/useAudio', () => ({ triggerEventSound: vi.fn(), triggerActionSound: vi.fn(), triggerSound: vi.fn() }));
vi.mock('@/hooks/useGameStore', () => ({ useGameStore: { getState: () => ({}) } }));

const { getNextAsker, useClientStore } = await import('@/hooks/useClientStore');
const { eventPresentation, nextBatch } = await import('@/hooks/eventPresentation');
const { useSettingsStore } = await import('@/hooks/useSettings');

const ID = 'test';
let hidden = false;

beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { get hidden() { return hidden; } });
    useSettingsStore.setState({ animationSpeed: 1 });
});
afterEach(() => {
    useClientStore.getState().deleteClient(ID);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const BOARD: ScenarioOpts = {
    field: { player: ['squirrel', 'grizzly', 'salmon', null], opposing: [null, 'sparrow', 'bullfrog', null] },
    turn: 'player',
    phase: 'play',
};

/** A client looking at a fresh scenario, with its UI open. */
async function setup(opts = BOARD, open = true) {
    const s = scenario(opts);
    // Scenario cards get their uids at the first settle; the real client starts from a settled fight too.
    await s.run();
    const store = useClientStore.getState();
    store.newClient(ID, translateFight(clone(s.fight), 'player'));
    if (open) store.onUIOpen(ID);
    const client = () => useClientStore.getState().clients[ID]!;
    const send = (events: Event[]) => {
        const settled = events.map(e => translateEvent(e, 'player')).filter(e => e != null);
        store.addPacket(ID, { settled } as never);
        return settled;
    };
    return { s, client, send };
}

function expectSameView(fight: ReturnType<typeof translateFight>, truth: ReturnType<typeof translateFight>) {
    expect(fight.field).toEqual(truth.field);
    expect(fight.hands.player).toEqual(truth.hands.player);
    expect(fight.players).toEqual(truth.players);
    expect(fight.turn).toEqual(truth.turn);
}

describe('client event queue', () => {
    it('ends up with the same board as the host once the queue drains', async () => {
        const { s, client, send } = await setup();
        const sent = send(await s.act('player', { type: 'bellRing' }));
        await vi.runAllTimersAsync();

        expect(client().queue).toEqual([]);
        expect(client().animating).toBeNull();
        expect(client().settled).toEqual(sent);
        expectSameView(client().fight, translateFight(s.fight, 'player'));
    });

    it('settles several changes to the same card at once', async () => {
        const { client, send } = await setup(BOARD, false);
        const before = client().fight.field.player[1]!;
        const changes: Event[] = [
            { type: 'stats', pos: ['player', 1], power: 2, health: before.state.health + 1 },
            { type: 'heal', pos: ['player', 1], amount: 2 },
            { type: 'move', from: ['player', 1], to: ['player', 3], turnAround: true },
            { type: 'flip', pos: ['player', 3] },
        ];
        send(changes);
        useClientStore.getState().onUIOpen(ID);
        await vi.runAllTimersAsync();

        const { player } = client().fight.field;
        expect(player[1]).toBeNull();
        expect(player[3]).toEqual({ ...before, state: { ...before.state, power: 2, health: before.state.health + 3, bonusHealth: 1, backward: true, flipped: true } });
    });

    it('remembers the health a card had before a strike or shot', async () => {
        const { client, send } = await setup();
        const health = client().fight.field.player[1]!.state.health;
        send([
            { type: 'attack', from: ['opposing', 1], to: ['player', 1], damage: 1 },
            { type: 'shoot', from: ['opposing', 1], to: ['player', 1], damage: 99 },
            { type: 'attack', from: ['opposing', 1], to: ['player', 1], damage: 1, direct: true },
        ]);
        const seen: (number | undefined)[] = [];
        const unsubscribe = useClientStore.subscribe((state, prev) => {
            const animating = state.clients[ID]?.animating;
            if (animating && animating !== prev.clients[ID]?.animating) seen.push(animating.healthBefore);
        });
        await vi.runAllTimersAsync();
        unsubscribe();

        expect(seen).toEqual([health, health - 1, undefined]);
        expect(client().fight.field.player[1]!.state.health).toBe(0);
    });

    it('plays loud events one at a time and quiet events together', async () => {
        const { s, client, send } = await setup();
        send(await s.act('player', { type: 'bellRing' }));

        const steps: Event['type'][][] = [];
        const unsubscribe = useClientStore.subscribe((state, prev) => {
            const animating = state.clients[ID]?.animating;
            if (animating && animating !== prev.clients[ID]?.animating) steps.push(animating.events.map(e => e.type));
        });
        await vi.runAllTimersAsync();
        unsubscribe();

        for (const step of steps) {
            const loud = step.filter(type => !eventPresentation[type].quiet);
            if (loud.length) expect(step).toHaveLength(1);
        }
        expect(steps.flat()).toEqual(client().settled.map(e => e.type));
        // The opening phase change and trigger are quiet, so they share a step.
        expect(steps[0].length).toBeGreaterThan(1);
    });

    it('waits on each step for its duration divided by the speed setting', async () => {
        const { s, client, send } = await setup();
        useSettingsStore.setState({ animationSpeed: 2 });
        send(await s.act('player', { type: 'bellRing' }));
        await vi.advanceTimersByTimeAsync(0);

        // Walk to the first attack, then check it ends after half of its base duration.
        while (client().animating?.event.type !== 'attack') await vi.advanceTimersByTimeAsync(1);
        const attack = client().animating!;
        await vi.advanceTimersByTimeAsync(eventPresentation.attack.duration * 1000 / 2 - 2);
        expect(client().animating).toBe(attack);
        await vi.advanceTimersByTimeAsync(2);
        expect(client().animating).not.toBe(attack);
    });

    it('applies everything at once while the tab is hidden', async () => {
        const { s, client, send } = await setup();
        send(await s.act('player', { type: 'bellRing' }));
        await vi.advanceTimersByTimeAsync(0);
        expect(client().animating).toBeTruthy();

        hidden = true;
        useClientStore.getState().flush(ID);

        expect(client().queue).toEqual([]);
        expect(client().animating).toBeNull();
        expectSameView(client().fight, translateFight(s.fight, 'player'));

        // Packets that arrive while hidden skip the animations too.
        send(await s.run({ type: 'perish', pos: ['player', 0], cause: 'sac' }));
        await vi.advanceTimersByTimeAsync(0);
        expect(client().queue).toEqual([]);
        expect(client().animating).toBeNull();
        expectSameView(client().fight, translateFight(s.fight, 'player'));
    });

    it('holds the queue while no board is open, then plays it', async () => {
        const { s, client, send } = await setup(BOARD, false);
        send(await s.act('player', { type: 'bellRing' }));
        await vi.runAllTimersAsync();
        expect(client().queue.length).toBeGreaterThan(0);
        expect(client().animating).toBeFalsy();

        useClientStore.getState().onUIOpen(ID);
        await vi.runAllTimersAsync();
        expect(client().queue).toEqual([]);
        expectSameView(client().fight, translateFight(s.fight, 'player'));
    });
});

describe('pauses between moves', () => {
    const PAUSE = 0.25;
    const DRAW = eventPresentation.draw.duration * 1000;
    const draw: Event = { type: 'draw', side: 'opposing', source: 'main' } as Event;
    const theirTurn: ScenarioOpts = { ...BOARD, turn: 'opposing' };
    const add = (event: Event, opts: { pause?: number, skipOnYourTurn?: boolean }) =>
        useClientStore.getState().addPacket(ID, { settled: [event] }, opts);

    /** Sends two moves at once and returns how long after the first one ends the second starts. */
    async function gapBetween(turn: ScenarioOpts, opts: { pause?: number, skipOnYourTurn?: boolean }, speed = 1) {
        const { client } = await setup(turn);
        useSettingsStore.setState({ animationSpeed: speed });
        const start = Date.now();
        add(draw, opts);
        add(draw, opts);
        let second = 0;
        while (!second) {
            await vi.advanceTimersByTimeAsync(1);
            if (client().settled.length === 1 && client().animating) second = Date.now() - start;
            if (Date.now() - start > 5000) throw new Error('The second move never played');
        }
        await vi.runAllTimersAsync();
        expect(client().settled).toHaveLength(2);
        expect(client().upcoming).toEqual([]);
        return second - DRAW / speed;
    }
    const near = (ms: number, target: number) => expect(Math.abs(ms - target)).toBeLessThanOrEqual(2);

    it('rests between the opponent\'s moves', async () => {
        near(await gapBetween(theirTurn, { pause: PAUSE, skipOnYourTurn: true }), 250);
    });
    it('scales the rest with the speed setting', async () => {
        near(await gapBetween(theirTurn, { pause: PAUSE }, 2), 125);
    });
    it('doesn\'t hold back your own moves', async () => {
        near(await gapBetween(BOARD, { pause: PAUSE, skipOnYourTurn: true }), 0);
    });
    it('rests on both turns for watchers', async () => {
        near(await gapBetween(BOARD, { pause: PAUSE }), 250);
    });

    it('plays a move that comes after a quiet spell right away', async () => {
        const { client } = await setup(theirTurn);
        add(draw, { pause: PAUSE });
        await vi.advanceTimersByTimeAsync(5000);
        add(draw, { pause: PAUSE });
        await vi.advanceTimersByTimeAsync(1);
        expect(client().animating).toBeTruthy();
    });

    it('applies held moves too when the tab is hidden mid-rest', async () => {
        const { client } = await setup(theirTurn);
        add(draw, { pause: PAUSE });
        add(draw, { pause: PAUSE });
        await vi.advanceTimersByTimeAsync(DRAW + 100);
        expect(client().animating).toBeNull();
        expect(client().upcoming).toHaveLength(1);
        hidden = true;
        useClientStore.getState().flush(ID);
        expect(client().upcoming).toEqual([]);
        expect(client().settled).toHaveLength(2);
        await vi.runAllTimersAsync();
        expect(client().settled).toHaveLength(2);
    });
});

describe('the next prompt', () => {
    const ask = (side: 'player' | 'opposing'): Event => ({ type: 'request', side, req: { type: 'pick', overlay: 'target', targets: [] }, by: { sigil: 'hopper', pos: ['field', ['player', 0]] } });
    const other: Event = { type: 'bones', side: 'player', amount: 1 };

    it('is found behind other events, and in moves still waiting', () => {
        expect(getNextAsker({ queue: [other, ask('player')], upcoming: [] })?.sigil).toBe('hopper');
        expect(getNextAsker({ queue: [other], upcoming: [{ events: [ask('player')], pause: 0, skipOnYourTurn: false }] })?.sigil).toBe('hopper');
    });

    it('leaves out the opponent\'s, and is nothing when none is coming', () => {
        expect(getNextAsker({ queue: [ask('opposing'), other], upcoming: [] })).toBeNull();
    });
});

describe('event presentation', () => {
    it('only groups quiet events', () => {
        const quiet: Event = { type: 'bones', side: 'player', amount: 1 };
        const loud: Event = { type: 'perish', pos: ['player', 0], cause: 'attack' };
        expect(nextBatch([quiet, quiet, loud, quiet])).toEqual([quiet, quiet]);
        expect(nextBatch([loud, quiet])).toEqual([loud]);
        expect(nextBatch([])).toEqual([]);
    });

    it('gives every event that changes a card on the board something that draws it', () => {
        const fieldEvents: Event['type'][] = ['play', 'perish', 'move', 'push', 'transform', 'attack', 'shoot', 'flip'];
        for (const type of fieldEvents) expect(eventPresentation[type].shownBy, type).not.toBeNull();
    });

    it('lists the events nothing draws yet, so a new one is a deliberate choice', () => {
        const undrawn = Object.entries(eventPresentation).filter(([, p]) => p.shownBy === null).map(([type]) => type).sort();
        expect(undrawn).toEqual(['activate', 'ask', 'count', 'heal', 'irradiate', 'mustPlay', 'phase', 'stats', 'triggerAttack']);
    });

    it('keeps every event that holds the queue for more than a moment loud', () => {
        for (const [type, p] of Object.entries(eventPresentation)) {
            if (p.quiet) expect(p.duration, type).toBeLessThanOrEqual(0.1);
        }
    });
});
