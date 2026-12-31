import { describe, expect, it } from 'vitest';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { comparePrints, getTemplePrints } from '@/lib/defs/temples';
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

    it('sorts cards with as many gems by color, then name', () => {
        const mox = (name: string, needs: number) => print(name, { cost: { type: 'mox', needs } });
        const cards = [
            mox('Blue', 4), mox('Orange', 2), mox('Zebra Green', 1), mox('Green', 1),
            mox('Orange Blue', 6), mox('Green Blue', 5), mox('Green Orange', 3), mox('All', 7),
            print('Middle', { cost: { type: 'bone', amount: 1 } }),
        ];
        expect(cards.sort(comparePrints).map(card => card.name)).toEqual([
            'All', 'Green Orange', 'Green Blue', 'Orange Blue', 'Middle', 'Green', 'Zebra Green', 'Orange', 'Blue',
        ]);
    });

    it.each(Object.keys(rulesets) as RulesetId[])('holds every card that can be in a %s deck once', ruleset => {
        const ids = getTemplePrints(ruleset).flatMap(section => section.ids);
        const { prints } = rulesets[ruleset];
        expect(ids.sort()).toEqual(Object.keys(prints).filter(id => !prints[id].banned).sort());
    });
});
