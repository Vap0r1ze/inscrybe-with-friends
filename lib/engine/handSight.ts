import { eventSettlers, type Event } from './Events';
import { FIGHT_SIDES, type FightSide } from './Fight';
import type { FightTick } from './Tick';
import { oppositeSide } from './utils';

function getHandOwner(event: Event): FightSide | null {
    if (event.type === 'play') return event.fromHand?.[0] ?? null;
    if (event.type === 'newSigil') return event.pos[0] === 'hand' ? event.pos[1][0] : null;
    return event.type === 'draw' || event.type === 'returnCard' || event.type === 'mustPlay' ? event.side : null;
}

export function markSeen({ fight }: FightTick, event: Event) {
    const owner = getHandOwner(event);
    if (owner && fight.watched?.[owner]) (event as Event<'draw'>).seen = true;
}

export function updateWatched({ fight, settled }: FightTick) {
    for (const side of FIGHT_SIDES) {
        const shown = fight.field[oppositeSide(side)].some(card => card?.state.sigils.includes('surveillance'));
        if (shown === !!fight.watched?.[side]) continue;
        const event: Event<'reveal'> = { type: 'reveal', side, shown, ...(shown && { cards: fight.hands[side].slice() }) };
        eventSettlers.reveal(fight, event);
        settled.push(event);
    }
}
