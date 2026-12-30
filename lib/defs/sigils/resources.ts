import { getCircuit, getGems } from '../../engine/field';
import { MoxType } from '../../engine/constants';
import { ErrorType, FightError } from '../../engine/Errors';
import { positions } from '../../engine/utils';
import type { Card } from '../../engine/Card';
import type { ReaderCardContext } from '../../engine/Effects';
import type { Fight, FightSide } from '../../engine/Fight';
import { defineSigil, isOwnerTurnEnd, type Resource } from './define';

export function canPay(fight: Fight, side: FightSide, resource: Resource, cost: number) {
    const { bones, energy } = fight.players[side];
    return (resource === 'bones' ? bones : energy[0]) >= cost;
}

/** Spends an activated sigil's cost, or throws if its owner can't afford it. */
export function payCost(ctx: ReaderCardContext, side: FightSide, resource: Resource, cost: number) {
    if (!canPay(ctx.tick.fight, side, resource, cost)) throw FightError.create(ErrorType.InsufficientResources, `Not enough ${resource}.`);
    if (resource === 'bones') ctx.createEvent('bones', { side, amount: -cost });
    else ctx.createEvent('energySpend', { side, amount: cost });
}

const hasBlueGem = (fight: Fight, side: FightSide) => (getGems(fight, side) & MoxType.Blue) !== 0;

const canGrow = (card: Readonly<Card> | null, max: number | null) => max == null || typeof card?.state.power !== 'number' || card.state.power < max;
const hasUses = (card: Readonly<Card> | null, max: number | null) => max == null || (card?.state.uses ?? 0) < max;

