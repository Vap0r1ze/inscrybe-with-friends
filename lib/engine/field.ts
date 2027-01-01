import { rulesets } from '../defs/prints';
import type { Card, CardPrint } from './Card';
import type { Fight, FightSide } from './Fight';
import type { Sigil } from '../defs/sigils';
import { MoxType } from './constants';
import { oppositeSide } from './utils';

// Kept apart from Card.ts so sigil definitions can use these without a circular import
// (Card.ts imports defs/sigils, which would import Card.ts back).

export function getMoxes(cards: (Card | null)[]): number {
    let moxes = 0;
    for (const card of cards) {
        if (!card) continue;
        const gainAll = card.state.sigils.includes('gainGemAll');
        if (gainAll || card.state.sigils.includes('gainGemGreen')) moxes |= MoxType.Green;
        if (gainAll || card.state.sigils.includes('gainGemOrange')) moxes |= MoxType.Orange;
        if (gainAll || card.state.sigils.includes('gainGemBlue')) moxes |= MoxType.Blue;
    }
    return moxes;
}

export function getGems({ field, players }: Pick<Fight, 'field' | 'players'>, side: FightSide): number {
    return getMoxes(field[side]) | (players[side].gems ?? 0);
}

export const isMoxCard = (print: CardPrint): boolean => print.tribes?.includes('mox') ?? false;

export function getHeldMoxes(fight: Fight, side: FightSide): number[] {
    const { prints } = rulesets[fight.opts.ruleset];
    const hand = (fight as Partial<Fight<FightSide>>).hands?.[side] ?? [];
    return hand.flatMap((card, i) => isMoxCard(prints[card.print]) ? [i] : []);
}

export function getRadiation(field: Fight['field'], side: FightSide, lane: number): number {
    const across = oppositeSide(side);
    const sources = [field[side][lane - 1], field[side][lane + 1], field[across][lane]];
    return sources.reduce((sum, card) => sum + (card?.state.sigils.filter(sigil => sigil === 'radiotherapy').length ?? 0), 0);
}

export const cannotLose = (field: (Card | null)[]): boolean => field.some(card => card?.state.sigils.includes('plotArmor'));

export const cannotPlay = (field: (Card | null)[], print: CardPrint): boolean =>
    isMoxCard(print) && field.some(card => card?.state.sigils.includes('gemSkeptic'));

export interface SacRules {
    anyCard?: boolean;
    gemsAsBlood?: boolean;
}

export const getSacRules = (field: (Card | null)[], holding?: Card | null): SacRules => ({
    anyCard: holding?.state.sigils.includes('ironGut') ?? false,
    gemsAsBlood: field.some(card => card?.state.sigils.includes('rockCandy')),
});

function getCardBloods(print: CardPrint, card: Card, { anyCard, gemsAsBlood }: SacRules): number {
    const { health, sigils } = card.state;
    const gems = gemsAsBlood && isMoxCard(print) ? getMoxes([card]) : 0;
    const gemBloods = [MoxType.Green, MoxType.Orange, MoxType.Blue].filter(gem => gems & gem).length;
    if (print.noSac && !anyCard) return gemBloods;
    if (sigils.includes('heartyOffering')) return Math.max(gemBloods, health);
    if (sigils.includes('threeSacs')) return Math.max(gemBloods, 3);
    if (sigils.includes('twoSacs')) return Math.max(gemBloods, 2);
    return Math.max(gemBloods, 1);
}

export function getBloods(prints: Record<string, CardPrint>, cards: (Card | null)[], rules: SacRules = {}): number {
    let bloods = 0;
    for (const card of cards) if (card) bloods += getCardBloods(prints[card.print], card, rules);
    return bloods;
}

const FILLS_SPACE_ON_SAC: readonly Sigil[] = ['manyLives', 'frozen', 'dropRubyOnDeath'];

export function getRoomOnSac(field: (Card | null)[], sacs: (Card | null)[]) {
    let room = 0;
    for (const card of field) {
        if (!card) {
            room += 1;
            continue;
        };
        if (sacs.includes(card) && card.state.sigils.some(sigil => FILLS_SPACE_ON_SAC.includes(sigil))) continue;
        if (!sacs.includes(card)) continue;
        room += 1;
    }
    return room;
}

export type CircuitSlot = 'left' | 'circuit' | 'right' | null;
export function getCircuit(prints: Record<string, CardPrint>, field: (Card | null)[]): CircuitSlot[] {
    const circuit = new Array<CircuitSlot>(field.length).fill(null);
    const left = field.findIndex(card => card != null && prints[card.print].conduit);
    const right = field.findLastIndex(card => card != null && prints[card.print].conduit);
    if (left === -1 || left === right) return circuit;
    return circuit.map((_, i) => i > left && i < right ? 'circuit' : i === left ? 'left' : i === right ? 'right' : null);
}
