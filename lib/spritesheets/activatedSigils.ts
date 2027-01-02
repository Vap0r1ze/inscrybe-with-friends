import { Spritesheet } from '.';

export const ActivatedSigilSprites: Spritesheet = {
    path: '/assets/gbc/activated_sigils.png',
    size: [116, 45],
    tiled: {
        tileSize: [22, 10],
        borderWidth: { out: 1, in: 1 },
    },
    sprites: {
        activatedDealDamage: [0, 0],
        activatedDiceRollBone: [1, 0],
        activatedDiceRollEnergy: [2, 0],
        activatedDrawSkeleton: [3, 0],
        activatedEnergyToBones: [4, 0],
        activatedHeal: [0, 1],
        activatedSacrificeDraw: [1, 1],
        activatedStatsUp: [2, 1],
        activatedStatsUpEnergy: [3, 1],
        activatedSacrificeGems: [0, 3],
        activatedTrade: [1, 3],
        activatedSacrificeHealth: [2, 3],
        activatedReflect: [3, 3],

        // For other costs or amounts than the ones drawn above, see getSigilButtonSprite
        activatedStatsUp_3_1: [4, 1],
        activatedDiceRollEnergy_2: [0, 2],
        activatedDrawSkeleton_2: [1, 2],
        activatedEnergyToBones_1_1: [2, 2],
        activatedSacrificeDraw_4: [3, 2],
        activatedEnergyToBones_2_2: [4, 2],
    },
};

/** The picture for a sigil with these params, or its usual one if they don't have their own. */
export function getSigilButtonSprite(sigil: string, params: readonly unknown[] = []) {
    const name = [sigil, ...params.filter(param => typeof param === 'number').slice(0, 2)].join('_');
    return Object.hasOwn(ActivatedSigilSprites.sprites, name) ? name : sigil;
}
