import { rulesets } from '../defs/prints';
import { getCardPower, initCardFromPrint } from './Card';
import { ErrorType, FightError } from './Errors';
import type { Event } from './Events';
import { rollRandom } from './random';
import type { FightTick } from './Tick';
import { cardCanPush, isRooted } from './utils';

export function fillEvent(tick: FightTick, event: Event) {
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
