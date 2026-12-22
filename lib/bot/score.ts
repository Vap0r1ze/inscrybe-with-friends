import { rulesets } from '../defs/prints';
import { getCardPower } from '../engine/Card';
import { FIGHT_SIDES, Fight, FightSide } from '../engine/Fight';
import { getMoxes } from '../engine/field';
import { oppositeSide } from '../engine/utils';

/** What each thing on the board is worth to its owner, in points. */
export interface ScoreWeights {
    life: number;
    /** Per point on the scale. */
    scale: number;
    power: number;
    health: number;
    sigil: number;
    /** Extra per power that would hit the opponent directly. */
    openPower: number;
    handCard: number;
    bone: number;
    maxEnergy: number;
    /** Per colour of gem. */
    gem: number;
}

// First guesses, set by hand
export const DEFAULT_WEIGHTS: ScoreWeights = {
    life: 14,
    scale: 1.6,
    power: 1.6,
    health: 0.7,
    sigil: 0.5,
    openPower: 0.8,
    handCard: 1,
    bone: 0.25,
    maxEnergy: 0.4,
    gem: 0.5,
};

// More of these than this doesn't help much
const MAX_USEFUL = { health: 6, handCards: 6, bones: 8 };

export const WIN_SCORE = 1000;

/** The side that has lost all its lives, if any. */
export function getLoser(fight: Fight): FightSide | null {
    return FIGHT_SIDES.find(side => fight.players[side].deaths >= fight.opts.lives) ?? null;
}

function scoreSide(fight: Fight<FightSide>, side: FightSide, weights: ScoreWeights): number {
    const { prints } = rulesets[fight.opts.ruleset];
    const player = fight.players[side];
    const facing = fight.field[oppositeSide(side)];

    let score = weights.scale * fight.points[side]
        - weights.life * player.deaths
        + weights.handCard * Math.min(MAX_USEFUL.handCards, player.handSize)
        + weights.bone * Math.min(MAX_USEFUL.bones, player.bones)
        + weights.maxEnergy * player.energy[1];
    for (const [lane, card] of fight.field[side].entries()) {
        if (!card) continue;
        const power = getCardPower(prints, fight, [side, lane]) ?? 0;
        const { health, sigils } = card.state;
        score += weights.power * power
            + weights.health * Math.min(MAX_USEFUL.health, health)
            + weights.sigil * sigils.length;
        if (!facing[lane] || sigils.includes('airborne')) score += weights.openPower * power;
    }
    const moxes = getMoxes(fight.field[side]);
    for (let gem = moxes; gem; gem >>= 1) if (gem & 1) score += weights.gem;
    return score;
}

/** How good the fight looks for `side`: above 0 when it's ahead. */
export function scoreFight(fight: Fight<FightSide>, side: FightSide, weights = DEFAULT_WEIGHTS): number {
    const loser = getLoser(fight);
    if (loser) return loser === side ? -WIN_SCORE : WIN_SCORE;
    return scoreSide(fight, side, weights) - scoreSide(fight, oppositeSide(side), weights);
}
