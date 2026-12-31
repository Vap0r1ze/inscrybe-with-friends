import type { Card, FieldPos } from './Card';
import type { Event } from './Events';
import { FIGHT_SIDES, type Fight } from './Fight';
import type { FightTick } from './Tick';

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
export function assignCardUids(tick: FightTick, event: Event | null) {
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

function findCard(fight: Fight, uid: number): FieldPos | null {
    for (const side of FIGHT_SIDES) {
        const lane = fight.field[side].findIndex(card => card?.uid === uid);
        if (lane >= 0) return [side, lane];
    }
    return null;
}

export function followCard(tick: FightTick, event: Event): boolean {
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
