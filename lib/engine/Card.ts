import { FIGHT_SIDES, Fight, FightSide } from './Fight';
import { positions } from './utils';
import { Sigil, SigilParamMap, sigilInfos } from '../defs/sigils';
import { buffs } from '../defs/buffs';
import { MoxType } from './constants';
import { getMoxes } from './field';
import type { Trait } from '../defs/traits';

export type SpecialStat =
    | 'ants'
    | 'hand'
    | 'bells'
    | 'moxes'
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
    sigilParams: Strict extends true ? OmitNever<SigilParamMap> : Record<string, SigilParamMap[keyof SigilParamMap][number][]>;
    deckRules: Readonly<DeckRules>;
}
/** What a main deck needs to be playable, checked by getDeckProblems. */
export interface DeckRules {
    minCards: number;
    maxCards: number;
    /** Rare cards in total. */
    maxRares: number;
    /** Copies of the same rare card. */
    maxRareCopies: number;
}
export interface SideDeck {
    name: string;
    repeat?: [number, string];
}
export function getSideDeckPrintIds(sideDeck: SideDeck): string[] {
    const ids: string[] = [];
    if (sideDeck.repeat) ids.push(...Array(sideDeck.repeat[0]).fill(sideDeck.repeat[1]));
    return ids;
};

export type Tribe = 'ant' | 'insect' | 'canine' | 'avian' | 'hooved' | 'reptile' | 'rodent' | 'mox' | 'bell' | 'tentacle';
export interface CardPrint {
    name: string;
    desc?: string;
    portrait?: string;
    face?: 'rare' | 'terrain' | 'rare_terrain' | 'common';
    frame?: 'nature_frame' | 'tech_frame' | 'undead_frame' | 'wizard_frame';

    fused?: boolean;
    banned?: boolean;
    rare?: boolean;
    scrybe?: 'nature' | 'tech' | 'undead' | 'wizard';

    health: number;
    power: Stat;
    cost?: Cost;
    conduit?: boolean;
    noSac?: boolean;
    tribes?: Tribe[];

    sigils?: Sigil[];
    traits?: Trait[];

    evolution?: string;
}
export interface CardState {
    power: Stat;
    health: number;
    sigils: Sigil[];
    flipped?: boolean;
    backward?: boolean;
    evolved?: boolean;
    /** Permanent stat gains, already included in health and power. Kept apart so copies don't pick up damage or buffs. */
    growth?: [health: number, power: number];
    /** Health gained on the board, on top of growth. Already included in health, and not kept by copies. */
    bonusHealth?: number;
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

/** The most health a card can have without healing past it, so less than this means it's damaged. */
export function getMaxHealth(print: CardPrint, state?: CardState) {
    return print.health + (state?.growth?.[0] ?? 0) + (state?.bonusHealth ?? 0);
}

export function getCardPower(prints: Record<string, CardPrint>, fight: Fight<'player'>, pos: FieldPos): number | null {
    const [side, lane] = pos;
    const card = fight.field[side][lane];
    if (card == null) return null;
    let power = 0;

    // Base damage
    if (card.state.power === 'ants') {
        const antCount = fight.field[side].filter(card => card ? prints[card.print].tribes?.includes('ant') : false).length;
        power += Math.min(2, antCount);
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
            power += getCardPower(prints, fight, opposingPos) ?? 0;
    } else if (card.state.power === 'moxes') {
        power += fight.field[side].map<number>(card => getMoxes([card]) & MoxType.Green ? 1 : 0).reduce((a, b) => a + b, 0);
    } else {
        power += card.state.power;
    }

    // (De)buffs
    for (const side of FIGHT_SIDES) {
        for (let lane = 0; lane < fight.opts.lanes; lane++) {
            const card = fight.field[side][lane];
            if (card == null) continue;
            for (const sigil of card.state.sigils) {
                const sigilInfo = sigilInfos[sigil];
                if (!sigilInfo.buffs) continue;
                for (const buff of sigilInfo.buffs)
                    power += buffs[buff].check(fight, [side, lane], pos)?.power ?? 0;
            }
        }
    }

    return Math.max(0, power);
}
