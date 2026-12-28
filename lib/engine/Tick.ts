import { Action, ActionRes, PlayerMessage, isActionInvalid } from './Actions';
import { Card, getCardPower, getSigilParams, initCardFromPrint } from './Card';
import { getBloods, getMoxes, getRoomOnSac } from './field';
import { Event, eventSettlers, isEventInvalid, translateEvent } from './Events';
import { FIGHT_SIDES, Fight, FightFeatures, FightSide } from './Fight';
import { rulesets } from '../defs/prints';
import { sigils } from '../defs/sigils';
import { getActiveSigils, createSigilContext, defaultEffects, getTargets, EffectSignals, EffectTargets, copyMarks, runSigilHook, reactsToAirborne } from './Effects';
import type { SigilPos } from '../defs/sigils';
import { ErrorType, FightError } from './Errors';
import { clone } from '../utils';
import { FightAdapter, FightHost } from './Host';
import { DECK_TYPES } from './Deck';
import { makeHandFair } from './openingHand';
import { cardCanPush, positions } from './utils';
import { MOX_TYPES } from './constants';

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
        const handSize = tick.fight.opts.startingHand;
        for (const deckType of DECK_TYPES)
            tick.host.decks[side][deckType] = await tick.adapter.initDeck.call(tick, side, deckType);
        if (tick.fight.opts.features.includes(FightFeatures.FairHand)) makeHandFair(tick.host, side);
        tick.queue.push(
            { type: 'draw', side, source: 'side' },
            ...Array.from({ length: handSize }, () => ({ type: 'draw', side, source: 'main' } as const)),
        );
    }
    tick.queue.push({ type: 'phase', phase: 'play' });

    settleEvents(tick);
    return getPacket(tick);
}

