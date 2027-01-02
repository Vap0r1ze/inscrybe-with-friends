import { Action, ActionRes, PlayerMessage, isActionInvalid } from './Actions';
import { getActionEvents } from './actionEvents';
import { askPlayer, createAsk } from './asks';
import { aimStrafe, buryDead, claimHaunts, drownStranded, endLife, isLethalNegated, passOverSubmerged, silenceFaced, updateRadiation } from './boardRules';
import { getCardPower, getSigilParams } from './Card';
import { assignCardUids, followCard } from './cardUids';
import { DECK_TYPES } from './Deck';
import { CardContext, copyMarks, createSigilContext, defaultEffects, EffectSignals, EffectTargets, getActiveSigils, getTargets, HookKind, reactsToAirborne, runSigilHook } from './Effects';
import { ErrorType, FightError } from './Errors';
import { Event, eventSettlers, isEventInvalid, translateEvent } from './Events';
import { FIGHT_SIDES, Fight, FightFeatures, FightSide } from './Fight';
import { fillEvent } from './fillEvent';
import { markSeen, updateWatched } from './handSight';
import { FightAdapter, FightHost } from './Host';
import { getOpeningDraws, makeHandFair } from './openingHand';
import { positions } from './utils';
import { rulesets } from '../defs/prints';
import { sigils } from '../defs/sigils';
import type { SigilPos } from '../defs/sigils';
import { clone } from '../utils';

export interface FightTick {
    fight: Fight<FightSide>;
    host: FightHost;
    adapter: FightAdapter;
    settled: Event[];
    queue: Event[];
    logger?: TickLogger;
}

export interface TickLogger {
    error: (message: string) => void;
    warn: (message: string) => void;
    info: (message: string) => void;
    debug: (message: string) => void;
}

export type FightPacket = {
    settled: Event[];
};

export function translatePacket(packet: FightPacket, side: FightSide, forClient = true, hideBoth = false) {
    const events = clone(packet.settled).map(e => translateEvent(e, side, forClient, hideBoth)).filter(e => e != null) as Event[];
    return { settled: events };
}

export async function startGame(tick: FightTick): Promise<FightPacket> {
    tick.queue.push({ type: 'phase', phase: 'pre-turn', side: 'player' });

    for (const side of FIGHT_SIDES) {
        for (const deckType of DECK_TYPES)
            tick.host.decks[side][deckType] = await tick.adapter.initDeck.call(tick, side, deckType);
        if (tick.fight.opts.features.includes(FightFeatures.FairHand)) makeHandFair(tick.host, side);
        tick.queue.push(...getOpeningDraws(tick.fight, side).map(source => ({ type: 'draw' as const, side, source })));
    }
    tick.queue.push({ type: 'phase', phase: 'play' });

    settleEvents(tick);
    return getPacket(tick);
}

export function handleResponse(tick: FightTick, side: FightSide, res: ActionRes): FightPacket {
    if (!tick.host.waitingFor) throw FightError.create(ErrorType.InvalidAction, 'Fight is not waiting for a response');
    if (tick.host.waitingFor.side !== side) throw FightError.create(ErrorType.InvalidAction, 'Fight is not waiting for a response from you');

    const { event, req, sigil, pos, print } = tick.host.waitingFor;
    if (res.type !== req.type) throw FightError.create(ErrorType.InvalidAction, 'Fight is waiting for a different response');
    if (req.type === 'pick' && res.type === 'pick' && !Object.hasOwn(req.targets, res.idx)) throw FightError.create(ErrorType.InvalidAction, 'You cannot pick that space');

    const targets = getTargets(tick.fight, event);
    const stack: Event[] = [{
        type: 'response',
        side,
        req,
        res,
    }];

    const effectCtx = createSigilContext(tick, event, targets, { default: false, event: false, prepend: [] }, stack);
    effectCtx.pos = pos;
    const params = getSigilParams(rulesets[tick.fight.opts.ruleset], print, sigil);
    sigils[sigil].requests![event.type]!.onResponse.call(effectCtx, event as never, res, req, params);

    tick.host.waitingFor = null;
    tick.queue.unshift(...stack);
    settleEvents(tick);

    return getPacket(tick);
}

/** Runs whichever move a player sent. */
export function handleMessage(tick: FightTick, side: FightSide, message: PlayerMessage): FightPacket {
    return message.type === 'action' ? handleAction(tick, side, message.action) : handleResponse(tick, side, message.res);
}

export function handleEvents(tick: FightTick, events: Event[]): FightPacket {
    tick.queue.unshift(...events);
    settleEvents(tick);
    return getPacket(tick);
}

export function handleAction(tick: FightTick, side: FightSide, action: Action): FightPacket {
    if (tick.fight.turn.side !== side) throw FightError.create(ErrorType.InvalidAction, 'You cannot do an action during the opponent\'s turn');
    if (tick.host.waitingFor) throw FightError.create(ErrorType.InvalidAction, 'You must finish choosing first');
    if (isActionInvalid(tick, action)) throw FightError.create(ErrorType.InvalidAction);

    tick.queue.unshift(...getActionEvents(tick, side, action));
    settleEvents(tick);
    return getPacket(tick);
}

function getPacket(tick: FightTick): FightPacket {
    return {
        settled: tick.settled.splice(0, tick.settled.length),
    };
}

const MAX_STACK_SIZE = 1000;
const ENTER_EVENTS: Event['type'][] = ['play', 'move', 'push', 'haunt'];
const NONE: readonly SigilPos[] = [];

