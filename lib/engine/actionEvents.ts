import { rulesets } from '../defs/prints';
import { sigils } from '../defs/sigils';
import type { Action } from './Actions';
import type { Card, Cost } from './Card';
import { MOX_TYPES } from './constants';
import { ErrorType, FightError } from './Errors';
import type { Event } from './Events';
import { cannotPlay, getBloods, getRoomOnSac, getSacRules } from './field';
import type { Fight, FightSide } from './Fight';
import { canActivate, canAfford, canHammer, canRingBell } from './moves';
import type { FightTick } from './Tick';

const invalid = (message: string) => FightError.create(ErrorType.InvalidAction, message);
const insufficient = (message: string) => FightError.create(ErrorType.InsufficientResources, message);

/** Lanes come straight from players, so they can be any number. */
function isLane(fight: Fight, lane: number) {
    return Number.isInteger(lane) && lane >= 0 && lane < fight.opts.lanes;
}

function getHeldName({ hands, opts }: Fight<FightSide>, side: FightSide, card: number) {
    return rulesets[opts.ruleset].prints[hands[side][card].print].name;
}

function describeCost(cost: Exclude<Cost, { type: 'blood' }>) {
    switch (cost.type) {
        case 'bone': return `${cost.amount} bone(s)`;
        case 'energy': return `${cost.amount} energy`;
        case 'mox': {
            const names = Object.entries(MOX_TYPES).filter(([, gem]) => cost.needs & gem).map(([name]) => name);
            return `${names.join(' + ')} gem(s)`;
        }
    }
}

function payCost(fight: Fight<FightSide>, side: FightSide, cost: Exclude<Cost, { type: 'blood' }>): Event[] {
    if (!canAfford(fight, side, cost)) throw insufficient(`Requires ${describeCost(cost)}`);
    switch (cost.type) {
        case 'bone': return [{ type: 'bones', side, amount: -cost.amount }];
        case 'energy': return [{ type: 'energySpend', side, amount: cost.amount }];
        case 'mox': return [];
    }
}

function checkSacrifices(fight: Fight<FightSide>, side: FightSide, card: Card, amount: number, lanes: number[]) {
    const { prints } = rulesets[fight.opts.ruleset];
    const field = fight.field[side];
    if (new Set(lanes).size !== lanes.length) throw insufficient('Cannot sacrifice the same card twice');

    const sacs = lanes.map(lane => field[lane]);
    if (sacs.some(sac => sac == null)) throw insufficient('Cannot sacrifice a card that is not on the field');

    const rules = getSacRules(field, card);
    const bloods = sacs.map(sac => getBloods(prints, [sac], rules));
    if (sacs.some((sac, i) => prints[sac!.print].noSac && !bloods[i])) throw insufficient('This card cannot be sacrificed');

    const total = bloods.reduce((a, b) => a + b, 0);
    if (total < amount) throw insufficient(`Requires ${amount} sacrifices`);
    // Picking stops once the cost is covered, so some card has to be the one that covered it.
    // A Squirrel then a Black Goat is fine for 2 blood, though the Goat alone would do.
    if (total - Math.max(...bloods) >= amount) throw invalid('You cannot sacrifice more than the required amount');
    if (getRoomOnSac(field, sacs) === 0) throw invalid('There would be no space left to play this card');
}

const actionEvents: {
    [T in Action['type']]: (tick: FightTick, side: FightSide, action: Action<T>) => Event[];
} = {
    draw({ host }, side, { deck }) {
        if (host.decks[side][deck].length === 0) throw invalid('You cannot draw from an empty deck');
        return [{ type: 'draw', side, source: deck }, { type: 'phase', phase: 'play' }];
    },
    play({ fight }, side, { card: idx, lane, sacs }) {
        const card = fight.hands[side][idx];
        if (card == null) throw invalid('You cannot play a card that is not in your hand');

        const print = rulesets[fight.opts.ruleset].prints[card.print];
        const mustPlay = fight.mustPlay[side];
        const events: Event[] = [];
        if (mustPlay == null) {
            if (cannotPlay(fight.field[side], print)) throw invalid('You cannot play another Mox while you have a card with Gem Skeptic');
            if (print.cost?.type === 'blood') {
                if (sacs == null) throw insufficient(`Requires ${print.cost.amount} sacrifices`);
                checkSacrifices(fight, side, card, print.cost.amount, sacs);
                // Comes first, so the card's index in the hand stays right even if one of the deaths changes the hand
                return [
                    { type: 'mustPlay', side, card: idx },
                    ...sacs.map((sac): Event => ({ type: 'perish', pos: [side, sac], cause: 'sac' })),
                ];
            }
            if (print.cost) events.push(...payCost(fight, side, print.cost));
        } else if (mustPlay !== idx) {
            throw invalid(`You must play your ${getHeldName(fight, side, mustPlay)}`);
        }

        if (!isLane(fight, lane)) throw invalid('You cannot play a card off the board');
        if (fight.field[side][lane] != null) throw invalid('You cannot play a card on a taken space');
        return [...events, { type: 'play', card, pos: [side, lane], fromHand: [side, idx] }];
    },
    hammer({ fight }, side, { lane }) {
        if (!canHammer(fight, side)) throw invalid(`You cannot hammer more than ${fight.opts.hammersPerTurn} time(s) per turn`);
        if (fight.mustPlay[side] != null) throw invalid('You must play your card');
        if (fight.field[side][lane] == null) throw invalid('You cannot hammer a lane that is empty');
        return [{ type: 'perish', pos: [side, lane], cause: 'hammer' }];
    },
    bellRing({ fight }, side) {
        if (!canRingBell(fight, side)) throw invalid(`You must play your ${getHeldName(fight, side, fight.mustPlay[side]!)}`);
        return [{ type: 'phase', phase: 'pre-attack' }];
    },
    activate({ fight }, side, { lane, sigil }) {
        const card = fight.field[side][lane];
        if (card == null) throw invalid('You cannot activate a lane that is empty');
        if (!card.state.sigils.includes(sigil)) throw invalid('This card does not have that sigil');
        if (new Set(card.state.sigils.filter(sigil => sigils[sigil].pays)).size > 1 && !canActivate(fight, side, lane, card))
            throw insufficient('You can\'t pay for all of this card\'s sigils.');
        return [{ type: 'activate', pos: [side, lane] }];
    },
};

export function getActionEvents(tick: FightTick, side: FightSide, action: Action): Event[] {
    const getEvents = actionEvents[action.type] as (tick: FightTick, side: FightSide, action: Action) => Event[];
    return getEvents(tick, side, action);
}