// Bones, energy, Mox gems, conduits and activated abilities.
export const resourceSigils = {
    boneDigger: defineSigil({
        name: 'Bone Digger',
        description: 'At the end of the owner\'s turn, this card generates {0} [bones|Bone].',
        params: ['number'],
        runAt: 'field',
        postSettle: {
            phase(event, [bones]) {
                if (!isOwnerTurnEnd(this, event)) return;
                this.createEvent('bones', {
                    side: this.side,
                    amount: bones,
                });
            },
        },
    }),
    gainBattery: defineSigil({
        name: 'Battery Bearer',
        description: 'When this card is played, you gain an [energy|Energy Cell].',
        runAs: 'played',
        postSettle: {
            play() {
                this.createEvent('energy', {
                    side: this.side,
                    total: 1,
                    amount: 1,
                });
            },
        },
    }),
    buffGems: defineSigil({
        name: 'Gem Animator',
        description: '[tribe:mox|Mox] cards on the owner\'s side of the board gain 1 Power.',
        buffs: ['incrMoxPower'],
    }),
    gainGemAll: defineSigil({
        name: 'Great Mox',
        description: 'While this card is on the board, it provides all 3 [mox|Gems] to its owner.',
    }),
    gainGemGreen: defineSigil({
        name: 'Green Mox',
        description: 'While this card is on the board, it provides a Green [mox|Gem].',
    }),
    gainGemOrange: defineSigil({
        name: 'Orange Mox',
        description: 'While this card is on the board, it provides an Orange [mox|Gem].',
    }),
    gainGemBlue: defineSigil({
        name: 'Blue Mox',
        description: 'While this card is on the board, it provides a Blue [mox|Gem].',
    }),
    activatedStatsUp: defineSigil({
        name: 'Enlarge',
        description: '[activate|Activate]: Pay {0} [bones|Bones] to increase the [power|Power] and [health|Health] of this card by {1}{2|, to a maximum of #}.',
        params: ['number', 'number', 'limit'],
        runAs: 'played',
        pays: 'bones',
        canActivate: (fight, [side, lane], [cost, , max]) => canPay(fight, side, 'bones', cost) && canGrow(fight.field[side][lane], max),
        preSettleRead: {
            activate(event, [cost, incr, max]) {
                const [side] = event.pos;
                if (!canGrow(this.card, max)) throw FightError.create(ErrorType.InvalidAction, 'This card can\'t grow any more.');
                payCost(this, side, 'bones', cost);
                this.createEvent('stats', {
                    pos: event.pos,
                    power: this.getBasePower(event.pos)! + incr,
                    health: this.card.state.health + incr,
                });
            },
        },
    }),
    activatedStatsUpEnergy: defineSigil({
        name: 'Stimulate',
        description: '[activate|Activate]: Pay {0} [energy|Energy] to increase the [power|Power] and [health|Health] of this card by {1}.',
        params: ['number', 'number'],
        runAs: 'played',
        pays: 'energy',
        canActivate: (fight, [side], [cost]) => canPay(fight, side, 'energy', cost),
        preSettleRead: {
            activate(event, [cost, incr]) {
                const [side] = event.pos;
                payCost(this, side, 'energy', cost);
                this.createEvent('stats', {
                    pos: event.pos,
                    power: this.getBasePower(event.pos)! + incr,
                    health: this.card.state.health + incr,
                });
            },
        },
    }),
    activatedEnergyToBones: defineSigil({
        name: 'Bonehorn',
        description: '[activate|Activate]: Pay {0} [energy|Energy] to gain {1} [bones|Bone]{2|, up to # times per turn}.',
        params: ['number', 'number', 'limit'],
        runAs: 'played',
        pays: 'energy',
        canActivate: (fight, [side, lane], [cost, , max]) => canPay(fight, side, 'energy', cost) && hasUses(fight.field[side][lane], max),
        preSettleRead: {
            activate(event, [cost, bones, max]) {
                const [side] = event.pos;
                if (!hasUses(this.card, max)) throw FightError.create(ErrorType.InvalidAction, `You can only use this ${max} times per turn.`);
                if (max != null) this.createEvent('count', { pos: event.pos, what: 'uses' });
                payCost(this, side, 'energy', cost);
                this.createEvent('bones', {
                    side,
                    amount: bones,
                });
            },
        },
    }),
    activatedDiceRollEnergy: defineSigil({
        name: 'Power Dice',
        description: '[activate|Activate]: Pay {0} [energy|Energy] to set the [power|Power] of this card randomly between 1 and 6.',
        params: ['number'],
        runAs: 'played',
        pays: 'energy',
        canActivate: (fight, [side], [cost]) => canPay(fight, side, 'energy', cost),
        preSettleRead: {
            activate(event, [cost]) {
                const [side] = event.pos;
                payCost(this, side, 'energy', cost);
                const power = this.pickRandom([1, 2, 3, 4, 5, 6]);
                this.createEvent('stats', {
                    pos: event.pos,
                    power,
                });
            },
        },
    }),
    activatedDrawSkeleton: defineSigil({
        name: 'Disentomb',
        description: '[activate|Activate]: Pay {0} [bones|Bones] to create a(n) {1} in your hand.',
        params: ['number', 'print'],
        runAs: 'played',
        pays: 'bones',
        canActivate: (fight, [side], [cost]) => canPay(fight, side, 'bones', cost),
        preSettleRead: {
            activate(event, [cost, print]) {
                const [side] = event.pos;
                payCost(this, side, 'bones', cost);
                this.createEvent('draw', {
                    side,
                    card: this.initCard(print),
                });
            },
        },
    }),
    activatedSacrificeDraw: defineSigil({
        name: 'True Scholar',
        description: '[activate|Activate]: If you have a Blue [mox|gem], destroy this card to draw {0} cards.',
        params: ['number'],
        runAs: 'played',
        canActivate: (fight, [side]) => hasBlueGem(fight, side),
        preSettleRead: {
            activate(event, [amount]) {
                const [side] = event.pos;
                if (!hasBlueGem(this.tick.fight, side))
                    throw FightError.create(ErrorType.InsufficientResources, 'Requires a blue gem.');

                this.createEvent('perish', {
                    pos: event.pos,
                    cause: 'attack',
                });
                for (let i = 0; i < amount; i++) {
                    this.createEvent('draw', {
                        side,
                        source: 'main',
                    });
                }
            },
        },
    }),
    activatedDealDamage: defineSigil({
        name: 'Energy Gun',
        description: '[activate|Activate]: Pay {0} [energy|Energy] to deal {1} damage to the space across from this card.',
        params: ['number', 'number'],
        runAs: 'played',
        pays: 'energy',
        canActivate: (fight, pos, [cost]) => {
            const [side, lane] = positions.opposing(pos);
            return fight.field[side][lane] != null && canPay(fight, pos[0], 'energy', cost);
        },
        preSettleRead: {
            activate(event, [cost, damage]) {
                const [side] = event.pos;
                const targetPos = positions.opposing(event.pos);
                if (!this.getCard(targetPos)) throw FightError.create(ErrorType.InvalidAction, 'Energy Gun must attack a card.');
                payCost(this, side, 'energy', cost);
                this.createEvent('shoot', {
                    from: event.pos,
                    to: targetPos,
                    damage,
                });
            },
        },
    }),
    conduitGainEnergy: defineSigil({
        name: 'Energy Conduit',
        description: 'If this card completes a [circuit] when its owner ends their turn, their max [energy|Energy] is increased by {0}.',
        params: ['number'],
        runAt: 'field',
        postSettle: {
            phase(event, [maxEnergy]) {
                if (!isOwnerTurnEnd(this, event)) return;
                const [side, lane] = this.fieldPos;
                const circuit = getCircuit(this.prints, this.tick.fight.field[side]);
                if (!circuit[lane]) return;
                this.createEvent('energy', {
                    side,
                    amount: 0,
                    total: maxEnergy,
                });
            },
        },
    }),
    conduitGainPower: defineSigil({
        name: 'Attack Conduit',
        description: 'Creatures within a [circuit] completed by this card gain 1 [power|Power].',
        buffs: ['incrCircuitPower'],
    }),
    conduitSpawner: defineSigil({
        name: 'Spawn Conduit',
        description: 'If this card creates a [circuit], a(n) {0} is played in each empty space inside this card\'s circuit at the end of the owner\'s turn.',
        params: ['print'],
        runAt: 'field',
        preSettleRead: {
            phase(event, [print]) {
                const [side] = this.fieldPos;
                const { turn, field, opts } = this.tick.fight;
                if (event.phase !== 'post-attack' || turn.side !== side) return;
                const circuit = getCircuit(this.prints, field[side]);
                for (let lane = 0; lane < opts.lanes; lane++) {
                    if (circuit[lane] !== 'circuit') continue;
                    this.createEvent('play', {
                        card: this.initCard(print),
                        pos: [side, lane],
                    });
                }
            },
        },
    }),
};
