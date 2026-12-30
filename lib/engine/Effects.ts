import { ActionReq, ActionRes } from './Actions';
import { Card, CardInfo, CardPos, CardPrint, CardState, FieldPos, HandPos, Ruleset, getBasePower, getCardPower, hasSideDecks, initCardFromPrint } from './Card';
import { Event } from './Events';
import { FIGHT_SIDES, Fight, FightFeatures, FightSide } from './Fight';
import { FightTick } from './Tick';
import { Sigil, SigilPos, sigils } from '../defs/sigils';
import { traits } from '../defs/traits';
import { positions } from './utils';
import { rollRandom } from './random';
import { ErrorType, FightError } from './Errors';
import { rulesets } from '../defs/prints';
import { entries } from '../utils';
import { toposort } from '../toposort';

export type EffectTargets = Partial<Record<Exclude<EffectTarget, 'global'>, CardPos>>;
export type EffectTarget = 'played' | 'drawn' | 'attackee' | 'opposing' | 'global';
/** `Params` is the sigil's param values, e.g. `[string]` for `params: ['print']`. */
export type EffectTriggers<Params = never> = {
    requests?: {
        [T in Event['type']]?: {
            callFor(this: NoopCardContext, event: Event<T>, params: Params): [FightSide, ActionReq] | null;
            onResponse(this: ReaderCardContext, event: Event<T>, res: ActionRes, req: ActionReq, params: Params): void;
        };
    };
    preSettleWrite?: {
        [T in Event['type']]?: (this: CardContext, event: Event<T>, params: Params) => void;
    };
    preSettleRead?: {
        [T in Event['type']]?: (this: ReaderCardContext, event: Readonly<Event<T>>, params: Params) => void;
    };
    postSettle?: {
        // TODO: type as Readonly<SettledEvent<T>>
        [T in Event['type']]?: (this: ReaderCardContext, event: Readonly<Event<T>>, params: Params) => void;
    };
};
export type ActiveSigils = Record<keyof EffectTriggers, SigilPos[]>;

export type ReaderCardContext = Omit<CardContext, 'cancel' | 'cancelDefault'>;
export type NoopCardContext = Omit<ReaderCardContext, 'createEvent'>;
export type CardContext = EffectContext & {
    pos: CardPos;
    /** Where the card is on the field. Throws if the card is in a hand. */
    readonly fieldPos: FieldPos;
    /** Where the card is in its owner's hand. Throws if the card is on the field. */
    readonly handPos: HandPos;
    readonly cardPrint: Readonly<CardPrint>;
    readonly card: Readonly<Card>;
    readonly side: FightSide;
    readonly isPlayed: boolean;
};
export type EffectContext = {
    tick: FightTick;
    targets: EffectTargets;

    createEvent<T extends Event['type']>(type: T, event: Omit<Event<T>, 'type'>): void;
    prependEvent<T extends Event['type']>(type: T, event: Omit<Event<T>, 'type'>): void;
    cancel(): void;
    cancelDefault(): void;
    tryMark(tag: string): boolean;

    prints: Ruleset['prints'];
    traitParams: Ruleset['traitParams'];
    initCard(printId: string): Card;
    /** A fresh card with the same print and sigils, plus whatever its print's traits carry over. */
    copyCard(card: Readonly<Card>): Card;
    getCardState(pos: FieldPos): Readonly<CardState> | null;
    getCardInfo(pos: FieldPos): Readonly<CardInfo> | null;
    getCard(pos: FieldPos): Readonly<Card> | null;
    getPower(pos: FieldPos): number | null;
    getBasePower(pos: FieldPos): number | null;
    /** Picks one at random. Sigils must use this, never Math.random, so a game's seed decides everything. */
    pickRandom<T>(list: readonly T[]): T;
};
/** Events can carry marks (see `tryMark`) as symbol keys, so an effect only runs once per event. */
type Markable = Event & Partial<Record<symbol, boolean>>;

/** Copies `tryMark` marks to another event, e.g. when an event is put back on the queue. */
export function copyMarks(from: Event, to: Event) {
    for (const key of Object.getOwnPropertySymbols(from)) (to as Markable)[key] = (from as Markable)[key];
}

type HookKind = 'preSettleWrite' | 'preSettleRead' | 'postSettle';

/** Calls a sigil's hook for an event, passing the ruleset's params for that sigil. */
export function runSigilHook(kind: HookKind, ctx: CardContext, sigil: Sigil, event: Event, params: unknown) {
    // Each hook is typed for its own event type and params; the active-sigil lookup guarantees they match.
    const hook = sigils[sigil][kind]?.[event.type] as ((this: CardContext, event: Event, params: unknown) => void) | undefined;
    hook?.call(ctx, event, params);
}

