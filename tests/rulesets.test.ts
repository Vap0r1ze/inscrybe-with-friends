// Imported before prints on purpose: this used to crash with a circular import.
import { isSigil, sigilInfos, sigils } from '@/lib/defs/sigils';
import { RULESET_IDS, rulesets } from '@/lib/defs/prints';
import { describe, expect, it } from 'vitest';
import { ActivatedSigilSprites, getSigilButtonSprite } from '@/lib/spritesheets/activatedSigils';
import { getSigilParams } from '@/lib/engine/Card';
import { scenario } from './harness';

describe('rulesets', () => {
    for (const id of RULESET_IDS) {
        const { prints, sigilParams } = rulesets[id];

        it(`${id}: sigil params name real sigils and match their param types`, () => {
            const cardParams = Object.values(prints).flatMap(print => Object.entries(print.sigilParams ?? {}));
            for (const [sigil, params = []] of [...Object.entries(sigilParams), ...cardParams]) {
                expect(isSigil(sigil), `unknown sigil ${sigil}`).toBe(true);
                if (!isSigil(sigil)) continue;
                const types = sigilInfos[sigil].params ?? [];
                expect(params, `param count for ${sigil}`).toHaveLength(types.length);
                types.forEach((type, i) => {
                    if (type === 'print')
                        expect(typeof params[i] === 'string' && Object.hasOwn(prints, params[i]), `${sigil} references invalid print ${params[i]}`).toBe(true);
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

describe('Green Mage', () => {
    const field = { player: ['greenMage', 'moxG', 'moxO', 'gemModule'] };

    it('counts every Mox card in imfComp', () => {
        expect(scenario({ ruleset: 'imfComp', field }).powerAt('player', 0)).toBe(3);
    });

    it('only counts green gems in vanilla', () => {
        expect(scenario({ ruleset: 'vanilla', field }).powerAt('player', 0)).toBe(2);
    });
});

describe('ability buttons', () => {
    // What each picture shows. The buttons used to show the wrong cost for four cards
    const DRAWN: Record<string, number[]> = {
        activatedDealDamage: [1, 1],
        activatedDiceRollEnergy: [1],
        activatedDrawSkeleton: [1],
        activatedEnergyToBones: [1, 3],
        activatedSacrificeDraw: [3],
        activatedReflect: [3],
        activatedSacrificeGems: [],
        activatedSacrificeHealth: [2],
        activatedStatsUp: [2, 1],
        activatedStatsUpEnergy: [3, 1],
        activatedTrade: [],
    };

    for (const id of RULESET_IDS) it(`${id}: show what each card's sigil does`, () => {
        for (const [printId, { sigils = [] }] of Object.entries(rulesets[id].prints)) {
            for (const sigil of sigils.filter(sigil => sigil.startsWith('activated') && Object.hasOwn(ActivatedSigilSprites.sprites, sigil))) {
                const params = (getSigilParams(rulesets[id], printId, sigil) ?? []).filter(param => typeof param === 'number').slice(0, 2);
                const sprite = getSigilButtonSprite(sigil, params);
                expect(Object.hasOwn(ActivatedSigilSprites.sprites, sprite), sprite).toBe(true);
                if (sprite === sigil) expect(params, `${printId}'s ${sigil}`).toEqual(DRAWN[sigil]);
            }
        }
    });
});
