import { ActionReq, ActionRes } from '../../engine/Actions';
import type { Card } from '../../engine/Card';
import type { ReaderCardContext } from '../../engine/Effects';
import { cardCanPush, isRooted, positions } from '../../engine/utils';
import { SigilDef, defineSigil } from './define';

/** Whether a push from `fromLane` puts a card in `lane`: the pusher moves one space, with every card in a row ahead of it. */
function cardMovesInto(lanes: readonly (Card | null)[], fromLane: number, dx: number, lane: number) {
    if (!cardCanPush(fromLane, dx, [...lanes])) return false;
    for (let i = fromLane; lanes[i]; i += dx) if (i + dx === lane) return true;
    return false;
}

function sentryAttack(ctx: ReaderCardContext) {
    ctx.createEvent('attack', { from: ctx.fieldPos, to: positions.opposing(ctx.fieldPos), damage: 1, hitsSubmerged: true });
}

export function whenFaced(name: string, description: string, react: (ctx: ReaderCardContext) => void): SigilDef<[]> {
    return defineSigil({
        name,
        description,
        runAt: 'field',
        preSettleRead: {
            // Before the cards move, so it can still see which ones will
            push({ from, dx }) {
                const [side, lane] = positions.opposing(this.fieldPos);
                if (from[0] === side && cardMovesInto(this.tick.fight.field[side], from[1], dx, lane)) react(this);
            },
        },
        postSettle: {
            play(event) {
                if (!event.transient && positions.isOpposing(this.fieldPos, event.pos)) react(this);
            },
            move(event) {
                if (event.failed) return;
                const entered = event.swap && this.getCard(event.from) ? [event.to, event.from] : [event.to];
                if (entered.some(pos => positions.isOpposing(this.fieldPos, pos))) react(this);
            },
        },
    });
}

