import { getCircuit, getMoxes } from '../../engine/field';
import { MoxType } from '../../engine/constants';
import { ErrorType, FightError } from '../../engine/Errors';
import { positions } from '../../engine/utils';
import { defineSigil } from './define';

// Bones, energy, Mox gems, conduits and activated abilities.
export const resourceSigils = {
    boneDigger: defineSigil({
        name: 'Bone Digger',
        description: 'At the end of the owner\'s turn, this card generates {0} [bones|Bone].',
        params: ['number'],
        runAt: 'field',
        postSettle: {
            phase(event, [bones]) {
                if (event.phase !== 'post-attack') return;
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
        description: '[activate|Activate]: Pay {0} [bones|Bones] to increase the [power|Power] and [health|Health] of this card by {1}.',
        params: ['number', 'number'],
        runAs: 'played',
        preSettleRead: {
            activate(event, [cost, incr]) {
                const [side] = event.pos;
                if (this.tick.fight.players[side].bones < cost) throw FightError.create(ErrorType.InsufficientResources, 'Not enough bones.');
                this.createEvent('bones', {
                    side,
                    amount: -cost,
                });
                this.createEvent('stats', {
                    pos: event.pos,
                    power: this.getPower(event.pos)! + incr,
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
        preSettleRead: {
            activate(event, [cost, incr]) {
                const [side] = event.pos;
                if (this.tick.fight.players[side].energy[0] < cost) throw FightError.create(ErrorType.InsufficientResources, 'Not enough energy.');
                this.createEvent('energySpend', {
                    side,
                    amount: cost,
                });
                this.createEvent('stats', {
                    pos: event.pos,
                    power: this.getPower(event.pos)! + incr,
                    health: this.card.state.health + incr,
                });
            },
        },
    }),
    activatedEnergyToBones: defineSigil({
        name: 'Bonehorn',
        description: '[activate|Activate]: Pay {0} [energy|Energy] to gain {1} [bones|Bone].',
        params: ['number', 'number'],
        runAs: 'played',
        preSettleRead: {
            activate(event, [cost, bones]) {
                const [side] = event.pos;
                if (this.tick.fight.players[side].energy[0] < cost) throw FightError.create(ErrorType.InsufficientResources, 'Not enough energy.');
                this.createEvent('energySpend', {
                    side,
                    amount: cost,
                });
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
        preSettleRead: {
            activate(event, [cost]) {
                const [side] = event.pos;
                if (this.tick.fight.players[side].energy[0] < cost) throw FightError.create(ErrorType.InsufficientResources, 'Not enough energy.');
                this.createEvent('energySpend', {
                    side,
                    amount: cost,
                });
                const power = Math.floor(Math.random() * 6) + 1;
                this.createEvent('stats', {
                    pos: event.pos,
                    power,
                });
            },
        },
    }),
    activatedDrawSkeleton: defineSigil({
        name: 'Disentomb',
        description: '[activate|Activate]: Pay {0} [bones|Bone] to create a(n) {1} in your hand.',
        params: ['number', 'print'],
        runAs: 'played',
        preSettleRead: {
            activate(event, [cost, print]) {
                const [side] = event.pos;
                if (this.tick.fight.players[side].bones < cost) throw FightError.create(ErrorType.InsufficientResources, 'Not enough bones.');
                this.createEvent('bones', {
                    side,
                    amount: -cost,
                });
                this.createEvent('draw', {
                    side,
                    card: this.initCard(print),
                });
            },
        },
    }),
    activatedSacrificeDraw: defineSigil({
        name: 'True Scholar',
        description: '[activate|Activate]: If you have a Blue [mox|gem], destroy this card to draw 3 cards.',
        params: ['number'],
        runAs: 'played',
        preSettleRead: {
            activate(event, [amount]) {
                const [side] = event.pos;
                if (!(getMoxes(this.tick.fight.field[side]) & MoxType.Blue))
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
        preSettleRead: {
            activate(event, [cost, damage]) {
                const [side] = event.pos;
                if (this.tick.fight.players[side].energy[0] < cost) throw FightError.create(ErrorType.InsufficientResources, 'Not enough energy.');
                const targetPos = positions.opposing(event.pos);
                const target = this.getCard(targetPos);
                if (!target) throw FightError.create(ErrorType.InvalidAction, 'Energy Gun must attack a card.');
                this.createEvent('energySpend', {
                    side,
                    amount: cost,
                });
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
        description: 'If this card completes a [circuit] when it\'s owner ends their turn, their max [energy|Energy] is increased by {0}.',
        params: ['number'],
        runAt: 'field',
        postSettle: {
            phase(event) {
                const [side] = this.fieldPos;
                const { turn } = this.tick.fight;
                if (turn.phase !== 'pre-turn' || turn.side !== side) return;
                // TODO: check circuit
                this.createEvent('energy', {
                    side,
                    amount: 0,
                    total: 3,
                });
            },
        },
    }),
    conduitGainPower: defineSigil({
        name: 'Attack Conduit',
        description: 'Other creatures within a [circuit] completed by this card gain 1 [power|Power].',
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
