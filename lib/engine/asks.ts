import { rulesets } from '../defs/prints';
import { sigils, type SigilPos } from '../defs/sigils';
import type { ActionReq, Asker } from './Actions';
import { getSigilParams } from './Card';
import { followCard } from './cardUids';
import { createSigilContext, getTargets } from './Effects';
import { eventSettlers, type Event } from './Events';
import type { FightSide } from './Fight';
import type { FightTick } from './Tick';

export function createAsk({ fight }: FightTick, event: Event, [pos, sigil]: SigilPos): Event<'ask'> {
    const [area, [side, idx]] = pos;
    const { uid, print } = (area === 'field' ? fight.field[side] : fight.hands[side])[idx]!;
    return { type: 'ask', pos, uid, print, sigil, event };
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

export function askPlayer(tick: FightTick, ask: Event<'ask'>): boolean {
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