export type EffectSignals = { event: boolean, default: boolean, prepend: Event[] };

/** What sigils' hooks get as `this`. A class, since one is made for most events and bots play through a lot of them. */
class SigilContext implements CardContext {
    /** Set to each card in turn as its hooks run. */
    pos!: CardPos;

    constructor(
        public tick: FightTick,
        private event: Event,
        public targets: EffectTargets,
        private signals: EffectSignals,
        private stack: Event[],
    ) {}

    createEvent<T extends Event['type']>(type: T, data: Omit<Event<T>, 'type'>) {
        this.stack.push({ type, ...data } as unknown as Event);
    }
    prependEvent<T extends Event['type']>(type: T, data: Omit<Event<T>, 'type'>) {
        this.signals.prepend.push({ type, ...data } as unknown as Event);
    }
    cancel() {
        this.signals.event = true;
    }
    cancelDefault() {
        this.signals.default = true;
    }
    tryMark(tag: string) {
        const marks = this.event as Markable;
        const key = Symbol.for(tag);
        if (marks[key]) return false;
        marks[key] = true;
        return true;
    }

    get prints() {
        return rulesets[this.tick.fight.opts.ruleset].prints;
    }
    get traitParams() {
        return rulesets[this.tick.fight.opts.ruleset].traitParams;
    }
    initCard(printId: string) {
        return initCardFromPrint(this.prints, printId);
    }
    copyCard(card: Readonly<Card>) {
        const copy = this.initCard(card.print);
        copy.state.sigils = [...card.state.sigils];
        for (const trait of this.prints[card.print].traits ?? []) traits[trait].onCopy?.(copy, card, this.event, this.traitParams[trait]);
        return copy;
    }
    getCardState(pos: FieldPos) {
        return this.getCard(pos)?.state ?? null;
    }
    getCardInfo(pos: FieldPos) {
        const card = this.getCard(pos);
        if (card == null) return null;
        return { print: this.prints[card.print], state: card.state };
    }
    getCard([side, lane]: FieldPos) {
        return this.tick.fight.field[side][lane] ?? null;
    }
    getPower(pos: FieldPos) {
        return getCardPower(this.prints, this.tick.fight, pos);
    }
    getBasePower(pos: FieldPos) {
        return getBasePower(this.prints, this.tick.fight, pos);
    }
    pickRandom<T>(list: readonly T[]) {
        return list[Math.floor(rollRandom(this.tick.host) * list.length)];
    }

    get fieldPos() {
        if (this.pos?.[0] !== 'field') throw FightError.create(ErrorType.InvalidPositionAccess, 'This card is not on the field');
        return this.pos[1];
    }
    get handPos() {
        if (this.pos?.[0] !== 'hand') throw FightError.create(ErrorType.InvalidPositionAccess, 'This card is not in a hand');
        return this.pos[1];
    }
    get cardPrint() {
        return this.prints[this.card.print];
    }
    get card() {
        if (!this.pos) throw FightError.create(ErrorType.InvalidPositionAccess);
        const [area, [side, idx]] = this.pos;
        if (area === 'hand') return this.tick.fight.hands[side][idx];
        return this.getCard([side, idx])!;
    }
    get side() {
        if (!this.pos) throw FightError.create(ErrorType.InvalidPositionAccess);
        return this.pos[1][0];
    }
    get isPlayed() {
        if (!this.targets.played || this.pos?.[0] !== 'field') return false;
        return positions.isSame(this.targets.played, this.pos);
    }
}

/** Set the context's `pos` before running a card's hooks with it. Without one it only works as an `EffectContext`. */
export function createSigilContext(tick: FightTick, event: Event, targets: EffectTargets, signals: EffectSignals, stack: Event[]): CardContext {
    return new SigilContext(tick, event, targets, signals, stack);
}

export function getTargets(fight: Fight<FightSide> | null, event: Event): EffectTargets {
    const targets: EffectTargets = {};
    switch (event.type) {
        case 'attack':
            targets.played = ['field', event.from];

            if (!event.direct) targets.attackee = ['field', event.to];
            break;
        case 'shoot':
            targets.attackee = ['field', event.to];
            break;
        case 'perish':
        case 'activate':
        case 'play':
        case 'triggerAttack':
        case 'heal':
            targets.played = ['field', event.pos];
            break;
        case 'draw':
            if (!fight) break;
            targets.drawn = ['hand', [event.side, fight.hands[event.side].length - 1]];
            break;
        case 'move':
            targets.played = ['field', event.from];
            targets.opposing = ['field', positions.opposing(event.to)];
            break;
    }
    if (targets.played && !targets.opposing) targets.opposing = ['field', positions.opposing(targets.played[1])];
    return targets;
}

