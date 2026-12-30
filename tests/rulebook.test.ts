import { EntryData, getEntryData, parseEntryTag } from '@/hooks/useRulebook';
import { RULESET_IDS, rulesets } from '@/lib/defs/prints';
import { basePages, statPages, tribePages } from '@/lib/defs/rulebook';
import { isSigil, sigilInfos } from '@/lib/defs/sigils';
import { describe, expect, it } from 'vitest';

describe('rulebook', () => {
    for (const ruleset of RULESET_IDS) {
        const { prints, sigilParams } = rulesets[ruleset];
        const tags = [
            ...Object.keys(basePages),
            ...Object.keys(tribePages).map(id => `tribe:${id}`),
            ...Object.keys(statPages).map(id => `stat:${id}`),
            ...Object.keys(sigilInfos).filter(id => isSigil(id) && (!sigilInfos[id].params || sigilParams[id])).map(id => `sigil:${id}`),
            ...Object.keys(prints).map(id => `print:${id}`),
            ...Object.values(prints).filter(print => typeof print.power !== 'number').map(print => `stat:${print.power}`),
        ];

        it(`${ruleset}: cards with an evolution link to it`, () => {
            for (const [id, print] of Object.entries(prints)) {
                if (!print.evolution) continue;
                const links = getEntryData({ type: 'print', id }, ruleset)!.description.filter(segment => segment.type === 'link');
                expect(links.map(link => link.tag), id).toContain(`print:${print.evolution}`);
            }
        });

        it(`${ruleset}: says which cards can't be sacrificed`, () => {
            for (const [id, print] of Object.entries(prints)) {
                const lines = getEntryData({ type: 'print', id }, ruleset)!.description.filter(segment => segment.type === 'text' && segment.text === 'This card cannot be sacrificed.');
                expect(lines, id).toHaveLength(print.noSac ? 1 : 0);
            }
        });

        it.each(tags)(`${ruleset}: [%s] opens, and so do its links`, tag => {
            const open = (tag: string): EntryData | null => getEntryData(parseEntryTag(tag), ruleset);
            const data = open(tag);
            expect(data).not.toBeNull();
            for (const segment of data!.description.flatMap(segment => segment.type === 'quote' ? segment.content : segment))
                if (segment.type === 'link') expect(open(segment.tag), `link [${segment.tag}]`).not.toBeNull();
        });
    }

    it('shows a card\'s own sigil params', () => {
        const bones = (tag: string) => getEntryData(parseEntryTag(tag), 'imfComp')!.description.find(segment => segment.type === 'value');
        expect(bones('sigil:activatedStatsUp')).toEqual({ type: 'value', text: '3' });
        expect(bones('sigil:activatedStatsUp@gourmage')).toEqual({ type: 'value', text: '2' });
    });
});
