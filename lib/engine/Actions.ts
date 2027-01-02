import { FightTick } from './Tick';
import { DeckType } from './Deck';
import type { Sigil } from '../defs/sigils';
import type { CardPos, FieldPos } from './Card';
import { oppositeSide } from './utils';

export type Action<T extends keyof ActionMap = keyof ActionMap> = T extends keyof ActionMap ? (ActionMap[T] & { type: T }) : never;
export type ActionRes<T extends keyof ResponseMap = keyof ResponseMap> = T extends keyof ResponseMap ? (ResponseMap[T] & { type: T }) : never;
export type ActionReq<T extends keyof ResponseMap = keyof ResponseMap> = T extends keyof ResponseMap ? (RequestMap[T] & { type: T }) : never;

export type PlayerMessage = {
    type: 'response',
    res: ActionRes;
} | {
    type: 'action',
    action: Action;
};

type ActionMap = {
    draw: { deck: DeckType };
    bellRing: {};
    hammer: { lane: number };
    play: { card: number; lane: number; sacs?: number[] };

    activate: { lane: number; sigil: Sigil };
};

type ResponseMap = {
    pick: { idx: number; };
    chooseDraw: { idx: number; };
    trade: { card: number; idx: number; };
    relocate: { move: [card: number, space: number]; };
};

type RequestMap = {
    pick: { targets: FieldPos[]; overlay: 'target'; };
    chooseDraw: { deck: DeckType; choices: number[]; };
    trade: { hand: number[]; choices: number[]; };
    relocate: { cards: FieldPos[]; spaces: FieldPos[]; };
};

export interface Asker {
    sigil: Sigil;
    pos: CardPos;
    count?: [nth: number, total: number];
}

export const flipAsker = ({ pos: [area, [side, idx]], ...asker }: Asker): Asker => ({ ...asker, pos: [area, [oppositeSide(side), idx]] });

export function hideReq(req: ActionReq): ActionReq {
    if (req.type === 'chooseDraw') return { ...req, choices: [] };
    if (req.type === 'trade') return { ...req, hand: [], choices: [] };
    return req;
}

export function flipReq(req: ActionReq): ActionReq {
    const flip = ([side, lane]: FieldPos): FieldPos => [oppositeSide(side), lane];
    if (req.type === 'pick') return { ...req, targets: req.targets.map(flip) };
    if (req.type === 'relocate') return { ...req, cards: req.cards.map(flip), spaces: req.spaces.map(flip) };
    return req;
}

const DRAW_ACTIONS: Action['type'][] = ['draw'];
const PLAY_ACTIONS: Action['type'][] = ['play', 'activate', 'hammer', 'bellRing'];
export function isActionInvalid(tick: FightTick, action: Action) {
    switch (tick.fight.turn.phase) {
        case 'draw':
            return !DRAW_ACTIONS.includes(action.type);
        case 'play':
            return !PLAY_ACTIONS.includes(action.type);
    }
    return false;
}
