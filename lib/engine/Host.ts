import { DeckType, ShuffledDecks } from '../engine/Deck';
import { FIGHT_SIDES, Fight, FightSide } from '../engine/Fight';
import { ActionReq } from './Actions';
import { Sigil } from '../defs/sigils';
import { Event } from './Events';
import { FightTick } from './Tick';
import { fromEntries } from '../utils';

export interface FightHost {
    fight: Fight<FightSide>;
    decks: Record<FightSide, ShuffledDecks>;
    backlog: Event[];
    /** The next `Card.uid` to hand out. Missing on hosts saved before uids existed. */
    nextUid?: number;
    waitingFor: {
        side: FightSide;
        req: ActionReq;
        sigil: Sigil;
        event: Event;
    } | null;
}

export function createFightHost(fight: Fight<FightSide>): FightHost {
    return {
        fight,
        decks: fromEntries(FIGHT_SIDES.map(side => [side, {
            main: [],
            side: [],
        }])),
        backlog: [],
        nextUid: 0,
        waitingFor: null,
    };
}

export interface FightAdapter {
    initDeck(this: FightTick, side: FightSide, deck: DeckType): Promise<number[]>;
}

export type TickOpts = Pick<FightTick, 'adapter' | 'logger'>;

export function createTick(host: FightHost, opts: TickOpts): FightTick {
    return {
        fight: host.fight,
        host,
        settled: [],
        queue: [],
        ...opts,
    };
}
