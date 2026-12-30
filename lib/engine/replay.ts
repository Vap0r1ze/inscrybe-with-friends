import { rulesets } from '../defs/prints';
import { clone, fromEntries } from '../utils';
import { DECK_TYPES, DeckCards, DeckType } from './Deck';
import { Event, settleEvent } from './Events';
import { FIGHT_SIDES, Fight, FightOptions, FightSide, createFight } from './Fight';
import type { GameSettings } from '../gameSettings';
import { flipAsker, flipReq } from './Actions';
import { oppositeSide } from './utils';

/** What a game began with. Saved in its first packet, since the packets only hold what happened after. */
export interface GameStart {
    opts: FightOptions;
    /** null for a side whose sizes weren't saved and can't be worked out. */
    deckSizes: Record<FightSide, Record<DeckType, number> | null>;
    /** What the players picked, for rematches. Missing in games from before they could. */
    settings?: GameSettings;
}

/**
 * Pile sizes for a game that didn't save them, from the deck that side used. The deck may have been edited since,
 * so this gives up unless it still holds every card the game drew from it.
 */
export function sizesFromDeck(packets: Event[][], side: FightSide, deck: DeckCards): Record<DeckType, number> | null {
    const left = { main: deck.main.slice(), side: deck.side.slice() };
    for (const event of packets.flat()) {
        if (event.type !== 'draw' || event.side !== side || !event.source || !event.card) continue;
        const i = left[event.source].indexOf(event.card.print);
        if (i < 0) return null;
        left[event.source].splice(i, 1);
    }
    return fromEntries(DECK_TYPES.map(type => [type, deck[type].length]));
}

export type MoveType = 'draw' | 'play' | 'sacrifice' | 'hammer' | 'activate' | 'bellRing' | 'response';

export interface ReplayStep {
    /** The whole fight just before the move, both hands included. */
    before: Fight<FightSide>;
    events: Event[];
    side: FightSide;
    type: MoveType | null;
    /** What the player did, to follow their name: "plays Stoat in lane 2". */
    text: string;
    turn: number;
    /** Who was ahead on the scale after the move, or just before the life it cost: positive for player. */
    lead: number;
    lifeLost: FightSide | null;
}

export interface ReplayTurn {
    side: FightSide;
    /** Its first step, and the one after its last. */
    from: number;
    to: number;
}

export interface Replay {
    steps: ReplayStep[];
    turns: ReplayTurn[];
    end: Fight<FightSide>;
}

/**
 * Plays a game's packets back, one step per move. `packets` are the host's own, not translated for a player,
 * and the first is the opening deal, which happens before the first step.
 */
export function buildReplay(start: GameStart, packets: Event[][]): Replay {
    const empty = fromEntries(FIGHT_SIDES.map(side => [side, { main: [], side: [] }]));
    const fight = createFight(start.opts, FIGHT_SIDES, empty);
    for (const side of FIGHT_SIDES) {
        const sizes = start.deckSizes[side];
        if (sizes) fight.players[side].deckSizes = { ...sizes };
    }

    const [deal = [], ...moves] = packets;
    for (const event of deal) settleEvent(fight, clone(event));

    const steps: ReplayStep[] = [];
    const turns: ReplayTurn[] = [];
    for (const events of moves) {
        const before = clone(fight);
        const turnSide = fight.turn.side;
        if (turns.at(-1)?.side !== turnSide) turns.push({ side: turnSide, from: steps.length, to: steps.length });
        turns.at(-1)!.to++;

        let lead = 0;
        let lifeLost: FightSide | null = null;
        for (const event of events) {
            if (event.type === 'lifeLoss') lifeLost = event.side;
            settleEvent(fight, clone(event));
            if (!lifeLost) lead = fight.points.player - fight.points.opposing;
        }
        const response = events.find(event => event.type === 'response');
        steps.push({
            before,
            events,
            side: response?.side ?? turnSide,
            ...describeMove(before, events),
            turn: turns.length,
            lead,
            lifeLost,
        });
    }
    return { steps, turns, end: fight };
}

