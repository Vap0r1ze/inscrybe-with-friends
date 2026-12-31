import { FIGHT_SIDES, Fight, FightSide } from './Fight';
import { positions } from './utils';
import { RulesetSigilParams, Sigil, SigilParamMap, sigilInfos } from '../defs/sigils';
import { Buff, buffs } from '../defs/buffs';
import { entries } from '../utils';
import { MoxType } from './constants';
import { getMoxes, isMoxCard } from './field';
import type { Trait, TraitParamMap } from '../defs/traits';
import type { GameSettings } from '../gameSettings';
import type { BattleTheme } from '../spritesheets/battle';

export type SpecialStat =
    | 'ants'
    | 'hand'
    | 'bells'
    | 'moxes'
    | 'moxCards'
    | 'mirror';

export type Stat = SpecialStat | number;
export type Cost = {
    type: 'blood';
    amount: number;
} | {
    type: 'bone';
    amount: number;
} | {
    type: 'energy';
    amount: number;
} | {
    type: 'mox';
    needs: number;
};

export interface Ruleset<Strict = false> {
    name: string;
    prints: Record<string, Readonly<CardPrint>>;
    sideDecks: Record<string, Readonly<SideDeck>>;
    sigilParams: Strict extends true ? RulesetSigilParams : Record<string, SigilParamMap[keyof SigilParamMap][number][]>;
    traitParams: Partial<TraitParamMap>;
    deckRules: Readonly<DeckRules>;
    theme: BattleTheme;
    settings?: Partial<GameSettings>;
}
/** The params a card's sigil works with: the card's own, or else the ruleset's. */
export function getSigilParams({ prints, sigilParams }: Ruleset, printId: string | undefined, sigil: Sigil) {
    const own = printId == null ? undefined : prints[printId]?.sigilParams as Ruleset['sigilParams'] | undefined;
    return own?.[sigil] ?? sigilParams[sigil];
}
/** What a main deck needs to be playable, checked by getDeckProblems. */
export interface DeckRules {
    minCards: number;
    maxCards: number;
    /** Rare cards in total. */
    maxRares: number;
    /** Copies of the same rare card. */
    maxRareCopies: number;
    maxCopies?: number;
    maxTemples?: number;
}
export interface SideDeck {
    name: string;
    /** Cards in the deck. */
    size: number;
    /** Cards it can be made of, in any mix. */
    pool: string[];
}
/** The side deck before any drafting: an even mix of its pool. */
export function getSideDeckPrintIds({ size, pool }: SideDeck): string[] {
    return sortSideDeck(pool, Array.from({ length: size }, (_, i) => pool[i % pool.length]));
}
export function getDefaultSide({ sideDecks }: Ruleset): string[] {
    const [sideDeck] = Object.values(sideDecks);
    return sideDeck ? getSideDeckPrintIds(sideDeck) : [];
}
export const hasSideDecks = ({ sideDecks }: Ruleset) => Object.keys(sideDecks).length > 0;
/** Keeps copies of a card together, in the pool's order. */
export function sortSideDeck(pool: string[], ids: string[]): string[] {
    return pool.flatMap(id => ids.filter(other => other === id));
}
/** Whether these cards are a full side deck from its pool. */
export function isSideDeck({ size, pool }: SideDeck, ids: string[]): boolean {
    return ids.length === size && ids.every(id => pool.includes(id));
}

export function findSideDeck({ sideDecks }: Pick<Ruleset, 'sideDecks'>, ids: string[]) {
    return entries(sideDecks).find(([, sideDeck]) => isSideDeck(sideDeck, ids));
}

export type Tribe = 'ant' | 'insect' | 'canine' | 'avian' | 'hooved' | 'reptile' | 'rodent' | 'mox' | 'bell' | 'tentacle';
export interface CardPrint {
    name: string;
    desc?: string;
    portrait?: string;
    altPortrait?: string;
    face?: 'rare' | 'terrain' | 'rare_terrain' | 'common';
    frame?: 'nature_frame' | 'techno_frame' | 'undead_frame' | 'magick_frame';

    fused?: boolean;
    banned?: boolean;
    rare?: boolean;
    abundant?: boolean;
    scrybe?: 'nature' | 'undead' | 'techno' | 'magick';

    health: number;
    power: Stat;
    cost?: Cost;
    conduit?: boolean;
    noSac?: boolean;
    tribes?: Tribe[];

    sigils?: Sigil[];
    /** Used for this card's sigils instead of the ruleset's params. */
    sigilParams?: Partial<OmitNever<SigilParamMap>>;
    traits?: Trait[];

