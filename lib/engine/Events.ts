import { rulesets } from '../defs/prints';
import { Sigil } from '../defs/sigils';
import { ActionReq, ActionRes, Asker, flipAsker, flipReq, hideReq } from './Actions';
import { Card, CardPos, CardState, FieldPos, getCardPower, HandPos, withState } from './Card';
import { FightTick } from './Tick';
import { DeckType } from './Deck';
import { FIGHT_SIDES, Fight, FightSide, Phase, hideUids } from './Fight';
import { isRooted, oppositeSide } from './utils';

export type Event<T extends keyof EventMap = keyof EventMap> = T extends keyof EventMap ? (EventMap[T] & { type: T }) : never;

type InHand = { seen?: boolean };

export type PerishCause = 'attack' | 'sac' | 'transient' | 'hammer' | 'death-touch' | 'drown';

type EventMap = {
    phase: { phase: Phase; side?: FightSide };
    energy: { side: FightSide, amount: number; total?: number };
    energySpend: { side: FightSide, amount: number };
    bones: { side: FightSide; amount: number };
    draw: InHand & { side: FightSide; card?: Card; source?: DeckType; idx?: number; starvation?: boolean };
    discardHand: { side: FightSide };
    returnCard: InHand & { side: FightSide; card: number; print?: string; idx?: number };
    reveal: { side: FightSide; shown: boolean; cards?: Card[]; forget?: boolean };
    perish: { pos: FieldPos; cause: PerishCause; uid?: number; power?: number };
    triggerAttack: { pos: FieldPos };
    attack: { from: FieldPos; to: FieldPos; direct?: boolean; damage?: number; hitsSubmerged?: boolean; retaliation?: boolean; onCue?: boolean };
    shoot: { from: FieldPos; to: FieldPos; damage: number; posthumous?: boolean };
    play: InHand & { pos: FieldPos; card: Card; fromHand?: HandPos; transient?: boolean; unmoved?: number[] };
    mustPlay: InHand & { side: FightSide; card: number };
    transform: { pos: FieldPos; card: Card; };
    move: { from: FieldPos; to: FieldPos; turnAround?: boolean, failed?: boolean; swap?: boolean; uid?: number; strafe?: boolean; leaves?: Card };
    push: { from: FieldPos; dx: number, turnAround?: boolean, failed?: boolean; uid?: number; strafe?: boolean };
    heal: { pos: FieldPos; amount: number };
    stats: { pos: FieldPos; power?: number; health?: number; };
    swapStats: { pos: FieldPos; power: number; health: number; };
    activate: { pos: FieldPos };
    newSigil: InHand & { pos: CardPos; sigil: Sigil };
    loseSigil: { pos: FieldPos; sigil: Sigil; uid?: number };
    count: { pos: FieldPos; what: 'uses' | 'sacs' };
    gems: { side: FightSide; gems: number };
    flip: { pos: FieldPos };
    altPortrait: { pos: FieldPos; shown: boolean };
    haunt: { pos: FieldPos; sigils: Sigil[] };
    irradiate: { pos: FieldPos; amount: number };
    ask: { pos: CardPos; uid?: number; print: string; sigil: Sigil; event: Event; nth?: number };
    request: { side: FightSide; req: ActionReq; by?: Asker };
    response: { side: FightSide; req: ActionReq; res: ActionRes; };
    lifeLoss: { side: FightSide };
    points: { side: FightSide; amount: number };
};

function changeCard(cards: (Card | null)[], idx: number, changes: Partial<CardState>) {
    cards[idx] = withState(cards[idx]!, changes);
}

function takeFromHand(fight: Fight<FightSide>, side: FightSide, idx: number) {
    fight.hands[side]?.splice(idx, 1);
    fight.players[side].handSize--;
    const mustPlay = fight.mustPlay[side];
    if (mustPlay === idx) fight.mustPlay[side] = null;
    else if (mustPlay != null && mustPlay > idx) fight.mustPlay[side] = mustPlay - 1;
}

