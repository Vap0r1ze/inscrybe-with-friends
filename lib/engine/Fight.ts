import { Card } from './Card';
import type { RulesetId } from '../defs/prints';
import { fromEntries } from '../utils';
import { ActionReq } from './Actions';
import { DECK_TYPES, DeckType, DeckCards, ShuffledDecks } from './Deck';

export enum FightFeatures {
    Anticipated = 'anticipated',
    EarlyPlay = 'early-play',
    Rotary = 'rotary',
    /**
     * At the start of a turn, if the opponent has no cards left in their decks, get a Starvation card.
     * Each player's nth Starvation is an n/n, and Airborne from the 3rd on.
     */
    Starvation = 'starvation',
    /** Opening hands always have a main deck card that can be played on the first turn, if the deck has one. */
    FairHand = 'fair-hand',
}

export const FIGHT_SIDES = ['player', 'opposing'] as const;
export type FightSide = typeof FIGHT_SIDES[number];
export type Phase = 'pre-turn' | 'draw' | 'play' | 'pre-attack' | 'attack' | 'post-attack';
export type FightTurn = {
    side: FightSide;
    phase: Phase;
};

export interface FightOptions {
    lanes: number;
    features: FightFeatures[];
    startingHand: number;
    lives: number;
    hammersPerTurn: number;
    ruleset: RulesetId;
}

export interface Fight<InclSide extends FightSide = never> {
    opts: FightOptions;
    points: Record<FightSide, number>;
    turn: FightTurn;
    waitingFor: {
        side: FightSide;
        req: ActionReq;
    } | null;
    field: Record<FightSide, (Card | null)[]>;
    players: Record<FightSide, PlayerState>;

    // TODO: Move private per-player state to a single key
    mustPlay: Record<InclSide, number | null>;
    hands: Record<InclSide, Card[]>;
    decks: Record<InclSide, DeckCards>;
}

export interface PlayerState {
    deaths: number;
    bones: number;
    energy: [number, number];
    deckSizes: Record<DeckType, number>; // cards left in each pile
    handSize: number;
    turnHammers: number;
    starvations?: number; // Starvation cards dealt so far; missing in games saved before starvation
}

/** Whose move it is. */
export const getMover = ({ fight }: { fight: Pick<Fight, 'waitingFor' | 'turn'> }): FightSide => fight.waitingFor?.side ?? fight.turn.side;

const initPlayerState = (): PlayerState => ({
    deaths: 0,
    bones: 0,
    energy: [0, 0],
    deckSizes: fromEntries(DECK_TYPES.map(type => [type, 0])),
    handSize: 0,
    turnHammers: 0,
    starvations: 0,
});

export function createFight<Side extends FightSide = never>(opts: FightOptions, sides: readonly Side[], decks: Record<Side, DeckCards>): Fight<Side> {
    const hands = fromEntries(sides.map(side => [side, []]));
    const mustPlay = fromEntries(sides.map(side => [side, null]));
    const players = { player: initPlayerState(), opposing: initPlayerState() };
    for (const side of sides) players[side].deckSizes = fromEntries(DECK_TYPES.map(type => [type, decks[side][type].length]));
    return {
        opts,
        points: { player: 0, opposing: 0 },
        turn: { side: 'player', phase: 'pre-turn' },
        waitingFor: null,
        field: {
            player: Array(opts.lanes).fill(null),
            opposing: Array(opts.lanes).fill(null),
        },
        players,
        hands,
        mustPlay,
        decks,
    };
}

/**
 * The fight as one side's client sees it. Pass the host's shuffled piles to send that side's real
 * pile sizes (fights saved before deckSizes was tracked hold 0 there); the opponent's stay hidden.
 * `hideOwn` also hides this side's hand and deck list, for watchers.
 */
export function translateFight<Side extends FightSide>(hostFight: Fight<FightSide>, side: Side, hostDecks?: Record<FightSide, ShuffledDecks>, hideOwn = false): Fight<'player'> {
    const { opts, points, turn, waitingFor, field, players, mustPlay, hands, decks } = hostFight;
    const opposingSide = side === 'player' ? 'opposing' : 'player';
    const hidesReq = hideOwn || waitingFor?.side !== side;
    const deckSizes = hostDecks
        ? fromEntries(DECK_TYPES.map(type => [type, hostDecks[side][type].length]))
        : players[side].deckSizes;
    return {
        opts,
        points: {
            player: points[side],
            opposing: points[opposingSide],
        },
        turn: turn.side === side ? { ...turn, side: 'player' } : { ...turn, side: 'opposing' },
        waitingFor: waitingFor && {
            side: waitingFor.side === side ? 'player' : 'opposing',
            // The choices say how many cards are left in that deck, and which
            req: hidesReq && waitingFor.req.type === 'chooseDraw' ? { ...waitingFor.req, choices: [] } : waitingFor.req,
        },
        field: {
            player: field[side],
            opposing: field[opposingSide],
        },
        players: {
            player: { ...players[side], deckSizes },
            opposing: { ...players[opposingSide], deckSizes: fromEntries(DECK_TYPES.map(type => [type, 0])) },
        },
        mustPlay: {
            player: hideOwn ? null : mustPlay[side],
        },
        hands: {
            player: hideOwn ? [] : hands[side],
        },
        decks: {
            player: hideOwn ? fromEntries(DECK_TYPES.map(type => [type, []])) : decks[side],
        },
    };
}