export function handleResponse(tick: FightTick, side: FightSide, res: ActionRes): FightPacket {
    if (!tick.host.waitingFor) throw FightError.create(ErrorType.InvalidAction, 'Fight is not waiting for a response');
    if (tick.host.waitingFor.side !== side) throw FightError.create(ErrorType.InvalidAction, 'Fight is not waiting for a response from you');

    const { event, req, sigil } = tick.host.waitingFor;
    if (res.type !== req.type) throw FightError.create(ErrorType.InvalidAction, 'Fight is waiting for a different response');
    if (res.type === 'snipe' && !isLane(tick.fight, res.lane)) throw FightError.create(ErrorType.InvalidAction, 'You cannot strike a space that is not on the board');

    const targets = getTargets(tick.fight, event);
    const stack: Event[] = [{
        type: 'response',
        side,
        req,
        res,
    }];

    const effectCtx = createSigilContext(tick, event, targets, { default: false, event: false, prepend: [] }, stack);
    sigils[sigil].requests![event.type]!.onResponse.call(effectCtx, event as never, res, req);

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

/** Lanes come straight from players, so they can be any number. */
function isLane(fight: Fight, lane: number) {
    return Number.isInteger(lane) && lane >= 0 && lane < fight.opts.lanes;
}

export function handleAction(tick: FightTick, side: FightSide, action: Action): FightPacket {
    if (tick.fight.turn.side !== side) throw FightError.create(ErrorType.InvalidAction, 'You cannot do an action during the opponent\'s turn');
    if (tick.host.waitingFor) throw FightError.create(ErrorType.InvalidAction, 'You must finish choosing first');
    if (isActionInvalid(tick, action)) throw FightError.create(ErrorType.InvalidAction);

    const stack: Event[] = [];
    const { prints } = rulesets[tick.fight.opts.ruleset];

    switch (action.type) {
        case 'draw': {
            // const topIdx = tick.host.decks[side][action.deck].pop();
            // if (topIdx == null) throw FightError.create(ErrorType.InvalidAction, 'You cannot draw from an empty deck');
            // const printId = tick.fight.decks[side][action.deck][topIdx];
            // const card = initCardFromPrint(prints, printId);
            if (tick.host.decks[side][action.deck].length === 0) throw FightError.create(ErrorType.InvalidAction, 'You cannot draw from an empty deck');
            stack.push({ type: 'draw', side, source: action.deck });
            stack.push({ type: 'phase', phase: 'play' });
            break;
        }
        case 'play': {
            const card = tick.fight.hands[side][action.card];
            if (card == null) throw FightError.create(ErrorType.InvalidAction, 'You cannot play a card that is not in your hand');
            const print = prints[card.print];
            if (tick.fight.mustPlay[side] != null && tick.fight.mustPlay[side] !== action.card) {
                const mustPlay = prints[tick.fight.hands[side][tick.fight.mustPlay[side]!].print];
                throw FightError.create(ErrorType.InvalidAction, `You must play your ${mustPlay.name}`);
            } if (tick.fight.mustPlay[side] === action.card) {
                // Skips other checks
            } else if (print.cost?.type === 'blood') {
                const { amount } = print.cost;
                const createSacError = () => FightError.create(ErrorType.InsufficientResources, `Requires ${amount} sacrifices`);
                if (action.sacs == null) throw createSacError();

                if (new Set(action.sacs).size !== action.sacs.length)
                    throw FightError.create(ErrorType.InsufficientResources, 'Cannot sacrifice the same card twice');
                const sacs = action.sacs.map(sac => tick.fight.field[side][sac]);
                if (sacs.some(sac => sac == null))
                    throw FightError.create(ErrorType.InsufficientResources, 'Cannot sacrifice a card that is not on the field');
                if (sacs.some(sac => prints[sac!.print].noSac))
                    throw FightError.create(ErrorType.InsufficientResources, 'This card cannot be sacrificed');

                const sacBloods = sacs.map(sac => getBloods(prints, [sac]));
                const sacsAmount = sacBloods.reduce((a, b) => a + b, 0);
                if (sacsAmount < amount) throw createSacError();
                // Picking stops once the cost is covered, so some card has to be the one that covered it.
                // A Squirrel then a Black Goat is fine for 2 blood, though the Goat alone would do.
                if (sacsAmount - Math.max(...sacBloods) >= amount)
                    throw FightError.create(ErrorType.InvalidAction, 'You cannot sacrifice more than the required amount');
                if (getRoomOnSac(tick.fight.field[side], sacs) === 0)
                    throw FightError.create(ErrorType.InvalidAction, 'There would be no space left to play this card');

                // Comes first, so the card's index in the hand stays right even if one of the deaths changes the hand
                stack.push({ type: 'mustPlay', side, card: action.card });
                for (const lane of action.sacs) stack.push({ type: 'perish', pos: [side, lane], cause: 'sac' });
                break;
            } else if (print.cost?.type === 'bone') {
                if (tick.fight.players[side].bones < print.cost.amount)
                    throw FightError.create(ErrorType.InsufficientResources, `Requires ${print.cost.amount} bone(s)`);

                stack.push({ type: 'bones', side, amount: -print.cost.amount });
            } else if (print.cost?.type === 'energy') {
                if (tick.fight.players[side].energy[0] < print.cost.amount)
                    throw FightError.create(ErrorType.InsufficientResources, `Requires ${print.cost.amount} energy`);

                stack.push({ type: 'energySpend', side, amount: print.cost.amount });
            } else if (print.cost?.type === 'mox') {
                const needs = print.cost.needs;
                // TODO: better error message
                if ((getMoxes(tick.fight.field[side]) & needs) !== needs) {
                    const needsDisplay = Object.entries(MOX_TYPES)
                        .filter(([name, gem]) => needs & gem)
                        .map(([name, gem]) => name)
                        .join(' + ');
                    throw FightError.create(ErrorType.InsufficientResources, `Requires ${needsDisplay} gem(s)`);
                }
            }

            if (!isLane(tick.fight, action.lane)) throw FightError.create(ErrorType.InvalidAction, 'You cannot play a card off the board');
            if (tick.fight.field[side][action.lane] != null) throw FightError.create(ErrorType.InvalidAction, 'You cannot play a card on a taken space');
            stack.push({ type: 'play', card, pos: [side, action.lane], fromHand: [side, action.card] });
            break;
        }
        case 'hammer': {
            const { hammersPerTurn } = tick.fight.opts;
            if (hammersPerTurn !== -1 && tick.fight.players[side].turnHammers >= hammersPerTurn)
                throw FightError.create(ErrorType.InvalidAction, `You cannot hammer more than ${hammersPerTurn} time(s) per turn`);
            if (tick.fight.mustPlay[side] != null) throw FightError.create(ErrorType.InvalidAction, 'You must play your card');
            const card = tick.fight.field[side][action.lane];
            if (card == null) throw FightError.create(ErrorType.InvalidAction, 'You cannot hammer a lane that is empty');
            stack.push({ type: 'perish', pos: [side, action.lane], cause: 'hammer' });
            break;
        }
        case 'bellRing': {
            const mustPlay = tick.fight.mustPlay[side];
            if (mustPlay != null && tick.fight.field[side].includes(null))
                throw FightError.create(ErrorType.InvalidAction, `You must play your ${prints[tick.fight.hands[side][mustPlay].print].name}`);
            stack.push({ type: 'phase', phase: 'pre-attack' });
            break;
        }
        case 'activate': {
            const card = tick.fight.field[side][action.lane];
            if (card == null) throw FightError.create(ErrorType.InvalidAction, 'You cannot activate a lane that is empty');
            if (!card.state.sigils.includes(action.sigil))
                throw FightError.create(ErrorType.InvalidAction, 'This card does not have that sigil');
            stack.push({ type: 'activate', pos: [side, action.lane] });
            break;
        }
    }

    tick.queue.unshift(...stack);
    settleEvents(tick);
    return getPacket(tick);
}

function getPacket(tick: FightTick): FightPacket {
    return {
        settled: tick.settled.splice(0, tick.settled.length),
    };
}

function fillEvent(tick: FightTick, event: Event) {
    const { prints } = rulesets[tick.fight.opts.ruleset];
    if (event.type === 'draw' && !event.card) {
        if (!event.source) throw FightError.create(ErrorType.InvalidEvent, 'Draw event missing source');
        const idx = event.idx ?? tick.host.decks[event.side][event.source].at(-1);
        if (idx == null) throw FightError.create(ErrorType.InvalidEvent, 'Server tried to draw from an empty deck');
        if (!tick.host.decks[event.side][event.source].includes(idx))
            throw FightError.create(ErrorType.InvalidEvent, 'Server tried to draw a card not in the deck');

        tick.host.decks[event.side][event.source].splice(tick.host.decks[event.side][event.source].indexOf(idx), 1);
        const printId = tick.fight.decks[event.side][event.source][idx];
        const card = initCardFromPrint(prints, printId);
        event.card = card;
    } else if (event.type === 'attack') {
        event.damage ??= getCardPower(prints, tick.fight, event.from)!;
    } else if (event.type === 'move') {
        const [toSide, toLane] = event.to;
        if (tick.fight.field[toSide][toLane] != null) event.failed = true;
        if (toLane < 0 || toLane >= tick.fight.opts.lanes) event.failed = true;
    } else if (event.type === 'push') {
        const [side, lane] = event.from;
        if (!cardCanPush(lane, event.dx, tick.fight.field[side])) event.failed = true;
    }
}

/** Give the card a fresh uid unless it has one that no other field card is using. */
function withUid(tick: FightTick, card: Card, allowTaken = false): Card {
    const taken = !allowTaken && card.uid != null
        && FIGHT_SIDES.some(side => tick.fight.field[side].some(other => other?.uid === card.uid));
    if (card.uid != null && !taken) return card;
    tick.host.nextUid ??= 0;
    return { ...card, uid: tick.host.nextUid++ };
}

/**
 * Give every card that enters the field or a hand a `uid`, so clients can follow it between lanes.
 * Cards already in play from games saved before uids existed get one too.
 */
function assignCardUids(tick: FightTick, event: Event | null) {
    if (event == null) {
        for (const side of FIGHT_SIDES) {
            for (const cards of [tick.fight.field[side], tick.fight.hands[side] ?? []]) {
                for (let i = 0; i < cards.length; i++) {
                    const card = cards[i];
                    if (card) cards[i] = withUid(tick, card, true);
                }
            }
        }
        return;
    }
    if (event.type === 'transform') {
        // the creature changes in place, so it keeps its uid
        const [side, lane] = event.pos;
        const replaced = tick.fight.field[side][lane]?.uid;
        if (event.card.uid == null && replaced != null) event.card = { ...event.card, uid: replaced };
        else event.card = withUid(tick, event.card);
    } else if (event.type === 'play') {
        // Uids count up, so a hand card's own uid would tell the opponent when it was drawn
        if (event.fromHand) event.card = { ...event.card, uid: undefined };
        event.card = withUid(tick, event.card);
    } else if (event.type === 'draw' && event.card) {
        event.card = withUid(tick, event.card, true);
    }
}

const MAX_STACK_SIZE = 1000;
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

function settleEvents(tick: FightTick) {
    const backlog = tick.host.backlog.splice(0, tick.host.backlog.length);
    if (backlog) tick.queue.push(...backlog);

    const ruleset = rulesets[tick.fight.opts.ruleset];
    let iterations = 0;
    assignCardUids(tick, null);

    for (let event = tick.queue.shift(); event; event = tick.queue.shift()) {
        if (iterations++ >= MAX_STACK_SIZE)
            throw FightError.create(ErrorType.MaxStackSize);

        tick.logger?.debug(`Processing event: ${JSON.stringify(event)}`);
        if (isEventInvalid(tick, event)) {
            tick.logger?.debug('Event was invalid!');
            continue;
        };

        // Normal attacks pass over a submerged card, so none of the effects of striking it should run
        if (event.type === 'attack' && !event.hitsSubmerged && tick.fight.field[event.to[0]][event.to[1]]?.state.flipped) event.direct = true;

        const targets = getTargets(tick.fight, event);

        const preSettleSigils = getActiveSigils(tick, event, targets, 'before');

        const signals: EffectSignals = { event: false, default: false, prepend: [] };

        const stack: Event[] = [];
        const cardCtx = createSigilContext(tick, event, targets, signals, stack);
        const canWrite = preSettleSigils != null && preSettleSigils.preSettleWrite.length > 0;
        const originalEvent = canWrite ? { ...event } : event;

        for (const sigilPos of preSettleSigils?.preSettleWrite ?? NONE) {
            // A write before this one can change who the event targets (Airborne makes an attack direct)
            if (!isStillTarget(tick, event, sigilPos)) continue;
            cardCtx.pos = sigilPos[0];
            runSigilHook('preSettleWrite', cardCtx, sigilPos[1], event, getSigilParams(ruleset, cardCtx.card?.print, sigilPos[1]));
        }
        if (canWrite) updateTargets(targets, getTargets(tick.fight, event));
        if (signals.event) {
            tick.logger?.debug('Event was cancelled!');
            continue;
        }
        if (canWrite && isEventInvalid(tick, event)) {
            tick.logger?.error(`A write effect made the event invalid! One of these is broken: ${JSON.stringify(preSettleSigils?.preSettleWrite)}`);
            throw FightError.create(ErrorType.InvalidEvent);
        }
        if (signals.prepend.length) {
            copyMarks(event, originalEvent);
            tick.queue.unshift(...signals.prepend, originalEvent);
            tick.logger?.debug(`Delayed by ${signals.prepend.length} events: ${JSON.stringify(signals.prepend.map(e => e.type))}`);
            continue;
        }

        if (signals.default) tick.logger?.debug('Default effect was cancelled!');
        else defaultEffects.preSettle[event.type]?.call(tick, event as never);

        for (const sigilPos of preSettleSigils?.preSettleRead ?? NONE) {
            if (!isStillTarget(tick, event, sigilPos)) continue;
            cardCtx.pos = sigilPos[0];
            runSigilHook('preSettleRead', cardCtx, sigilPos[1], event, getSigilParams(ruleset, cardCtx.card?.print, sigilPos[1]));
        }

        fillEvent(tick, event);
        assignCardUids(tick, event);

        // TODO: maybe group some events?

        eventSettlers[event.type](tick.fight, event as never);
        tick.settled.push(event);

        if (!signals.default) defaultEffects.postSettle[event.type]?.call(tick, event as never);

        const postSettleSigils = getActiveSigils(tick, event, targets, 'after');

        for (const sigilPos of postSettleSigils?.postSettle ?? NONE) {
            cardCtx.pos = sigilPos[0];
            runSigilHook('postSettle', cardCtx, sigilPos[1], event, getSigilParams(ruleset, cardCtx.card?.print, sigilPos[1]));
        }

        let waitingFor: FightHost['waitingFor'] | null = null;
        for (const sigilPos of postSettleSigils?.requests ?? NONE) {
            cardCtx.pos = sigilPos[0];
            const request = sigils[sigilPos[1]].requests![event.type]!.callFor.call(cardCtx, event as never);
            if (!request) continue;
            waitingFor = {
                side: request[0],
                req: request[1],
                sigil: sigilPos[1],
                event,
            };
        }

        if (stack.length) tick.queue.unshift(...stack);
        if (waitingFor) {
            tick.host.backlog = tick.queue.splice(0, tick.queue.length);
            tick.host.waitingFor = waitingFor;
            const reqEvent = { type: 'request', side: waitingFor.side, req: waitingFor.req } as const;
            eventSettlers.request(tick.fight, reqEvent);
            tick.settled.push(reqEvent);
            tick.logger?.debug('Halting for request');
            break;
        }

        // FIXME: KILL EVENTS TIED TO DEAD CARDS
        if (event.type !== 'perish') {
            for (const side of FIGHT_SIDES) {
                const cards = tick.fight.field[side];
                for (let lane = 0; lane < cards.length; lane++) {
                    if (cards[lane]?.state.health === 0) {
                        if (tick.queue.some(event => event.type === 'perish' && positions.isSameField(event.pos, [side, lane]))) continue;
                        tick.queue.unshift({ type: 'perish', pos: [side, lane], cause: 'attack' });
                        tick.logger?.debug(`Triggered death at [${side}, ${lane}]`);
                    }
                }
            }
        }

        if (tick.queue.length === 0) {
            const lead = tick.fight.points.player - tick.fight.points.opposing;
            if (Math.abs(lead) >= 5) tick.queue.unshift({ type: 'lifeLoss', side: lead > 0 ? 'opposing' : 'player' });
        }
    }
}
