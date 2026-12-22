import { DECK_TYPES, DeckType } from '../engine/Deck';
import { Event, translateEvent } from '../engine/Events';
import { Fight, FightSide, translateFight } from '../engine/Fight';
import { FightHost } from '../engine/Host';
import { viewFight } from '../engine/replay';
import type { Sigil } from '../defs/sigils';
import { clone, fromEntries } from '../utils';

/** What the player in one seat can know. Bots only ever get this, never the host, so they can't cheat. */
export interface SeatView<Side extends FightSide = FightSide> {
    side: Side;
    /** The fight without the opponent's hand, deck list or pile sizes. */
    fight: Fight<Side>;
    /** Which of this seat's own cards are still in each pile, as indexes in its deck list. Sorted, since their order is secret. */
    left: Record<DeckType, number[]>;
    /** When this seat has a choice to make mid-move: what asked for it, and what happens after. */
    pending: { event: Event; sigil: Sigil; backlog: Event[] } | null;
}

/** An event as `side` may see it, still with the host's sides. */
function hideEvent(event: Event, side: FightSide): Event[] {
    // Nobody has seen a card that is still on its way out of the opponent's hand
    if (event.type === 'play' && event.fromHand && event.fromHand[0] !== side) return [];
    const seen = translateEvent(clone(event), side);
    // Translating also turns the board around for the opposing side, so turn it back
    return seen ? [translateEvent(seen, side, false)] : [];
}

export function getSeatView<Side extends FightSide>(host: FightHost, side: Side): SeatView<Side> {
    const { waitingFor } = host;
    const [event] = waitingFor?.side === side ? hideEvent(waitingFor.event, side) : [];
    return {
        side,
        // translateFight hides things and puts `side` at the bottom, viewFight puts the sides back, and clone
        // drops the keys left empty for the opponent
        fight: clone(viewFight(translateFight(host.fight, side, host.decks) as Fight<FightSide>, side) as Fight<Side>),
        left: fromEntries(DECK_TYPES.map(type => [type, host.decks[side][type].slice().sort((a, b) => a - b)])),
        pending: event ? {
            event,
            sigil: waitingFor!.sigil,
            backlog: host.backlog.flatMap(event => hideEvent(event, side)),
        } : null,
    };
}
