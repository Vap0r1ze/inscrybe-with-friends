import { rulesets } from '../defs/prints';
import { BuffSource, Card, CardPrint, Cost, getBuffSources, getCardPower, initCardFromPrint } from '../engine/Card';
import { FIGHT_SIDES, Fight, FightSide } from '../engine/Fight';
import { LIFE_LEAD } from '../engine/constants';
import { cannotLose, getBloods, getGems, getMoxes, getSacRules } from '../engine/field';
import { oppositeSide } from '../engine/utils';
import { getDirectDamage } from './threat';

/** What each thing in the fight is worth to its owner, in points. */
export interface ScoreWeights {
    life: number;
    /** Per point on the scale. */
    scale: number;
    /** Per point of damage the opponent would deal with the board they start their turn with. */
    threat: number;
    power: number;
    health: number;
    /** Per health of a card that can't attack: it only blocks, and takes up a space. */
    wallHealth: number;
    sigil: number;
    /** Extra per power that would hit the opponent directly. */
    openPower: number;
    /** How much of what a card will evolve into counts already. */
    evolution: number;
    /** Any card in hand. */
    handCard: number;
    /** How much of what a card in hand would be worth on the board counts already, once it can be paid for. */
    handValue: number;
    bone: number;
    maxEnergy: number;
    /** Per colour of gem. */
    gem: number;
}

// Set by hand, then checked by playing against older bots. Random decks are luck heavy, so that takes 1000 games or more
export const DEFAULT_WEIGHTS: ScoreWeights = {
    life: 14,
    scale: 1.6,
    threat: 0.6,
    power: 1.6,
    health: 0.7,
    wallHealth: 0.2,
    sigil: 0.5,
    openPower: 0.8,
    evolution: 0.6,
    handCard: 0.8,
    handValue: 0.35,
    bone: 0.25,
    maxEnergy: 0.4,
    gem: 0.5,
};

// More of these than this doesn't help much
const MAX_USEFUL = { health: 6, handCards: 6, bones: 8 };

export const WIN_SCORE = 1000;
/** For being one attack away from winning. Less than a win, since the other side may still get out of it. */
const NEAR_WIN_SCORE = 100;

/** The side that has lost all its lives, if any. */
export function getLoser(fight: Fight): FightSide | null {
    return FIGHT_SIDES.find(side => fight.players[side].deaths >= fight.opts.lives) ?? null;
}

type Prints = Record<string, Readonly<CardPrint>>;

/** What a card with this power is worth on the board, wherever it stands. */
function scoreBody(prints: Prints, { print, state }: Card, power: number, weights: ScoreWeights): number {
    const { health, sigils } = state;
    const canAttack = power > 0 || typeof state.power !== 'number';
    const now = weights.power * power
        + (canAttack ? weights.health : weights.wallHealth) * Math.min(MAX_USEFUL.health, health)
        + weights.sigil * sigils.length;

    const { evolution } = prints[print];
    if (!evolution || !sigils.includes('evolve')) return now;
    const grown = initCardFromPrint(prints, evolution);
    // Damage carries over when it evolves
    grown.state.health += health - prints[print].health;
    if (grown.state.health <= 0) return now;
    return Math.max(now, now + weights.evolution * (scoreBody(prints, grown, basePower(grown), weights) - now));
}

const basePower = ({ state }: Card) => typeof state.power === 'number' ? state.power : 1;

