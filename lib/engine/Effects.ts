import { ActionReq, ActionRes } from './Actions';
import { Card, CardInfo, CardPos, CardPrint, CardState, FieldPos, HandPos, Ruleset, getCardPower, initCardFromPrint } from './Card';
import { Event } from './Events';
import { FIGHT_SIDES, Fight, FightFeatures, FightSide } from './Fight';
import { FightTick } from './Tick';
import { Sigil, SigilPos, sigils } from '../defs/sigils';
import { traits } from '../defs/traits';
import { positions } from './utils';
import { rollRandom } from './random';
import { ErrorType, FightError } from './Errors';
import { rulesets } from '../defs/prints';
import { clone, entries, fromEntries } from '../utils';
import { array as toposort } from 'toposort';

export type EffectTargets = Partial<Record<Exclude<EffectTarget, 'global'>, CardPos>>;
export type EffectTarget = 'played' | 'drawn' | 'attackee' | 'opposing' | 'global';
/** `Params` is the sigil's param values, e.g. `[string]` for `params: ['print']`. */
export type EffectTriggers<Params = never> = {
    requests?: {
        [T in Event['type']]?: {
            callFor(this: NoopCardContext, event: Event<T>): [FightSide, ActionReq] | null;
            onResponse(this: EffectContext, event: Event<T>, res: ActionRes, req: ActionReq): Promise<void>;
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
    initCard(printId: string): Card;
    /** A fresh card with the same print and sigils, plus whatever its print's traits carry over. */
    copyCard(card: Readonly<Card>): Card;
    getCardState(pos: FieldPos): Readonly<CardState> | null;
    getCardInfo(pos: FieldPos): Readonly<CardInfo> | null;
    getCard(pos: FieldPos): Readonly<Card> | null;
    getPower(pos: FieldPos): number | null;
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

export function createEffectContext(tick: FightTick, event: Event, targets: EffectTargets, signals: EffectSignals, stack: Event[]): EffectContext {
    const effectCtx: EffectContext = {
        tick,
        targets,

        createEvent(type, data) {
            const event = { type, ...data } as unknown as Event;
            stack.push(clone(event));
        },
        prependEvent(type, data) {
            const event = { type, ...data } as unknown as Event;
            signals.prepend.push(clone(event));
        },
        cancel() {
            signals.event = true;
        },
        cancelDefault() {
            signals.default = true;
        },
        tryMark(tag) {
            const marks = event as Markable;
            const key = Symbol.for(tag);
            if (marks[key]) return false;
            marks[key] = true;
            return true;
        },

        get prints() {
            return rulesets[this.tick.fight.opts.ruleset].prints;
        },
        initCard(printId: string) {
            return initCardFromPrint(this.prints, printId);
        },
        copyCard(card) {
            const copy = this.initCard(card.print);
            copy.state.sigils = [...card.state.sigils];
            for (const trait of this.prints[card.print].traits ?? []) traits[trait].onCopy?.(copy, card, event);
            return copy;
        },
        getCardState(pos) {
            return effectCtx.getCard(pos)?.state ?? null;
        },
        getCardInfo(pos) {
            const card = effectCtx.getCard(pos);
            if (card == null) return null;
            return { print: this.prints[card.print], state: card.state };
        },
        getCard(pos) {
            return tick.fight.field[pos[0]][pos[1]] ?? null;
        },
        getPower(pos) {
            return getCardPower(this.prints, this.tick.fight, pos);
        },
        pickRandom(list) {
            return list[Math.floor(rollRandom(tick.host) * list.length)];
        },
    };
    return effectCtx;
}
export function createCardContext(tick: FightTick, effectCtx: EffectContext, pos: CardPos): CardContext {
    return {
        ...effectCtx,
        pos,

        get fieldPos() {
            if (this.pos?.[0] !== 'field') throw FightError.create(ErrorType.InvalidPositionAccess, 'This card is not on the field');
            return this.pos[1];
        },
        get handPos() {
            if (this.pos?.[0] !== 'hand') throw FightError.create(ErrorType.InvalidPositionAccess, 'This card is not in a hand');
            return this.pos[1];
        },
        get cardPrint() {
            return this.prints[this.card.print];
        },
        get card() {
            if (!this.pos) throw FightError.create(ErrorType.InvalidPositionAccess);
            const [area, [side, idx]] = this.pos;
            if (area === 'hand') return tick.fight.hands[side][idx];
            return this.getCard([side, idx])!;
        },
        get side() {
            if (!this.pos) throw FightError.create(ErrorType.InvalidPositionAccess);
            return this.pos[1][0];
        },
        get isPlayed() {
            if (!this.targets.played || this.pos?.[0] !== 'field') return false;
            return positions.isSame(this.targets.played, this.pos);
        },
    };
}

export function getTargets(fight: Fight<FightSide> | null, event: Event): EffectTargets {
    const targets: EffectTargets = {};
    switch (event.type) {
        case 'attack':
            targets.played = ['field', event.from];

            if (!event.direct) targets.attackee = ['field', event.to];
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

function getActiveSigilsFromCard<T extends keyof ActiveSigils>(
    card: Card,
    pos: CardPos,
    event: Event,
    targets: EffectTargets,
    activeEffects: Pick<ActiveSigils, T>,
) {
    for (const sigil of card.state.sigils) {
        const sigilDef = sigils[sigil];
        if (sigilDef.runAt && sigilDef.runAt !== pos[0]) continue;
        const sigilPos: SigilPos = [pos, sigil];
        let runAs = sigilDef.runAs;
        if (sigilDef.runAt === 'field' && !runAs) runAs = 'global';
        if (!runAs) continue;
        if (runAs !== 'global') {
            const target = targets[runAs];
            if (target == null || !positions.isSame(target, sigilPos[0])) continue;
        }

        for (const [effectType, effects] of entries(activeEffects))
            if (sigilDef[effectType]?.[event.type]) effects.push(sigilPos);
    }
}

/** Sigils that deal with Airborne themselves, like Mighty Leap, still see the card it flies over. */
export function reactsToAirborne([, sigil]: SigilPos) {
    return sigils[sigil].runAfter?.includes('airborne') ?? false;
}

export function getActiveSigils<T extends keyof ActiveSigils>(
    tick: FightTick,
    event: Event,
    targets: EffectTargets,
    effectTypes: T[],
) {
    const activeSigils: Pick<ActiveSigils, T> = fromEntries(effectTypes.map((type) => [type, []]));
    for (const side of FIGHT_SIDES) {
        for (let lane = 0; lane < tick.fight.opts.lanes; lane++) {
            const card = tick.fight.field[side][lane];
            if (card == null) continue;
            getActiveSigilsFromCard(card, ['field', [side, lane]], event, targets, activeSigils);
        }
        for (let handIdx = 0; handIdx < tick.fight.hands[side].length; handIdx++) {
            const card = tick.fight.hands[side][handIdx];
            getActiveSigilsFromCard(card, ['hand', [side, handIdx]], event, targets, activeSigils);
        }
    }
    for (const [type, effects] of entries(activeSigils)) {
        const edges: [SigilPos, SigilPos][] = [];
        for (const pos1 of effects) {
            // Sigils on the struck card run after Airborne, so they can see the attack went direct,
            // and after sigils that undo Airborne (Mighty Leap), so they see the attack land again
            const isAttackee = (pos: SigilPos) => sigils[pos[1]].runAs === 'attackee';
            const runsAfter = (pos: SigilPos) => sigils[pos[1]].runAfter?.includes(pos1[1])
                || (pos1[1] === 'airborne' && isAttackee(pos))
                || (reactsToAirborne(pos1) && isAttackee(pos) && !reactsToAirborne(pos));
            for (const pos2 of effects.filter(runsAfter)) {
                edges.push([pos1, pos2]);
            }
        }
        activeSigils[type] = toposort(effects, edges);
    }
    return activeSigils;
}

function hasCardsInDecks(tick: FightTick, side: FightSide) {
    return Object.values(tick.host.decks[side]).some(deck => deck.length > 0);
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
                this.queue.unshift(
                    { type: 'energy', side, amount: totalEnergy - energy + 1 },
                    ...(starving && prints.starvation ? [starvationDraw(this, side)] : []),
                    { type: 'phase', phase: 'draw' },
                );
            } else if (event.phase === 'draw') {
                // Nothing to draw from, so go straight to playing
                if (!hasCardsInDecks(this, this.fight.turn.side)) this.queue.unshift({ type: 'phase', phase: 'play' });
            } else if (event.phase === 'play') {
            } else if (event.phase === 'pre-attack') {
                this.queue.push({ type: 'phase', phase: 'attack' });
            } else if (event.phase === 'attack') {
                const { side } = this.fight.turn;
                this.queue.unshift(
                    ...Array.from({ length: this.fight.opts.lanes }, (_, lane) => ({
                        type: 'triggerAttack',
                        pos: [side, lane] as FieldPos,
                    } as const)),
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