    evolution?: string;
}
export interface CardState {
    power: Stat;
    health: number;
    sigils: Sigil[];
    flipped?: boolean;
    backward?: boolean;
    uses?: number;
    sacs?: number;
    maker?: number;
    evolved?: boolean;
    altPortrait?: boolean;
    /** Permanent stat gains, already included in health and power. Kept apart so copies don't pick up damage or buffs. */
    growth?: [health: number, power: number];
    /** Health gained on the board, on top of growth. Already included in health, and not kept by copies. */
    bonusHealth?: number;
    irradiated?: number;
}

export type Card = {
    print: string;
    state: CardState;
    /**
     * Stays the same while the card moves around the board, so the client can animate it between
     * lanes. The host assigns it when the card shows up in an event (see `assignCardUids`), and a new
     * one when it is played from a hand.
     * Missing on cards from games saved before uids existed, until the host's next tick.
     */
    uid?: number;
};
export type CardOrPrint = {
    print: string;
    state?: CardState;
};
export type CardInfo = {
    print: Readonly<CardPrint>;
    state: CardState;
};
export type FieldPos = [FightSide, number];
export type HandPos = [FightSide, number];
export type CardPos = ['field' | 'hand', HandPos];

export function initCardFromPrint(prints: Record<string, CardPrint>, printId: string): Card {
    const print = prints[printId];
    return {
        print: printId,
        state: {
            power: print.power,
            health: print.health,
            flipped: false,
            sigils: [...print.sigils ?? []],
        },
    };
}

/** A copy of the card with some of its state changed. Cards are never changed in place, so copies of a fight can share them. */
export function withState(card: Card, changes: Partial<CardState>): Card {
    return { ...card, state: { ...card.state, ...changes } };
}

/** The most health a card can have without healing past it, so less than this means it's damaged. */
export function getMaxHealth(print: CardPrint, state?: CardState) {
    return print.health + (state?.growth?.[0] ?? 0) + (state?.bonusHealth ?? 0);
}

// Filled in on first use, since the sigils may not have loaded yet when this file does
let buffsBySigil: Map<string, readonly Buff[]> | null = null;

export type BuffSource = [Buff, FieldPos];

/** Every buff on the board, with the card it comes from. */
export function getBuffSources(fight: Fight<'player'>): BuffSource[] {
    buffsBySigil ??= new Map(entries(sigilInfos).flatMap(([id, { buffs }]) => buffs ? [[id, buffs] as const] : []));
    const sources: BuffSource[] = [];
    for (const side of FIGHT_SIDES) {
        const cards = fight.field[side];
        for (let lane = 0; lane < cards.length; lane++) {
            const card = cards[lane];
            if (!card) continue;
            for (const sigil of card.state.sigils)
                for (const buff of buffsBySigil.get(sigil) ?? []) sources.push([buff, [side, lane]]);
        }
    }
    return sources;
}

export function getBasePower(prints: Record<string, CardPrint>, fight: Fight<'player'>, pos: FieldPos, buffSources?: BuffSource[]): number | null {
    const [side, lane] = pos;
    const card = fight.field[side][lane];
    if (card == null) return null;
    let power = 0;

    // Base damage
    if (card.state.power === 'ants') {
        const antCount = fight.field[side].filter(card => card ? prints[card.print].tribes?.includes('ant') : false).length;
        power += Math.min(2, antCount);
    } else if (card.state.power === 'moxCards') {
        power += fight.field[side].filter(card => card && isMoxCard(prints[card.print])).length;
    } else if (card.state.power === 'hand') {
        power += fight.players[side].handSize;
    } else if (card.state.power === 'bells') {
        power += fight.opts.lanes - lane;
        const left = fight.field[side][lane - 1];
        const right = fight.field[side][lane + 1];
        if (left && prints[left.print].tribes?.includes('bell')) power++;
        if (right && prints[right.print].tribes?.includes('bell')) power++;
    } else if (card.state.power === 'mirror') {
        const opposingPos = positions.opposing(pos);
        const opposing = fight.field[opposingPos[0]][opposingPos[1]];
        // NOTE: https://youtu.be/lbeG5LjqCT4?t=521
        if (opposing != null && opposing.state.power !== 'mirror')
            power += getCardPower(prints, fight, opposingPos, buffSources) ?? 0;
    } else if (card.state.power === 'moxes') {
        power += fight.field[side].map<number>(card => getMoxes([card]) & MoxType.Green ? 1 : 0).reduce((a, b) => a + b, 0);
    } else {
        power += card.state.power;
    }

    return power;
}

/** Pass `buffSources` when asking about many cards on the same board, so they are only looked up once. */
export function getCardPower(prints: Record<string, CardPrint>, fight: Fight<'player'>, pos: FieldPos, buffSources?: BuffSource[]): number | null {
    let power = getBasePower(prints, fight, pos, buffSources);
    if (power == null) return null;

    // (De)buffs
    for (const [buff, source] of buffSources ?? getBuffSources(fight))
        power += buffs[buff].check(fight, source, pos)?.power ?? 0;

    return Math.max(0, power);
}