type EffectKind = keyof EffectTriggers;
/**
 * Which kinds of hook run on each side of an event settling. A card that perishes is gone afterwards, so its
 * requests are looked up before.
 */
const EFFECT_KINDS = {
    before: ['preSettleWrite', 'preSettleRead'],
    after: ['postSettle', 'requests'],
} as const satisfies Record<string, readonly EffectKind[]>;
const PERISH_KINDS = {
    before: ['preSettleWrite', 'preSettleRead', 'requests'],
    after: ['postSettle'],
} as const satisfies Record<string, readonly EffectKind[]>;
const getKinds = (type: Event['type'], when: keyof typeof EFFECT_KINDS): readonly EffectKind[] => (type === 'perish' ? PERISH_KINDS : EFFECT_KINDS)[when];

/** A sigil that does something on one type of event. */
interface Listener {
    runAt?: CardPos[0];
    runAs: EffectTarget;
    kinds: readonly EffectKind[];
}

interface EventListeners {
    sigils: Map<Sigil, Listener>;
    /** Whether any of them work from a hand. */
    inHand: boolean;
    once: boolean;
}

function findListeners(type: Event['type'], when: keyof typeof EFFECT_KINDS): EventListeners {
    const found = new Map<Sigil, Listener>();
    for (const [sigil, def] of entries(sigils)) {
        const kinds = getKinds(type, when).filter(kind => def[kind]?.[type]);
        const runAs = def.runAs ?? (def.runAt === 'field' ? 'global' : null);
        if (kinds.length && runAs) found.set(sigil, { runAt: def.runAt, runAs, kinds });
    }
    return {
        sigils: found,
        once: type === 'activate',
        // The only target that can be in a hand is a drawn card
        inHand: [...found.values()].some(({ runAt, runAs }) => runAt !== 'field' && (runAs === 'global' || runAs === 'drawn')),
    };
}

// Looking through every sigil on every event would be slow, so it's done once for each type of event
const eventListeners = {
    before: new Map<Event['type'], EventListeners>(),
    after: new Map<Event['type'], EventListeners>(),
};

/** Sigils that deal with Airborne themselves, like Mighty Leap, still see the card it flies over. */
export function reactsToAirborne([, sigil]: SigilPos) {
    return sigils[sigil].runAfter?.includes('airborne') ?? false;
}

const isAttackee = ([, sigil]: SigilPos) => sigils[sigil].runAs === 'attackee';

function runsAfter(pos: SigilPos, other: SigilPos) {
    // Sigils on the struck card run after Airborne, so they can see the attack went direct,
    // and after sigils that undo Airborne (Mighty Leap), so they see the attack land again
    return sigils[pos[1]].runAfter?.includes(other[1])
        || (other[1] === 'airborne' && isAttackee(pos))
        || (reactsToAirborne(other) && isAttackee(pos) && !reactsToAirborne(pos));
}

function sortSigils(effects: SigilPos[]): SigilPos[] {
    if (effects.length < 2) return effects;
    const edges: [SigilPos, SigilPos][] = [];
    for (const pos1 of effects)
        for (const pos2 of effects) if (runsAfter(pos2, pos1)) edges.push([pos1, pos2]);
    return edges.length ? toposort(effects, edges) : effects;
}

/** The sigils with something to do right before or after this event settles, or null if there are none. */
export function getActiveSigils(tick: FightTick, event: Event, targets: EffectTargets, when: keyof typeof EFFECT_KINDS): ActiveSigils | null {
    let listening = eventListeners[when].get(event.type);
    if (!listening) eventListeners[when].set(event.type, listening = findListeners(event.type, when));
    if (!listening.sigils.size) return null;

    let active: ActiveSigils | null = null;
    for (const side of FIGHT_SIDES) {
        active = addActiveSigils(active, listening, targets, 'field', side, tick.fight.field[side]);
        if (listening.inHand) active = addActiveSigils(active, listening, targets, 'hand', side, tick.fight.hands[side]);
    }
    if (active) for (const kind of getKinds(event.type, when)) active[kind] = sortSigils(active[kind]);
    return active;
}

