import type { Card, CardPrint } from './Card';
import { MoxType } from './constants';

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

export function getBloods(prints: Record<string, CardPrint>, cards: (Card | null)[]): number {
    let bloods = 0;
    for (const card of cards) {
        if (!card) continue;
        const print = prints[card.print];
        if (print.noSac) continue;
        if (card.state.sigils.includes('threeSacs')) bloods += 3;
        else if (card.state.sigils.includes('twoSacs')) bloods += 2;
        else bloods += 1;
    }
    return bloods;
}

export function getRoomOnSac(field: (Card | null)[], sacs: (Card | null)[]) {
    let room = 0;
    for (const card of field) {
        if (!card) {
            room += 1;
            continue;
        };
        if (sacs.includes(card) && card.state.sigils.includes('manyLives')) continue;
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