// NOTE: cards are shared with events and with copies of the fight, so replace them instead of changing them in place
export const eventSettlers: {
    [T in Event['type']]: (fight: Fight<FightSide>, event: Event<T>) => void;
} = {
    phase(fight, event) {
        fight.turn.phase = event.phase;
        if (event.side) {
            fight.turn.side = event.side;
            fight.players[event.side].turnHammers = 0;
            delete fight.players[event.side].gems;
            for (const side of FIGHT_SIDES)
                for (const [lane, card] of fight.field[side].entries()) if (card?.state.uses) changeCard(fight.field[side], lane, { uses: undefined });
        }
    },
    energy(fight, event) {
        const { energy } = fight.players[event.side];
        energy[0] = Math.min(6, energy[0] + event.amount);
        if (event.total) energy[1] = Math.min(6, energy[1] + event.total);
        energy[1] = Math.max(energy[1], energy[0]);
    },
    energySpend(fight, event) {
        fight.players[event.side].energy[0] -= event.amount;
    },
    bones(fight, event) {
        fight.players[event.side].bones += event.amount;
    },
    draw(fight, event) {
        if (event.card) fight.hands[event.side]?.push(event.card);
        fight.players[event.side].handSize++;
        // only draws from a pile carry a source; created cards don't
        if (event.source) fight.players[event.side].deckSizes[event.source]--;
        if (event.starvation) fight.players[event.side].starvations = (fight.players[event.side].starvations ?? 0) + 1;
    },
    discardHand(fight, event) {
        fight.hands[event.side]?.splice(0);
        fight.players[event.side].handSize = 0;
        fight.mustPlay[event.side] = null;
    },
    returnCard(fight, { side, card, print, idx }) {
        takeFromHand(fight, side, card);
        fight.players[side].deckSizes.main++;
        const deck = fight.decks[side];
        if (deck && print != null && idx === deck.main.length) fight.decks[side] = { main: [...deck.main, print], side: [...deck.side] };
    },
    reveal(fight, { side, shown, cards, forget }) {
        fight.watched ??= { player: false, opposing: false };
        fight.watched[side] = shown;
        if (cards) fight.hands[side] = cards.slice();
        else if (forget) delete (fight.hands as Partial<typeof fight.hands>)[side];
    },
    perish(fight, event) {
        const [side, lane] = event.pos;
        if (event.cause === 'hammer') fight.players[event.pos[0]].turnHammers++;
        fight.field[side][lane] = null;
    },
    triggerAttack(fight, event) {},
    attack(fight, event) {
        const { prints } = rulesets[fight.opts.ruleset];
        event.damage ??= getCardPower(prints, fight, event.from)!;
        const [toSide, toLane] = event.to;
        const target = fight.field[toSide][toLane];
        if (event.direct || !target) fight.points[event.from[0]] += event.damage;
        else changeCard(fight.field[toSide], toLane, { health: Math.max(0, target.state.health - event.damage) });
    },
    shoot(fight, event) {
        const [toSide, toLane] = event.to;
        const target = fight.field[toSide][toLane];
        if (!target) return;
        changeCard(fight.field[toSide], toLane, { health: Math.max(0, target.state.health - event.damage) });
    },
    play(fight, event) {
        const [side, lane] = event.pos;
        fight.field[side][lane] = event.card;

        if (event.fromHand) takeFromHand(fight, ...event.fromHand);
    },
    mustPlay(fight, event) {
        fight.mustPlay[event.side] = event.card;
    },
    transform(fight, event) {
        const [side, lane] = event.pos;
        fight.field[side][lane] = event.card;
    },
    move(fight, event) {
        const [fromSide, fromLane] = event.from;
        const [toSide, toLane] = event.to;
        const card = fight.field[fromSide][fromLane]!;
        if (event.turnAround) changeCard(fight.field[fromSide], fromLane, { backward: !card.state.backward });
        if (event.failed) return;
        const swapped = event.swap ? fight.field[toSide][toLane] : null;
        fight.field[toSide][toLane] = fight.field[fromSide][fromLane];
        fight.field[fromSide][fromLane] = swapped;
    },
    push(fight, event) {
        const [fromSide, fromLane] = event.from;
        const lanes = fight.field[fromSide];
        const card = lanes[fromLane]!;
        if (event.turnAround) changeCard(lanes, fromLane, { backward: !card.state.backward });
        if (event.failed) return;

        // get hole for abs(dx) === 1
        let lane = fromLane;
        for (; lanes[lane]; lane += event.dx);
        // move from hole to pusher
        for (; lane !== fromLane; lane -= event.dx) {
            const nextLane = lane - event.dx;
            [lanes[lane], lanes[nextLane]] = [lanes[nextLane], lanes[lane]];
        }
    },
    heal(fight, event) {
        const [side, lane] = event.pos;
        const card = fight.field[side][lane]!;
        changeCard(fight.field[side], lane, { health: card.state.health + event.amount });
    },
    stats(fight, event) {
        const [side, lane] = event.pos;
        const card = fight.field[side][lane]!;
        const changes: Partial<CardState> = {};
        if (event.power != null) changes.power = event.power;
        if (event.health != null) {
            const gained = event.health - card.state.health;
            if (gained > 0) changes.bonusHealth = (card.state.bonusHealth ?? 0) + gained;
            changes.health = event.health;
        }
        changeCard(fight.field[side], lane, changes);
    },
    swapStats(fight, event) {
        eventSettlers.stats(fight, { ...event, type: 'stats' });
    },
    activate(fight, event) {},
    newSigil(fight, event) {
        const [area, [side, idx]] = event.pos;
        const cards = area === 'field' ? fight.field[side] : fight.hands[side];
        changeCard(cards, idx, { sigils: [...cards[idx]!.state.sigils, event.sigil] });
    },
    loseSigil(fight, event) {
        const [side, lane] = event.pos;
        const sigils = fight.field[side][lane]!.state.sigils.slice();
        sigils.splice(sigils.lastIndexOf(event.sigil), 1);
        changeCard(fight.field[side], lane, { sigils });
    },
    count(fight, event) {
        const [side, lane] = event.pos;
        const count = fight.field[side][lane]!.state[event.what] ?? 0;
        changeCard(fight.field[side], lane, { [event.what]: count + 1 });
    },
    gems(fight, event) {
        fight.players[event.side].gems = (fight.players[event.side].gems ?? 0) | event.gems;
    },
    ask(fight, event) {},
    haunt(fight, event) {
        const [side, lane] = event.pos;
        fight.haunted ??= { player: fight.field.player.map(() => null), opposing: fight.field.opposing.map(() => null) };
        fight.haunted[side][lane] = event.sigils.length ? event.sigils : null;
    },
    irradiate(fight, { pos: [side, lane], amount }) {
        const { health, irradiated = 0 } = fight.field[side][lane]!.state;
        changeCard(fight.field[side], lane, { health: Math.max(0, health + irradiated - amount), irradiated: amount || undefined });
    },
    flip(fight, event) {
        const [side, lane] = event.pos;
        const card = fight.field[side][lane]!;
        changeCard(fight.field[side], lane, { flipped: !card.state.flipped });
    },
    altPortrait(fight, { pos: [side, lane], shown }) {
        changeCard(fight.field[side], lane, { altPortrait: shown });
    },
    request(fight, event) {
        fight.waitingFor = { side: event.side, req: event.req, ...(event.by && { by: event.by }) };
    },
    response(fight, event) {
        fight.waitingFor = null;
    },
    lifeLoss(fight, event) {
        fight.players[event.side].deaths++;
        for (const side of FIGHT_SIDES) fight.points[side] = 0;
    },
    points(fight, event) {
        fight.points[event.side] += event.amount;
    },
};

