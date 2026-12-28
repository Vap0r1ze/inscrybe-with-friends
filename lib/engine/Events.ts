import { rulesets } from '../defs/prints';
import { Sigil } from '../defs/sigils';
import { ActionReq, ActionRes } from './Actions';
import { Card, CardPos, CardState, FieldPos, getCardPower, HandPos, withState } from './Card';
import { FightTick } from './Tick';
import { DeckType } from './Deck';
import { FIGHT_SIDES, Fight, FightSide, Phase } from './Fight';
import { oppositeSide } from './utils';

export type Event<T extends keyof EventMap = keyof EventMap> = T extends keyof EventMap ? (EventMap[T] & { type: T }) : never;

export type PerishCause = 'attack' | 'sac' | 'transient' | 'hammer' | 'death-touch';

type EventMap = {
    phase: { phase: Phase; side?: FightSide };
    energy: { side: FightSide, amount: number; total?: number };
    energySpend: { side: FightSide, amount: number };
    bones: { side: FightSide; amount: number };
    draw: { side: FightSide; card?: Card; source?: DeckType; idx?: number; starvation?: boolean };
    discardHand: { side: FightSide };
    perish: { pos: FieldPos; cause: PerishCause };
    triggerAttack: { pos: FieldPos };
    attack: { from: FieldPos; to: FieldPos; direct?: boolean; damage?: number; hitsSubmerged?: boolean };
    shoot: { from: FieldPos; to: FieldPos; damage: number };
    play: { pos: FieldPos; card: Card; fromHand?: HandPos; transient?: boolean };
    mustPlay: { side: FightSide; card: number };
    transform: { pos: FieldPos; card: Card; };
    move: { from: FieldPos; to: FieldPos; turnAround?: boolean, failed?: boolean };
    push: { from: FieldPos; dx: number, turnAround?: boolean, failed?: boolean };
    heal: { pos: FieldPos; amount: number };
    stats: { pos: FieldPos; power?: number; health?: number; };
    activate: { pos: FieldPos };
    newSigil: { pos: CardPos; sigil: Sigil };
    flip: { pos: FieldPos };
    request: { side: FightSide; req: ActionReq; };
    response: { side: FightSide; req: ActionReq; res: ActionRes; };
    lifeLoss: { side: FightSide };
    points: { side: FightSide; amount: number };
};

function changeCard(cards: (Card | null)[], idx: number, changes: Partial<CardState>) {
    cards[idx] = withState(cards[idx]!, changes);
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
        if (event.card) fight.hands[event.side].push(event.card);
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

        if (event.fromHand) {
            const [side, idx] = event.fromHand;
            fight.hands[side]?.splice(idx, 1);
            fight.players[side].handSize--;
            if (fight.mustPlay[side] === idx) {
                fight.mustPlay[side] = null;
            } else if (fight.mustPlay[side] != null && fight.mustPlay[side]! > idx) {
                fight.mustPlay[side]!--;
            }
        }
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
        fight.field[toSide][toLane] = fight.field[fromSide][fromLane];
        fight.field[fromSide][fromLane] = null;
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
    activate(fight, event) {},
    newSigil(fight, event) {
        const [area, [side, idx]] = event.pos;
        const cards = area === 'field' ? fight.field[side] : fight.hands[side];
        changeCard(cards, idx, { sigils: [...cards[idx]!.state.sigils, event.sigil] });
    },
    flip(fight, event) {
        const [side, lane] = event.pos;
        const card = fight.field[side][lane]!;
        changeCard(fight.field[side], lane, { flipped: !card.state.flipped });
    },
    request(fight, event) {
        fight.waitingFor = { side: event.side, req: event.req };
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
            break;
        }
        case 'shoot': {
            if (!fight.field[event.from[0]][event.from[1]]) return true;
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
        case 'energySpend': {
            if (fight.players[event.side].energy[0] < event.amount) return true;
            break;
        }
        case 'push':
        case 'move': {
            const [fromSide, fromLane] = event.from;
            if (fight.field[fromSide][fromLane] == null) return true;
            break;
        }
        case 'newSigil': {
            const [area, [side, idx]] = event.pos;
            const card = area === 'field' ? fight.field[side][idx] : fight.hands[side][idx];
            if (!card) return true;
            break;
        };
        case 'heal':
        case 'flip':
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
    if (forClient) {
        if (event.type === 'draw' && !isOwn(event.side)) {
            delete event.source;
            delete event.card;
            delete event.idx;
        } else if (event.type === 'newSigil' && event.pos[0] === 'hand' && !isOwn(event.pos[1][0])) {
            return null;
        } else if (event.type === 'play' && event.fromHand && !isOwn(event.fromHand[0])) {
            event.fromHand[1] = 0; // hide index
        } else if (event.type === 'mustPlay' && !isOwn(event.side)) {
            event.card = 0; // hide index
        }
        if ((event.type === 'request' || event.type === 'response') && !isOwn(event.side)) {
            if (event.req.type === 'chooseDraw') {
                event.req.choices = [];
            }
        }
        if (event.type === 'response' && !isOwn(event.side)) {
            if (event.res.type === 'chooseDraw') {
                event.res.idx = -1;
            }
        }
    }

    // flip FightSides
    if (shouldFlip &&
        isEventType([
            'phase', 'energy', 'energySpend', 'bones',
            'draw', 'discardHand', 'request', 'response', 'mustPlay',
            'lifeLoss', 'points',
        ], event)
    && event.side) {
        event.side = oppositeSide(event.side);
    } else if (shouldFlip && event.type === 'play') {
        if (event.fromHand) event.fromHand[0] = oppositeSide(event.fromHand[0]);
        event.pos[0] = oppositeSide(event.pos[0]);
    }
    // flip FieldPos
    if (shouldFlip && isEventType(['perish', 'triggerAttack', 'transform', 'heal', 'activate', 'flip', 'stats'], event)) {
        event.pos[0] = oppositeSide(event.pos[0]);
    } else if (shouldFlip && isEventType(['attack', 'shoot', 'move'], event)) {
        event.from[0] = oppositeSide(event.from[0]);
        event.to[0] = oppositeSide(event.to[0]);
    } else if (shouldFlip && isEventType(['push'], event)) {
        event.from[0] = oppositeSide(event.from[0]);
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
