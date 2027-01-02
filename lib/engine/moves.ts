import { rulesets } from '../defs/prints';
import { Sigil, sigils } from '../defs/sigils';
import { Action, PlayerMessage } from './Actions';
import { type Card, type Cost, getSigilParams } from './Card';
import { DECK_TYPES } from './Deck';
import type { Fight, FightSide } from './Fight';
import { getBloods, getGems, getRoomOnSac, getSacRules, SacRules, cannotPlay } from './field';

/** Whether a card has an ability its owner can use now. Using a card runs all of its activated sigils at once. */
export function canActivate(fight: Fight, side: FightSide, lane: number, card: Card): boolean {
    const ruleset = rulesets[fight.opts.ruleset];
    const activated = [...new Set(card.state.sigils)].filter(sigil => sigils[sigil].canActivate);
    const { bones, energy } = fight.players[side];
    const left = { bones, energy: energy[0] };
    for (const sigil of activated) {
        const { pays } = sigils[sigil];
        if (pays) left[pays] -= Number(getSigilParams(ruleset, card.print, sigil)[0]);
    }
    return left.bones >= 0 && left.energy >= 0 && activated.length > 0 && activated.every(sigil => sigils[sigil].canActivate!(fight, [side, lane], getSigilParams(ruleset, card.print, sigil)));
}

export function canAfford(fight: Fight, side: FightSide, cost: Exclude<Cost, { type: 'blood' }>): boolean {
    const { bones, energy } = fight.players[side];
    switch (cost.type) {
        case 'bone': return bones >= cost.amount;
        case 'energy': return energy[0] >= cost.amount;
        case 'mox': return (getGems(fight, side) & cost.needs) === cost.needs;
    }
}

export function canHammer({ opts: { hammersPerTurn }, players }: Fight, side: FightSide): boolean {
    return hammersPerTurn === -1 || players[side].turnHammers < hammersPerTurn;
}

/** The bell waits for a sacrificed-for card, unless its room is gone, like when a sacrificed card left a Ruby Mox behind. */
export function canRingBell<Side extends FightSide>({ field, mustPlay }: Fight<Side>, side: Side): boolean {
    return mustPlay[side] == null || !field[side].includes(null);
}

/**
 * Every set of lanes that pays for a blood card and leaves room to play it, skipping sets that would still
 * do so with one card fewer.
 */
function getSacrifices(fight: Fight, side: FightSide, amount: number, rules: SacRules): number[][] {
    const { prints } = rulesets[fight.opts.ruleset];
    const field = fight.field[side];
    const lanes = field.flatMap((card, lane) => card && getBloods(prints, [card], rules) > 0 ? [lane] : []);
    const isEnough = (sacs: number[]) => {
        const cards = sacs.map(lane => field[lane]);
        return getBloods(prints, cards, rules) >= amount && getRoomOnSac(field, cards) > 0;
    };

    const sets: number[][] = [];
    for (let mask = 1; mask < 1 << lanes.length; mask++) {
        const sacs = lanes.filter((_, i) => mask & 1 << i);
        if (isEnough(sacs) && !sacs.some(lane => isEnough(sacs.filter(other => other !== lane)))) sets.push(sacs);
    }
    return sets;
}

/**
 * Everything `side` can do now, or nothing if it isn't their move. Works on the host's fight and on what one
 * player can see of it. Sacrificing for a blood card is its own move: it leaves the card as `mustPlay`, and
 * the lane is picked in the next move.
 */
export function getLegalMoves<Side extends FightSide>(fight: Fight<Side>, side: Side): PlayerMessage[] {
    const lanes = [...Array(fight.opts.lanes).keys()];

    if (fight.waitingFor) {
        if (fight.waitingFor.side !== side) return [];
        const { req } = fight.waitingFor;
        switch (req.type) {
            case 'pick': return req.targets.map((_, idx) => ({ type: 'response', res: { type: 'pick', idx } }));
            case 'chooseDraw': return req.choices.map(idx => ({ type: 'response', res: { type: 'chooseDraw', idx } }));
            case 'trade': return req.hand.flatMap(card => req.choices.map(idx => ({ type: 'response', res: { type: 'trade', card, idx } })));
            case 'relocate': return req.cards.flatMap(([side, lane], card) => req.spaces.flatMap(([toSide, toLane], space): PlayerMessage[] => (
                side === toSide && lane !== toLane ? [{ type: 'response', res: { type: 'relocate', move: [card, space] } }] : []
            )));
            default: return [];
        }
    }
    if (fight.turn.side !== side) return [];

    const player = fight.players[side];
    const actions: Action[] = [];
    if (fight.turn.phase === 'draw') {
        for (const deck of DECK_TYPES) if (player.deckSizes[deck] > 0) actions.push({ type: 'draw', deck });
    } else if (fight.turn.phase === 'play') {
        const { prints } = rulesets[fight.opts.ruleset];
        const field = fight.field[side];
        const empty = lanes.filter(lane => !field[lane]);
        const mustPlay = fight.mustPlay[side];

        if (mustPlay != null) {
            for (const lane of empty) actions.push({ type: 'play', card: mustPlay, lane });
        } else {
            for (const [card, held] of fight.hands[side].entries()) {
                const { cost } = prints[held.print];
                if (cannotPlay(field, prints[held.print])) continue;
                if (cost?.type === 'blood') {
                    // The engine ignores the lane until the sacrifice is made
                    for (const sacs of getSacrifices(fight, side, cost.amount, getSacRules(field, held))) actions.push({ type: 'play', card, lane: sacs[0], sacs });
                    continue;
                }
                if (cost && !canAfford(fight, side, cost)) continue;
                for (const lane of empty) actions.push({ type: 'play', card, lane });
            }
            const hammer = canHammer(fight, side);
            for (const lane of lanes) {
                const card = field[lane];
                if (!card) continue;
                if (canActivate(fight, side, lane, card)) {
                    const sigil: Sigil = card.state.sigils.find(sigil => sigils[sigil].canActivate)!;
                    actions.push({ type: 'activate', lane, sigil });
                }
                if (hammer) actions.push({ type: 'hammer', lane });
            }
        }
        if (canRingBell(fight, side)) actions.push({ type: 'bellRing' });
    }
    return actions.map(action => ({ type: 'action', action }));
}
