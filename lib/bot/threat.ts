import { rulesets } from '../defs/prints';
import { BuffSource, getCardPower } from '../engine/Card';
import { Fight, FightSide } from '../engine/Fight';
import { oppositeSide } from '../engine/utils';

/** The spaces a card strikes, in order. */
function getStrikes(sigils: readonly string[], lane: number): number[] {
    if (sigils.includes('tristrike') || sigils.includes('areaOfEffect')) return [lane - 1, lane, lane + 1];
    if (sigils.includes('bistrike')) return [lane - 1, lane + 1];
    if (sigils.includes('doubleAttack')) return [lane, lane];
    return [lane];
}

/**
 * How much damage `side` would deal directly if it attacked with the board as it is now. This follows the sigils that
 * decide what gets blocked, but not the ones that change the board halfway, so it's an estimate.
 */
export function getDirectDamage(fight: Fight<FightSide>, side: FightSide, buffSources?: BuffSource[]): number {
    const { prints } = rulesets[fight.opts.ruleset];
    const { lanes } = fight.opts;
    // A submerged card blocks nothing
    const blockers = fight.field[oppositeSide(side)].map(card => card && !card.state.flipped
        ? { health: card.state.health, sigils: card.state.sigils }
        : null);

    let direct = 0;
    for (const [lane, card] of fight.field[side].entries()) {
        const power = card && getCardPower(prints, fight, [side, lane], buffSources);
        if (!power) continue;
        const { sigils } = card.state;
        if (sigils.includes('nutty') || sigils.includes('shackled')) continue;
        const isAirborne = sigils.includes('airborne');
        const isOpen = (target: number) => !blockers[target] || isAirborne && !blockers[target].sigils.includes('mightyLeap');

        let strikes = getStrikes(sigils, lane);
        if (sigils.includes('sniper')) {
            const open = blockers.findIndex((_, target) => isOpen(target));
            strikes = [open < 0 ? lane : open];
        }
        for (const target of strikes) {
            if (target < 0 || target >= lanes) continue;
            if (!blockers[target]) {
                // A Burrower comes over to block an empty space
                const burrower = blockers.findIndex(blocker => blocker?.sigils.includes('chaseAttack'));
                if (burrower >= 0) [blockers[target], blockers[burrower]] = [blockers[burrower], null];
            }
            if (isOpen(target)) {
                direct += power;
                continue;
            }
            const blocker = blockers[target]!;
            if (blocker.sigils.includes('voidDamage')) continue;
            blocker.health -= sigils.includes('deathTouch') && !blocker.sigils.includes('stone') ? Infinity : power;
            if (blocker.health <= 0) blockers[target] = null;
        }
    }
    return direct;
}
