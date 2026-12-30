import { Action, ActionReq, ActionRes, Asker, PlayerMessage, isActionInvalid } from './Actions';
import { Card, CardPos, FieldPos, getCardPower, getSigilParams, initCardFromPrint } from './Card';
import { cannotLose, cannotPlay, getBloods, getGems, getRadiation, getRoomOnSac, getSacRules } from './field';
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
import { canActivate } from './moves';
import { getOpeningDraws, makeHandFair } from './openingHand';
import { cardCanPush, isRooted, oppositeSide, positions } from './utils';
import { LIFE_LEAD, MOX_TYPES } from './constants';
import { rollRandom } from './random';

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
            } else if (cannotPlay(tick.fight.field[side], print)) {
                throw FightError.create(ErrorType.InvalidAction, 'You cannot play another Mox while you have a card with Gem Skeptic');
            } else if (print.cost?.type === 'blood') {
                const { amount } = print.cost;
                const createSacError = () => FightError.create(ErrorType.InsufficientResources, `Requires ${amount} sacrifices`);
                if (action.sacs == null) throw createSacError();

                if (new Set(action.sacs).size !== action.sacs.length)
                    throw FightError.create(ErrorType.InsufficientResources, 'Cannot sacrifice the same card twice');
                const sacs = action.sacs.map(sac => tick.fight.field[side][sac]);
                if (sacs.some(sac => sac == null))
                    throw FightError.create(ErrorType.InsufficientResources, 'Cannot sacrifice a card that is not on the field');
                const rules = getSacRules(tick.fight.field[side], card);
                if (sacs.some(sac => prints[sac!.print].noSac && !getBloods(prints, [sac], rules)))
                    throw FightError.create(ErrorType.InsufficientResources, 'This card cannot be sacrificed');

                const sacBloods = sacs.map(sac => getBloods(prints, [sac], rules));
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
                if ((getGems(tick.fight, side) & needs) !== needs) {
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
            if (new Set(card.state.sigils.filter(sigil => sigils[sigil].pays)).size > 1 && !canActivate(tick.fight, side, action.lane, card))
                throw FightError.create(ErrorType.InsufficientResources, 'You can\'t pay for all of this card\'s sigils.');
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
    } else if (event.type === 'returnCard') {
        const { print } = tick.fight.hands[event.side][event.card];
        const list = tick.fight.decks[event.side].main;
        const left = tick.host.decks[event.side].main;
        const free = list.findIndex((other, idx) => other === print && !left.includes(idx));
        event.print = print;
        event.idx = free < 0 ? list.length : free;
        left.splice(Math.floor(rollRandom(tick.host) * (left.length + 1)), 0, event.idx);
    } else if (event.type === 'attack') {
        event.damage ??= getCardPower(prints, tick.fight, event.from)!;
    } else if (event.type === 'move') {
        const [toSide, toLane] = event.to;
        const blocker = tick.fight.field[toSide][toLane];
        if (blocker != null && (!event.swap || isRooted(blocker))) event.failed = true;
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

function createAsk({ fight }: FightTick, event: Event, [pos, sigil]: SigilPos): Event<'ask'> {
    const [area, [side, idx]] = pos;
    const { uid, print } = (area === 'field' ? fight.field[side] : fight.hands[side])[idx]!;
    return { type: 'ask', pos, uid, print, sigil, event };
}

function findCard(fight: Fight, uid: number): FieldPos | null {
    for (const side of FIGHT_SIDES) {
        const lane = fight.field[side].findIndex(card => card?.uid === uid);
        if (lane >= 0) return [side, lane];
    }
    return null;
}

function followCard(tick: FightTick, event: Event): boolean {
    if (!('uid' in event) || event.uid == null) return true;
    const pos = findCard(tick.fight, event.uid);
    if (event.type === 'ask') {
        if (pos) event.pos = ['field', pos];
        return pos != null || event.event.type === 'perish';
    }
    if (!pos) return false;
    if (event.type === 'move') {
        event.to = [event.to[0], event.to[1] + pos[1] - event.from[1]];
        event.from = pos;
    } else if (event.type === 'push') {
        event.from = pos;
    } else {
        event.pos = pos;
    }
    return true;
}

function aimStrafe({ fight, queue }: FightTick, event: Event) {
    if ((event.type !== 'move' && event.type !== 'push') || !event.strafe) return;
    const [side, lane] = event.from;
    const lanes = fight.field[side];
    const dx = lanes[lane]?.state.backward ? -1 : 1;
    if (event.type === 'push') {
        event.turnAround = !cardCanPush(lane, dx, lanes);
        event.dx = event.turnAround ? -dx : dx;
        return;
    }
    event.turnAround = lanes[lane + dx] !== null;
    event.to = [side, event.turnAround ? lane - dx : lane + dx];
    if (event.leaves) queue.unshift({ type: 'play', pos: event.from, card: event.leaves });
    delete event.leaves;
}

function getRequest(tick: FightTick, { pos, print, sigil, event }: Event<'ask'>): [FightSide, ActionReq] | null {
    const { fight } = tick;
    const ctx = createSigilContext(tick, event, getTargets(fight, event), { default: false, event: false, prepend: [] }, []);
    ctx.pos = pos;
    return sigils[sigil].requests![event.type]!.callFor.call(ctx, event as never, getSigilParams(rulesets[fight.opts.ruleset], print, sigil));
}

function getLaterAsks(tick: FightTick, side: FightSide): Event<'ask'>[] {
    return tick.queue.filter((event): event is Event<'ask'> => {
        if (event.type !== 'ask') return false;
        const ask = { ...event };
        return followCard(tick, ask) && getRequest(tick, ask)?.[0] === side;
    });
}

function askPlayer(tick: FightTick, ask: Event<'ask'>): boolean {
    const { fight, host } = tick;
    const { pos, print, sigil, event, nth = 1 } = ask;
    const request = getRequest(tick, ask);
    if (!request) return false;

    const [side, req] = request;
    const later = getLaterAsks(tick, side);
    for (const other of later) other.nth = nth + 1;
    const total = nth + later.length;
    const by: Asker = { sigil, pos, ...(total > 1 && { count: [nth, total] }) };
    host.waitingFor = { side, req, sigil, event, pos, print };
    host.backlog = tick.queue.splice(0, tick.queue.length);
    const reqEvent = { type: 'request', side, req, by } as const;
    eventSettlers.request(fight, reqEvent);
    tick.settled.push(reqEvent);
    tick.logger?.debug('Halting for request');
    return true;
}

function getHandOwner(event: Event): FightSide | null {
    if (event.type === 'play') return event.fromHand?.[0] ?? null;
    if (event.type === 'newSigil') return event.pos[0] === 'hand' ? event.pos[1][0] : null;
    return event.type === 'draw' || event.type === 'returnCard' || event.type === 'mustPlay' ? event.side : null;
}

function markSeen({ fight }: FightTick, event: Event) {
    const owner = getHandOwner(event);
    if (owner && fight.watched?.[owner]) (event as Event<'draw'>).seen = true;
}

function updateWatched({ fight, settled }: FightTick) {
    for (const side of FIGHT_SIDES) {
        const shown = fight.field[oppositeSide(side)].some(card => card?.state.sigils.includes('surveillance'));
        if (shown === !!fight.watched?.[side]) continue;
        const event: Event<'reveal'> = { type: 'reveal', side, shown, ...(shown && { cards: fight.hands[side].slice() }) };
        eventSettlers.reveal(fight, event);
        settled.push(event);
    }
}

function updateRadiation({ fight, settled }: FightTick) {
    for (const side of FIGHT_SIDES) {
        for (const [lane, card] of fight.field[side].entries()) {
            if (!card?.state.health) continue;
            const amount = getRadiation(fight.field, side, lane);
            if (amount === (card.state.irradiated ?? 0)) continue;
            const event: Event<'irradiate'> = { type: 'irradiate', pos: [side, lane], amount };
            eventSettlers.irradiate(fight, event);
            settled.push(event);
        }
    }
}

function claimHaunts({ fight }: FightTick): Event[] {
    if (!fight.haunted) return [];
    const events: Event[] = [];
    for (const side of FIGHT_SIDES) {
        for (const [lane, sigils] of fight.haunted[side].entries()) {
            if (!sigils || !fight.field[side][lane]?.state.health) continue;
            const pos: FieldPos = [side, lane];
            events.push({ type: 'haunt', pos, sigils: [] }, ...sigils.map(sigil => ({ type: 'newSigil' as const, pos: ['field', pos] as CardPos, sigil })));
        }
    }
    return events;
}

function isLethalNegated({ fight }: FightTick, event: Event) {
    if (event.type !== 'attack') return false;
    const { prints } = rulesets[fight.opts.ruleset];
    const [side] = event.from;
    const [toSide, toLane] = event.to;
    if (!event.direct && fight.field[toSide][toLane]) return false;
    const damage = event.damage ?? getCardPower(prints, fight, event.from)!;
    const them = oppositeSide(side);
    return cannotLose(fight.field[them]) && fight.points[side] - fight.points[them] + damage >= LIFE_LEAD;
}

function endLife({ fight, queue }: FightTick) {
    if (queue.length) return;
    const lead = fight.points.player - fight.points.opposing;
    if (Math.abs(lead) >= LIFE_LEAD) queue.unshift({ type: 'lifeLoss', side: lead > 0 ? 'opposing' : 'player' });
}

function settleEvents(tick: FightTick) {
    const backlog = tick.host.backlog.splice(0, tick.host.backlog.length);
    if (backlog) tick.queue.push(...backlog);

    const ruleset = rulesets[tick.fight.opts.ruleset];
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
        };
        aimStrafe(tick, event);
        if (event.type === 'ask') {
            if (askPlayer(tick, event)) break;
            endLife(tick);
            continue;
        }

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
            if (signals.event) break;
        }
        if (canWrite) updateTargets(targets, getTargets(tick.fight, event));
        if (signals.event) {
            tick.logger?.debug('Event was cancelled!');
            tick.queue.unshift(...signals.prepend);
            endLife(tick);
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

        if (isLethalNegated(tick, event)) {
            tick.logger?.debug('Lethal damage was negated!');
            endLife(tick);
            continue;
        }

        if (signals.default) tick.logger?.debug('Default effect was cancelled!');
        else defaultEffects.preSettle[event.type]?.call(tick, event as never);

        for (const sigilPos of preSettleSigils?.preSettleRead ?? NONE) {
            if (!isStillTarget(tick, event, sigilPos)) continue;
            cardCtx.pos = sigilPos[0];
            runSigilHook('preSettleRead', cardCtx, sigilPos[1], event, getSigilParams(ruleset, cardCtx.card?.print, sigilPos[1]));
        }

        const asks = (preSettleSigils?.requests ?? NONE).map(sigilPos => createAsk(tick, event, sigilPos));
        if (asks.length && event.type === 'perish') event.power = getCardPower(ruleset.prints, tick.fight, event.pos)!;

        fillEvent(tick, event);
        assignCardUids(tick, event);

        // TODO: maybe group some events?

        markSeen(tick, event);
        eventSettlers[event.type](tick.fight, event as never);
        tick.settled.push(event);
        updateWatched(tick);
        updateRadiation(tick);

        if (!signals.default) defaultEffects.postSettle[event.type]?.call(tick, event as never);

        const postSettleSigils = getActiveSigils(tick, event, targets, 'after');

        for (const sigilPos of postSettleSigils?.postSettle ?? NONE) {
            cardCtx.pos = sigilPos[0];
            runSigilHook('postSettle', cardCtx, sigilPos[1], event, getSigilParams(ruleset, cardCtx.card?.print, sigilPos[1]));
        }

        asks.push(...(postSettleSigils?.requests ?? NONE).map(sigilPos => createAsk(tick, event, sigilPos)));
        tick.queue.unshift(...asks, ...stack);
        if (ENTER_EVENTS.includes(event.type)) tick.queue.unshift(...claimHaunts(tick));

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

        endLife(tick);
    }
}