export function isEventInvalid({ fight, host }: FightTick, event: Event) {
    const { prints } = rulesets[fight.opts.ruleset];
    switch (event.type) {
        case 'attack': {
            const damage = event.damage ?? getCardPower(prints, fight, event.from);
            if (!damage) return true;
            const [side, lane] = event.from;
            if (!fight.field[side][lane]) return true;
            if (event.from[1] < 0 || event.from[1] >= fight.opts.lanes) return true;
            if (event.to[1] < 0 || event.to[1] >= fight.opts.lanes) return true;
            if (event.retaliation && !fight.field[event.to[0]][event.to[1]]?.state.health) return true;
            break;
        }
        case 'shoot': {
            if (!event.posthumous && !fight.field[event.from[0]][event.from[1]]) return true;
            if (!fight.field[event.to[0]][event.to[1]]) return true;
            if (fight.field[event.to[0]][event.to[1]]?.state.health === 0) return true;
            break;
        }
        case 'play': {
            const [side, lane] = event.pos;
            if (fight.field[side][lane] != null) return true;
            break;
        }
        case 'triggerAttack': {
            const [, lane] = event.pos;
            if (lane < 0 || lane >= fight.opts.lanes) return true;
            break;
        }
        case 'draw': {
            if (!event.card) {
                if (!event.source) return true;
                if (host.decks[event.side][event.source].length === 0) return true;
            };
            break;
        }
        case 'discardHand': {
            if (fight.players[event.side].handSize === 0) return true;
            break;
        }
        case 'returnCard': {
            if (!fight.hands[event.side][event.card]) return true;
            break;
        }
        case 'energySpend': {
            if (fight.players[event.side].energy[0] < event.amount) return true;
            break;
        }
        case 'push':
        case 'move': {
            const [fromSide, fromLane] = event.from;
            if (fight.field[fromSide][fromLane] == null) return true;
            if (isRooted(fight.field[fromSide][fromLane])) return true;
            break;
        }
        case 'newSigil': {
            const [area, [side, idx]] = event.pos;
            const card = area === 'field' ? fight.field[side][idx] : fight.hands[side][idx];
            if (!card) return true;
            break;
        };
        case 'loseSigil': {
            const [side, lane] = event.pos;
            if (!fight.field[side][lane]?.state.sigils.includes(event.sigil)) return true;
            break;
        }
        case 'stats':
        case 'swapStats':
        case 'count':
        case 'heal':
        case 'flip':
        case 'altPortrait':
        case 'irradiate':
        case 'transform':
        case 'perish': {
            const [side, lane] = event.pos;
            const card = fight.field[side][lane];
            if (!card) return true;
            break;
        }
    }
    return false;
}

