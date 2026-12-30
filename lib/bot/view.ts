import { DECK_TYPES, DeckType } from '../engine/Deck';
import type { CardPos } from '../engine/Card';
import { Event, translateEvent } from '../engine/Events';
import { Fight, FightSide, translateFight } from '../engine/Fight';
import { FightHost, copyFight } from '../engine/Host';
import { swapSides } from '../engine/replay';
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
    pending: { event: Event; sigil: Sigil; pos: CardPos; print: string; backlog: Event[] } | null;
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
    const seen = translateFight(host.fight, side, host.decks) as Fight<FightSide>;
    const [event] = waitingFor?.side === side ? hideEvent(waitingFor.event, side) : [];
    return {
        side,
        // translateFight hides things and puts `side` at the bottom, so put the sides back
        fight: copyFight(side === 'player' ? seen : swapSides(seen)) as Fight<Side>,
        left: fromEntries(DECK_TYPES.map(type => [type, host.decks[side][type].slice().sort((a, b) => a - b)])),
        pending: event ? {
            event,
            sigil: waitingFor!.sigil,
            pos: waitingFor!.pos,
            print: waitingFor!.print,
            backlog: host.backlog.flatMap(event => hideEvent(event, side)),
        } : null,
    };
}
