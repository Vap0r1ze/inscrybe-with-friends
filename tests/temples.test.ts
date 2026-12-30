import { describe, expect, it } from 'vitest';
import { rulesets } from '@/lib/defs/prints';
import { comparePrints, getTemplePrints, hasTemples } from '@/lib/defs/temples';
import { CardPrint } from '@/lib/engine/Card';

const print = (name: string, changes: Partial<CardPrint> = {}): CardPrint => ({ name, health: 1, power: 0, ...changes });

describe('temple sections', () => {
    it('sorts by rarity, then the highest cost, then name', () => {
        const cards = [
            print('Squirrel', { abundant: true }),
            print('Free'),
            print('One Gem', { cost: { type: 'mox', needs: 4 } }),
            print('Two Gems', { cost: { type: 'mox', needs: 5 } }),
            print('Bison', { cost: { type: 'blood', amount: 2 } }),
            print('Adder', { cost: { type: 'blood', amount: 2 } }),
            print('Cheap Rare', { rare: true }),
            print('Rare', { rare: true, cost: { type: 'blood', amount: 3 } }),
        ];
        expect(cards.sort(comparePrints).map(card => card.name)).toEqual([
            'Rare', 'Cheap Rare', 'Adder', 'Bison', 'Two Gems', 'One Gem', 'Free', 'Squirrel',
        ]);
    });

    it('holds every card that can be in a deck once', () => {
        const ids = getTemplePrints('rescrypted').flatMap(section => section.ids);
        const { prints } = rulesets.rescrypted;
        expect(ids.sort()).toEqual(Object.keys(prints).filter(id => !prints[id].banned).sort());
    });

    it('is only for rulesets with a temple limit', () => {
        expect(hasTemples('rescrypted')).toBe(true);
        expect(hasTemples('vanilla')).toBe(false);
        expect(hasTemples('imfComp')).toBe(false);
    });
});