export function isEventType<const T>(types: T[], event: Event): event is Extract<Event, { type: T }> {
    return types.includes(event.type as T);
}

export function translateEvent(event: Event, side: FightSide, forClient: false): Event;
export function translateEvent(event: Event, side: FightSide, forClient?: boolean, hideBoth?: boolean): Event | null;
/** `hideBoth` keeps both sides' hands secret, for watchers. */
export function translateEvent(event: Event, side: FightSide, forClient: boolean = true, hideBoth = false): Event | null {
    const shouldFlip = side === 'opposing';
    // confidential events
    const isOwn = (owner: FightSide) => !hideBoth && owner === side;
    const isSeen = !hideBoth && 'seen' in event && event.seen;
    if (forClient) {
        if (event.type === 'draw' && !isOwn(event.side)) {
            delete event.source;
            delete event.idx;
            if (isSeen && event.card) [event.card] = hideUids([event.card]);
            else delete event.card;
        } else if (event.type === 'newSigil' && event.pos[0] === 'hand' && !isOwn(event.pos[1][0]) && !isSeen) {
            return null;
        } else if (event.type === 'play' && event.fromHand && !isOwn(event.fromHand[0]) && !isSeen) {
            event.fromHand[1] = 0; // hide index
        } else if (event.type === 'mustPlay' && !isOwn(event.side) && !isSeen) {
            event.card = 0; // hide index
        } else if (event.type === 'returnCard' && !isOwn(event.side)) {
            delete event.idx;
            if (!isSeen) {
                delete event.print;
                event.card = 0;
            }
        } else if (event.type === 'reveal') {
            if (hideBoth || isOwn(event.side)) delete event.cards;
            else if (event.shown) event.cards = hideUids(event.cards ?? []);
            else event.forget = true;
        }
        if ((event.type === 'request' || event.type === 'response') && !isOwn(event.side)) event.req = hideReq(event.req);
        if (event.type === 'response' && !isOwn(event.side)) {
            if (event.res.type === 'chooseDraw') {
                event.res.idx = -1;
            } else if (event.res.type === 'trade') {
                event.res.idx = -1;
                event.res.card = -1;
            }
        }
    }

    if (event.type === 'ask') {
        event.event = translateEvent(event.event, side, forClient, hideBoth) ?? event.event;
        if (shouldFlip) event.pos[1][0] = oppositeSide(event.pos[1][0]);
        return event;
    }
    if (shouldFlip && (event.type === 'request' || event.type === 'response')) event.req = flipReq(event.req);
    if (shouldFlip && event.type === 'request' && event.by) event.by = flipAsker(event.by);

    // flip FightSides
    if (shouldFlip &&
        isEventType([
            'phase', 'energy', 'energySpend', 'bones',
            'draw', 'discardHand', 'returnCard', 'reveal', 'request', 'response', 'mustPlay',
            'lifeLoss', 'points', 'gems',
        ], event)
    && event.side) {
        event.side = oppositeSide(event.side);
    } else if (shouldFlip && event.type === 'play') {
        if (event.fromHand) event.fromHand[0] = oppositeSide(event.fromHand[0]);
        event.pos[0] = oppositeSide(event.pos[0]);
    }
    // flip FieldPos
    if (shouldFlip && isEventType(['perish', 'triggerAttack', 'transform', 'heal', 'activate', 'flip', 'altPortrait', 'stats', 'swapStats', 'loseSigil', 'count', 'haunt', 'irradiate'], event)) {
        event.pos[0] = oppositeSide(event.pos[0]);
    } else if (shouldFlip && isEventType(['attack', 'shoot', 'move'], event)) {
        event.from[0] = oppositeSide(event.from[0]);
        event.to[0] = oppositeSide(event.to[0]);
    } else if (shouldFlip && isEventType(['push'], event)) {
        event.from[0] = oppositeSide(event.from[0]);
    } else if (shouldFlip && event.type === 'newSigil') {
        event.pos[1][0] = oppositeSide(event.pos[1][0]);
    }
    return event;
}

/**
 * Apply one event to a fight. The cast lives here because TypeScript can't correlate `event.type`
 * with its settler. Clients settle onto their own one-sided view of the fight (`Fight<'player'>`).
 */
export function settleEvent<S extends FightSide>(fight: Fight<S>, event: Event) {
    const settle = eventSettlers[event.type] as unknown as (fight: Fight<S>, event: Event) => void;
    settle(fight, event);
}