function scoreHand(prints: Prints, fight: Fight<FightSide>, side: FightSide, weights: ScoreWeights): number {
    const hand = fight.hands[side];
    const { bones, energy } = fight.players[side];
    // What the side can pay with next turn: free cards can still be played first
    const free = hand.filter(card => !prints[card.print].cost);
    const bloods = getBloods(prints, fight.field[side], getSacRules(fight.field[side])) + getBloods(prints, free);
    const fieldMoxes = getGems(fight, side);
    const moxes = fieldMoxes | getMoxes(free);
    /** How close the side is to paying for a card: 1 when it can next turn, less the further off it is. */
    const getPayable = (cost?: Cost): number => {
        switch (cost?.type) {
            case 'blood': return Math.min(1, bloods / cost.amount);
            case 'bone': return Math.min(1, (bones + 1) / cost.amount);
            case 'energy': return Math.max(0, Math.min(1, 1 - (cost.amount - energy[1] - 1) / 4));
            case 'mox': return (moxes & cost.needs) === cost.needs ? 1 : 0.2;
            default: return 1;
        }
    };

    let gems = fieldMoxes;
    const values = hand.map(card => {
        // Another gem of a color it already has only helps once that one is gone
        const given = getMoxes([card]);
        const isSpare = given !== 0 && (given & ~gems) === 0;
        gems |= given;
        if (isSpare) return 0;
        const value = weights.handValue * scoreBody(prints, card, basePower(card), weights);
        return weights.handCard + value * getPayable(prints[card.print].cost);
    });
    values.sort((a, b) => b - a);
    let score = 0;
    for (let i = 0; i < values.length && i < MAX_USEFUL.handCards; i++) score += values[i];
    return score;
}

function scoreSide(fight: Fight<FightSide>, side: FightSide, weights: ScoreWeights, buffSources: BuffSource[]): number {
    const { prints } = rulesets[fight.opts.ruleset];
    const player = fight.players[side];
    const facing = fight.field[oppositeSide(side)];

    let score = weights.scale * fight.points[side]
        - weights.life * player.deaths
        + scoreHand(prints, fight, side, weights)
        + weights.bone * Math.min(MAX_USEFUL.bones, player.bones)
        + weights.maxEnergy * player.energy[1];
    const field = fight.field[side];
    for (let lane = 0; lane < field.length; lane++) {
        const card = field[lane];
        if (!card) continue;
        const power = getCardPower(prints, fight, [side, lane], buffSources) ?? 0;
        score += scoreBody(prints, card, power, weights);
        if (!facing[lane] || card.state.sigils.includes('airborne')) score += weights.openPower * power;
    }
    const moxes = getMoxes(field);
    for (let gem = moxes; gem; gem >>= 1) if (gem & 1) score += weights.gem;
    return score;
}

/** What the attack by the side whose turn it is will be worth to them. Only cards they have yet to play can change it. */
function scoreThreat(fight: Fight<FightSide>, weights: ScoreWeights): number {
    const { side } = fight.turn;
    const them = oppositeSide(side);
    const damage = getDirectDamage(fight, side);
    const lead = fight.points[side] - fight.points[them];
    if (lead + damage < LIFE_LEAD || cannotLose(fight.field[them])) return weights.threat * damage;
    if (fight.players[them].deaths + 1 >= fight.opts.lives) return NEAR_WIN_SCORE;
    // Losing a life also empties the scale
    return weights.life - weights.scale * lead;
}

/** How good the fight looks for `side`: above 0 when it's ahead. */
export function scoreFight(fight: Fight<FightSide>, side: FightSide, weights = DEFAULT_WEIGHTS): number {
    const loser = getLoser(fight);
    if (loser) return loser === side ? -WIN_SCORE : WIN_SCORE;
    const buffSources = getBuffSources(fight);
    return scoreSide(fight, side, weights, buffSources) - scoreSide(fight, oppositeSide(side), weights, buffSources);
}

/**
 * The same once `side` has ended its turn, when it can't stop the opponent's next attack anymore. Counting that attack
 * any earlier makes for worse play: lines that are still being played out would look bad for not blocking yet.
 */
export function scoreTurnEnd(fight: Fight<FightSide>, side: FightSide, weights = DEFAULT_WEIGHTS): number {
    const score = scoreFight(fight, side, weights);
    return getLoser(fight) || fight.turn.side === side ? score : score - scoreThreat(fight, weights);
}