// Attacking, blocking and stat changes.
export const combatSigils = {
    airborne: defineSigil({
        name: 'Airborne',
        description: 'This card will ignore opposing cards and strike an opponent directly.',
        runAs: 'played',
        preSettleWrite: {
            attack(event) { event.direct = true; },
        },
    }),
    mightyLeap: defineSigil({
        name: 'Mighty Leap',
        description: 'This card blocks opposing Airborne creatures.',
        runAfter: ['airborne'],
        runAs: 'attackee',
        preSettleWrite: {
            attack(event) {
                const attacker = this.getCard(event.from)!;
                if (!attacker.state.sigils.includes('airborne')) return;

                event.direct = false;
            },
        },
    }),
    waterborne: defineSigil({
        name: 'Waterborne',
        description: 'On the opponent\'s turn, creatures attacking this card\'s space attack directly.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (event.phase !== 'pre-turn') return;
                const isRowTurn = this.tick.fight.turn.side === this.side;
                const shouldFlip = +isRowTurn ^ +!this.card.state.flipped;
                if (shouldFlip) this.createEvent('flip', { pos: this.fieldPos });
            },
        },
    }),
    waterborneTentacle: defineSigil({
        name: 'Kraken Waterborne',
        description: 'Same as [sigil:waterborne|Waterborne], except that this card becomes a [tribe:tentacle|Tentacle] card when it emerges.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (event.phase !== 'pre-turn') return;

                const isRowTurn = this.tick.fight.turn.side === this.side;
                const shouldFlip = +isRowTurn ^ +!this.card.state.flipped;

                const willEmerge = this.card.state.flipped && shouldFlip;
                transform: if (willEmerge) {
                    const tentacleCards = Object.entries(this.prints).filter(([id, card]) => card.tribes?.includes('tentacle'));
                    const otherTentacleCards = tentacleCards.filter(([id]) => id !== this.card.print);
                    if (!otherTentacleCards.length) break transform;

                    const [tentacleCard] = this.pickRandom(otherTentacleCards);
                    const card = this.initCard(tentacleCard);
                    card.state.flipped = true;
                    this.createEvent('transform', {
                        pos: this.fieldPos,
                        card: card,
                    });
                };

                if (shouldFlip) this.createEvent('flip', { pos: this.fieldPos });
            },
        },
    }),
    voidDamage: defineSigil({
        name: 'Repulsive',
        description: 'If a creature would attack this card, it does not.',
        runAs: 'attackee',
        preSettleWrite: {
            attack() { this.cancel(); },
        },
    }),
    doubleAttack: defineSigil({
        name: 'Double Strike',
        description: 'A card bearing this sigil will strike the opposing space an extra time when attacking.',
        runAs: 'played',
        preSettleWrite: {
            triggerAttack(event) {
                this.cancelDefault();
                this.createEvent('attack', {
                    from: event.pos,
                    to: positions.opposing(event.pos),
                });
                this.createEvent('attack', {
                    from: event.pos,
                    to: positions.opposing(event.pos),
                });
            },
        },
    }),
    bistrike: defineSigil({
        name: 'Bifurcated Strike',
        description: 'This card will strike each opposing space to the left and right of the spaces across it.',
        runAs: 'played',
        preSettleWrite: {
            triggerAttack(event) {
                this.cancelDefault();
                const [side, lane] = positions.opposing(event.pos);
                this.createEvent('attack', { from: event.pos, to: [side, lane - 1] });
                this.createEvent('attack', { from: event.pos, to: [side, lane + 1] });
            },
        },
    }),
    tristrike: defineSigil({
        name: 'Trifurcated Strike',
        description: 'This card will deal damage to the opposing spaces left, right, and opposite of it.',
        runAs: 'played',
        preSettleWrite: {
            triggerAttack(event) {
                this.cancelDefault();
                const [side, lane] = positions.opposing(event.pos);
                this.createEvent('attack', { from: event.pos, to: [side, lane - 1] });
                this.createEvent('attack', { from: event.pos, to: [side, lane] });
                this.createEvent('attack', { from: event.pos, to: [side, lane + 1] });
            },
        },
    }),
    sniper: defineSigil({
        name: 'Sniper',
        description: 'You may choose which opposing spaces this card strikes.',
        prompt: 'Choose a space to strike',
        runAs: 'played',
        preSettleWrite: {
            triggerAttack(event) {
                this.cancelDefault();
            },
        },
        requests: {
            triggerAttack: {
                callFor(event) {
                    const [side] = positions.opposing(event.pos);
                    return [this.side, { type: 'pick', overlay: 'target', targets: this.tick.fight.field[side].map((_, lane) => [side, lane]) }];
                },
                onResponse(event, res: ActionRes<'pick'>, req: ActionReq<'pick'>) {
                    this.createEvent('attack', {
                        from: event.pos,
                        to: req.targets[res.idx],
                        damage: this.getPower(event.pos)!,
                    });
                },
            },
        },
    }),
    deathTouch: defineSigil({
        name: 'Death Touch',
        description: 'This card instantly kills any card it damages.',
        runAs: 'played',
        preSettleRead: {
            attack(event) {
                if (event.direct) return;
                const target = this.getCard(event.to);
                if (!target) return;
                if (target.state.sigils.includes('stone')) return;
                this.createEvent('perish', {
                    pos: event.to,
                    cause: 'death-touch',
                });
            },
        },
    }),
    stone: defineSigil({
        name: 'Made of Stone',
        description: 'A card bearing this sigil is immune to the effects of Death Touch and Stinky.',
    }),
    sharp: defineSigil({
        name: 'Sharp Quills',
        description: 'Once this card is struck, the striker is dealt 1 damage.',
        runAs: 'attackee',
        preSettleRead: {
            attack(event) {
                if (this.card.state.health === 0) return;
                this.createEvent('attack', {
                    from: this.fieldPos,
                    to: event.from,
                    damage: 1,
                    hitsSubmerged: true,
                    retaliation: true,
                });
            },
        },
    }),
    sentry: whenFaced('Sentry', 'When a card is played in or moves into the space opposing this card, it is dealt 1 damage.', sentryAttack),
    brittle: defineSigil({
        name: 'Brittle',
        description: 'After attacking, this card perishes.',
        runAs: 'played',
        preSettleRead: {
            attack(event) {
                this.createEvent('perish', { pos: event.from, cause: 'attack' });
            },
        },
    }),
    vampiric: defineSigil({
        name: 'Bloodsucker',
        description: 'When this card damages another, it gains {0} [health|Health].',
        params: ['number'],
        // Sharp Quills hits back first, so it can kill this card before it heals
        runAfter: ['sharp'],
        runAs: 'played',
        preSettleRead: {
            attack(event, [amount]) {
                if (event.direct || !this.getCard(event.to)) return;
                this.createEvent('heal', { pos: this.fieldPos, amount });
            },
        },
    }),
    leader: defineSigil({
        name: 'Leader',
        description: 'Creatures adjacent to this card gain 1 [power|Power].',
        buffs: ['incrAdjPower'],
    }),
    stinky: defineSigil({
        name: 'Stinky',
        description: 'The creature opposing this card loses 1 [power|Power].',
        buffs: ['decrOppPower'],
    }),
    chaseAttack: defineSigil({
        name: 'Burrower',
        description: 'This card will move to any empty space that is attacked by an enemy to block it. It only blocks Airborne creatures if it has Mighty Leap.',
        runAt: 'field',
        preSettleWrite: {
            attack(event) {
                // TODO: centralize this logic
                if (event.direct && !this.card.state.sigils.includes('mightyLeap')) return;
                if (event.to[0] !== this.side) return;
                const target = this.getCard(event.to);
                if (target || isRooted(this.card)) return;

                this.prependEvent('move', {
                    from: this.fieldPos,
                    to: event.to,
                });
            },
        },
    }),
    chaseOpposingPlay: defineSigil({
        name: 'Guardian',
        description: 'When an opposing card is played opposite an empty space, this card moves to that space.',
        runAt: 'field',
        preSettleRead: {
            play(event) {
                if (event.pos[0] === this.side || event.pos[1] === this.fieldPos[1]) return;
                this.createEvent('move', {
                    from: this.fieldPos,
                    to: positions.opposing(event.pos),
                });
            },
        },
    }),
};
