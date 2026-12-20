// Imported before prints on purpose: this used to crash with a circular import.
import { isSigil, sigilInfos, sigils } from '@/lib/defs/sigils';
import { RULESET_IDS, rulesets } from '@/lib/defs/prints';
import { describe, expect, it } from 'vitest';

describe('rulesets', () => {
    for (const id of RULESET_IDS) {
        const { prints, sigilParams } = rulesets[id];

        it(`${id}: sigil params name real sigils and match their param types`, () => {
            for (const [sigil, params] of Object.entries(sigilParams)) {
                expect(isSigil(sigil), `unknown sigil ${sigil}`).toBe(true);
                if (!isSigil(sigil)) continue;
                const types = sigilInfos[sigil].params ?? [];
                expect(params, `param count for ${sigil}`).toHaveLength(types.length);
                types.forEach((type, i) => {
                    if (type === 'print')
                        expect(Object.hasOwn(prints, params[i]), `${sigil} references invalid print ${params[i]}`).toBe(true);
                });
            }
        });

        it(`${id}: every sigil with params has them set`, () => {
            const used = new Set(Object.values(prints).flatMap(print => print.sigils ?? []));
            for (const sigil of used) {
                if (!isSigil(sigil) || !sigilInfos[sigil].params?.length) continue;
                expect(Object.hasOwn(sigilParams, sigil), `${sigil} is used but has no params in ${id}`).toBe(true);
            }
        });
    }
});

describe('sigils', () => {
    it('runAfter only names real sigils', () => {
        for (const [id, def] of Object.entries(sigils)) {
            for (const after of def.runAfter ?? [])
                expect(isSigil(after), `${id} runs after unknown sigil ${after}`).toBe(true);
        }
    });
});