function addActiveSigils(
    active: ActiveSigils | null,
    listening: EventListeners,
    targets: EffectTargets,
    area: CardPos[0],
    side: FightSide,
    cards: readonly (Card | null)[],
): ActiveSigils | null {
    for (let idx = 0; idx < cards.length; idx++) {
        const card = cards[idx];
        if (!card) continue;
        for (const sigil of listening.once ? new Set(card.state.sigils) : card.state.sigils) {
            const listener = listening.sigils.get(sigil);
            if (!listener || (listener.runAt && listener.runAt !== area)) continue;
            if (listener.runAs !== 'global') {
                const target = targets[listener.runAs];
                if (!target || target[0] !== area || target[1][0] !== side || target[1][1] !== idx) continue;
            }
            active ??= { requests: [], preSettleWrite: [], preSettleRead: [], postSettle: [] };
            for (const kind of listener.kinds) active[kind].push([[area, [side, idx]], sigil]);
        }
    }
    return active;
}

function hasCardsInDecks(tick: FightTick, side: FightSide) {
    return Object.values(tick.host.decks[side]).some(deck => deck.length > 0);
}

function drawsByItself(tick: FightTick, side: FightSide) {
    const isOpeningDeal = tick.queue.some(event => event.type === 'phase');
    return !isOpeningDeal && !hasSideDecks(rulesets[tick.fight.opts.ruleset]) && tick.host.decks[side].side.length === 0;
}

/** The nth Starvation a player is dealt is an n/n, and from the 3rd on it is Airborne too. */
function starvationDraw(tick: FightTick, side: FightSide): Event<'draw'> {
    const card = initCardFromPrint(rulesets[tick.fight.opts.ruleset].prints, 'starvation');
    const n = (tick.fight.players[side].starvations ?? 0) + 1;
    card.state.power = n;
    card.state.health = n;
    card.state.growth = [n - 1, n - 1];
    if (n >= 3) card.state.sigils.push('airborne');
    return { type: 'draw', side, card, starvation: true };
}

export const defaultEffects: {
    preSettle: {
        [T in Event['type']]?: (this: FightTick, event: Readonly<Event<T>>) => void;
    },
    postSettle: {
        [T in Event['type']]?: (this: FightTick, event: Readonly<Event<T>>) => void;
    },
} = {
    preSettle: {
        triggerAttack(event) {
            this.queue.unshift({ type: 'attack', from: event.pos, to: positions.opposing(event.pos) });
        },
        perish(event) {
            // TODO: maybe add a bones field to the event?
            let collectedBones = 1;
            const [side, lane] = event.pos;
            const card = this.fight.field[side][lane]!;
            if (card.state.sigils.includes('boneless')) collectedBones = 0;
            this.queue.unshift({ type: 'bones', amount: collectedBones, side });
        },
    },
    postSettle: {
        phase(event) {
            if (event.phase === 'pre-turn') {
                const { side } = this.fight.turn;
                const [energy, totalEnergy] = this.fight.players[side].energy;
                const opposing = side === 'player' ? 'opposing' : 'player';
                const starving = this.fight.opts.features.includes(FightFeatures.Starvation) && !hasCardsInDecks(this, opposing);
                const { prints } = rulesets[this.fight.opts.ruleset];
                const skipsDraw = totalEnergy === 0 && side === 'opposing' && this.fight.opts.features.includes(FightFeatures.NoSecondDraw);
                this.queue.unshift(
                    { type: 'energy', side, amount: totalEnergy - energy + 1 },
                    ...(starving && prints.starvation ? [starvationDraw(this, side)] : []),
                    { type: 'phase', phase: skipsDraw ? 'play' : 'draw' },
                );
            } else if (event.phase === 'draw') {
                // Nothing to draw from, so go straight to playing
                const { side } = this.fight.turn;
                if (!hasCardsInDecks(this, side)) this.queue.unshift({ type: 'phase', phase: 'play' });
                else if (drawsByItself(this, side)) this.queue.unshift({ type: 'draw', side, source: 'main' }, { type: 'phase', phase: 'play' });
            } else if (event.phase === 'play') {
            } else if (event.phase === 'pre-attack') {
                this.queue.push({ type: 'phase', phase: 'attack' });
            } else if (event.phase === 'attack') {
                const { side } = this.fight.turn;
                this.queue.unshift(
                    ...this.fight.field[side].map((_, lane) => ({ type: 'triggerAttack' as const, pos: [side, lane] as FieldPos })),
                );
                this.queue.push({ type: 'phase', phase: 'post-attack' });
            } else if (event.phase === 'post-attack') {
                const sideIdx = FIGHT_SIDES.indexOf(this.fight.turn.side);
                const side = FIGHT_SIDES[(sideIdx + 1) % FIGHT_SIDES.length];
                this.queue.push({ type: 'phase', phase: 'pre-turn', side });
            }
        },
    },
};