function isStillTarget(tick: FightTick, event: Event, [pos, sigil]: SigilPos) {
    const { runAs } = sigils[sigil];
    if (!runAs || runAs === 'global' || reactsToAirborne([pos, sigil])) return true;
    const target = getTargets(tick.fight, event)[runAs];
    return target != null && positions.isSame(target, pos);
}

/** Updates the targets in place, since the effect context already holds this object. */
function updateTargets(targets: EffectTargets, next: EffectTargets) {
    for (const key of Object.keys(targets) as (keyof EffectTargets)[]) delete targets[key];
    Object.assign(targets, next);
}

function runHook(kind: HookKind, ctx: CardContext, event: Event, [pos, sigil]: SigilPos) {
    ctx.pos = pos;
    runSigilHook(kind, ctx, sigil, event, getSigilParams(rulesets[ctx.tick.fight.opts.ruleset], ctx.card?.print, sigil));
}

function runWrites(tick: FightTick, event: Event, writes: SigilPos[], ctx: CardContext, signals: EffectSignals): boolean {
    const originalEvent = { ...event };
    for (const sigilPos of writes) {
        // A write before this one can change who the event targets (Airborne makes an attack direct)
        if (!isStillTarget(tick, event, sigilPos)) continue;
        runHook('preSettleWrite', ctx, event, sigilPos);
        if (signals.event) break;
    }
    updateTargets(ctx.targets, getTargets(tick.fight, event));
    if (signals.event) {
        tick.logger?.debug('Event was cancelled!');
        tick.queue.unshift(...signals.prepend);
        endLife(tick);
        return false;
    }
    if (isEventInvalid(tick, event)) {
        tick.logger?.error(`A write effect made the event invalid! One of these is broken: ${JSON.stringify(writes)}`);
        throw FightError.create(ErrorType.InvalidEvent);
    }
    if (signals.prepend.length) {
        copyMarks(event, originalEvent);
        tick.queue.unshift(...signals.prepend, originalEvent);
        tick.logger?.debug(`Delayed by ${signals.prepend.length} events: ${JSON.stringify(signals.prepend.map(e => e.type))}`);
        return false;
    }
    return true;
}

function applyEvent(tick: FightTick, event: Event) {
    fillEvent(tick, event);
    assignCardUids(tick, event);
    markSeen(tick, event);
    eventSettlers[event.type](tick.fight, event as never);
    tick.settled.push(event);
    updateWatched(tick);
    updateRadiation(tick);
}

function processEvent(tick: FightTick, event: Event) {
    passOverSubmerged(tick, event);

    const targets = getTargets(tick.fight, event);
    const before = getActiveSigils(tick, event, targets, 'before');
    const signals: EffectSignals = { event: false, default: false, prepend: [] };
    const stack: Event[] = [];
    const ctx = createSigilContext(tick, event, targets, signals, stack);

    if (before?.preSettleWrite.length && !runWrites(tick, event, before.preSettleWrite, ctx, signals)) return;

    if (isLethalNegated(tick, event)) {
        tick.logger?.debug('Lethal damage was negated!');
        endLife(tick);
        return;
    }

    if (signals.default) tick.logger?.debug('Default effect was cancelled!');
    else defaultEffects.preSettle[event.type]?.call(tick, event as never);

    for (const sigilPos of before?.preSettleRead ?? NONE) {
        if (isStillTarget(tick, event, sigilPos)) runHook('preSettleRead', ctx, event, sigilPos);
    }

    const asks = (before?.requests ?? NONE).map(sigilPos => createAsk(tick, event, sigilPos));
    if (asks.length && event.type === 'perish') event.power = getCardPower(rulesets[tick.fight.opts.ruleset].prints, tick.fight, event.pos)!;

    applyEvent(tick, event);

    if (!signals.default) defaultEffects.postSettle[event.type]?.call(tick, event as never);

    const after = silenceFaced(getActiveSigils(tick, event, targets, 'after'));
    for (const sigilPos of after?.postSettle ?? NONE) runHook('postSettle', ctx, event, sigilPos);

    asks.push(...(after?.requests ?? NONE).map(sigilPos => createAsk(tick, event, sigilPos)));
    tick.queue.unshift(...asks, ...stack);
    if (ENTER_EVENTS.includes(event.type)) tick.queue.unshift(...claimHaunts(tick));

    drownStranded(tick, event);
    // FIXME: KILL EVENTS TIED TO DEAD CARDS
    if (event.type !== 'perish') buryDead(tick);
    endLife(tick);
}

function settleEvents(tick: FightTick) {
    tick.queue.push(...tick.host.backlog.splice(0, tick.host.backlog.length));

    let iterations = 0;
    assignCardUids(tick, null);
    updateWatched(tick);

    for (let event = tick.queue.shift(); event; event = tick.queue.shift()) {
        if (iterations++ >= MAX_STACK_SIZE)
            throw FightError.create(ErrorType.MaxStackSize);

        tick.logger?.debug(`Processing event: ${JSON.stringify(event)}`);
        if (!followCard(tick, event) || isEventInvalid(tick, event)) {
            tick.logger?.debug('Event was invalid!');
            if ('uid' in event) endLife(tick);
            continue;
        }
        aimStrafe(tick, event);
        if (event.type === 'ask') {
            if (askPlayer(tick, event)) break;
            endLife(tick);
            continue;
        }
        processEvent(tick, event);
    }
}
