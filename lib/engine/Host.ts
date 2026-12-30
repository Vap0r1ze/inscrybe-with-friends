import { DeckType, ShuffledDecks } from '../engine/Deck';
import { FIGHT_SIDES, Fight, FightSide, PlayerState } from '../engine/Fight';
import { ActionReq } from './Actions';
import { Sigil } from '../defs/sigils';
import { Event } from './Events';
import { CardPos } from './Card';
import { oppositeSide } from './utils';
import { FightTick } from './Tick';
import { fromEntries } from '../utils';

export interface FightHost {
    fight: Fight<FightSide>;
    decks: Record<FightSide, ShuffledDecks>;
    backlog: Event[];
    /** The next `Card.uid` to hand out. Missing on hosts saved before uids existed. */
    nextUid?: number;
    /** Decides both shuffles and every random effect. Secret: whoever has it can work out both decks. */
    seed?: string;
    /** Random effects rolled so far, see `rollRandom`. */
    rolls?: number;
    /** Packets saved so far, which numbers each one. Missing on online games from before they were numbered. */
    updates?: number;
    waitingFor: {
        side: FightSide;
        req: ActionReq;
        sigil: Sigil;
        event: Event;
        pos: CardPos;
        print: string;
    } | null;
}

export function upgradeHost(host: FightHost): FightHost {
    const { waitingFor, fight } = host;
    if (!waitingFor || (waitingFor.req.type as string) !== 'snipe' || waitingFor.event.type !== 'triggerAttack') return host;
    const [side, lane] = waitingFor.event.pos;
    const req: ActionReq = { type: 'pick', overlay: 'target', targets: fight.field[side].map((_, lane) => [oppositeSide(side), lane]) };
    return {
        ...host,
        fight: { ...fight, waitingFor: { side: waitingFor.side, req } },
        waitingFor: { ...waitingFor, req, pos: ['field', [side, lane]], print: fight.field[side][lane]!.print },
    };
}

/** Without a `seed`, shuffles and random effects differ every time. */
export function createFightHost(fight: Fight<FightSide>, seed?: string): FightHost {
    return {
        fight,
        decks: fromEntries(FIGHT_SIDES.map(side => [side, {
            main: [],
            side: [],
        }])),
        backlog: [],
        nextUid: 0,
        ...(seed != null && { seed, rolls: 0 }),
        waitingFor: null,
    };
}

const copyPlayer = (player: PlayerState): PlayerState => ({
    ...player,
    energy: [...player.energy],
    deckSizes: { ...player.deckSizes },
});

/** A copy that can be played on without touching the original. Cards, deck lists and rules never change, so both share them. */
export function copyFight<Side extends FightSide>(fight: Fight<Side>): Fight<Side> {
    const { points, turn, field, haunted, players, mustPlay, decks } = fight;
    const hands: Fight<Side>['hands'] = { ...fight.hands };
    for (const side in hands) hands[side] = hands[side].slice();
    return {
        ...fight,
        points: { ...points },
        turn: { ...turn },
        field: { player: field.player.slice(), opposing: field.opposing.slice() },
        ...(haunted && { haunted: { player: haunted.player.slice(), opposing: haunted.opposing.slice() } }),
        ...(fight.watched && { watched: { ...fight.watched } }),
        players: { player: copyPlayer(players.player), opposing: copyPlayer(players.opposing) },
        mustPlay: { ...mustPlay },
        hands,
        decks: { ...decks },
    };
}

/** The same for a whole host. Much faster than `clone`, for bots that try out a lot of moves. */
export function copyHost(host: FightHost): FightHost {
    const { fight, decks: { player, opposing }, backlog } = host;
    return {
        ...host,
        fight: copyFight(fight),
        decks: {
            player: { main: player.main.slice(), side: player.side.slice() },
            opposing: { main: opposing.main.slice(), side: opposing.side.slice() },
        },
        // Settling an event fills in details like its damage
        backlog: backlog.map(event => ({ ...event })),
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