/** Works out the move from its events: only those are saved, and the first telling one is what the player did. */
function describeMove(before: Fight<FightSide>, events: Event[]): { type: MoveType | null, text: string } {
    const { prints } = rulesets[before.opts.ruleset];
    const nameOf = (print?: string) => (print && prints[print]?.name) || 'a card';
    const cardAt = ([side, lane]: [FightSide, number]) => nameOf(before.field[side][lane]?.print);

    const mustPlay = events.find(event => event.type === 'mustPlay');
    if (mustPlay) {
        // Several would make a long caption
        const sacs = events.filter(event => event.type === 'perish').filter(event => event.cause === 'sac').map(event => cardAt(event.pos));
        const card = nameOf(before.hands[mustPlay.side][mustPlay.card]?.print);
        return { type: 'sacrifice', text: `sacrifices ${sacs.length > 1 ? `${sacs.length} cards` : sacs[0] ?? 'a card'} for ${card}` };
    }
    for (const event of events) {
        switch (event.type) {
            case 'response': {
                if (event.res.type === 'pick' && event.req.type === 'pick') {
                    const [side, lane] = event.req.targets[event.res.idx];
                    const card = before.field[side][lane];
                    return { type: 'response', text: card ? `picks ${nameOf(card.print)} in lane ${lane + 1}` : `picks lane ${lane + 1}` };
                }
                if ('lane' in event.res) return { type: 'response', text: `aims at lane ${Number(event.res.lane) + 1}` };
                const draw = events.find(event => event.type === 'draw');
                if (event.res.type === 'trade') {
                    const given = before.hands[event.side][event.res.card];
                    return { type: 'response', text: `trades ${nameOf(given?.print)} for ${nameOf(draw?.card?.print)}` };
                }
                return { type: 'response', text: `picks ${nameOf(draw?.card?.print)} from their deck` };
            }
            case 'draw': return { type: 'draw', text: `draws ${nameOf(event.card?.print)}` };
            case 'play': return { type: 'play', text: `plays ${nameOf(event.card.print)} in lane ${event.pos[1] + 1}` };
            case 'activate': return { type: 'activate', text: `uses ${cardAt(event.pos)}` };
            case 'perish':
                if (event.cause === 'hammer') return { type: 'hammer', text: `hammers ${cardAt(event.pos)}` };
                break;
            case 'phase':
                if (event.phase === 'pre-attack') return { type: 'bellRing', text: 'rings the bell' };
                break;
        }
    }
    return { type: null, text: 'makes a move' };
}

/** The whole fight with `below` as `player`, so it is drawn at the bottom. Unlike translateFight, hides nothing. */
export function viewFight(fight: Fight<FightSide>, below: FightSide): Fight<FightSide> {
    const out = clone(fight);
    return below === 'player' ? out : swapSides(out);
}

const other = { player: 'opposing', opposing: 'player' } as const;

/** Turns the board around. Shares everything inside with the fight it was given. */
export function swapSides(fight: Fight<FightSide>): Fight<FightSide> {
    const swap = <T>(sides: Record<FightSide, T>) => (
        fromEntries(FIGHT_SIDES.filter(side => other[side] in sides).map(side => [side, sides[other[side]]]))
    );
    return {
        ...fight,
        points: swap(fight.points),
        field: swap(fight.field),
        ...(fight.haunted && { haunted: swap(fight.haunted) }),
        ...(fight.watched && { watched: swap(fight.watched) }),
        players: swap(fight.players),
        hands: swap(fight.hands),
        decks: swap(fight.decks),
        mustPlay: swap(fight.mustPlay),
        turn: { ...fight.turn, side: oppositeSide(fight.turn.side) },
        waitingFor: fight.waitingFor && {
            req: flipReq(fight.waitingFor.req),
            side: oppositeSide(fight.waitingFor.side),
            ...(fight.waitingFor.by && { by: flipAsker(fight.waitingFor.by) }),
        },
    };
}
