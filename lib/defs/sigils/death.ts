import { positions } from '../../engine/utils';
import { ReaderCardContext } from '../../engine/Effects';
import type { PrintId } from '../prints';
import { defineSigil } from './define';

function perishWithoutMox(ctx: ReaderCardContext) {
    const [side] = ctx.fieldPos;
    const hasMox = ctx.tick.fight.field[side].some(card => card && ctx.prints[card.print].tribes?.includes('mox'));
    if (!hasMox) ctx.createEvent('perish', { pos: ctx.fieldPos, cause: 'attack' });
}

// Sacrifices, deaths and what they leave behind.
export const deathSigils = {
    boneless: defineSigil({
        name: 'Boneless',
        description: 'When a card bearing this sigil dies, no [bones] are awarded.',
    }),
    fourBones: defineSigil({
        name: 'Bone King',
        description: 'When this card dies, 4 [bones|Bones] are awarded instead of 1.',
        runAs: 'played',
        preSettleWrite: {
            perish() {
                this.cancelDefault();
                this.createEvent('bones', {
                    side: this.side,
                    amount: 4,
                });
            },
        },
    }),
    manyLives: defineSigil({
        name: 'Many Lives',
        description: 'When this card is sacrificed, it does not perish.',
        runAs: 'played',
        preSettleWrite: {
            perish(event) {
                if (event.cause === 'sac') this.cancel();
            },
        },
    }),
    twoSacs: defineSigil({
        name: 'Noble Sacrifice',
        description: 'This card counts as 2 [blood|Blood] rather than 1 [blood|Blood] when sacrificed.',
    }),
    threeSacs: defineSigil({
        name: 'Worthy Sacrifice',
        description: 'This card counts as 3 [blood|Blood] rather than 1 [blood|Blood] when sacrificed.',
    }),
    frozen: defineSigil({
        name: 'Frozen Away',
        description: 'When this card perishes, the creature inside takes its place.',
        evolutionLabel: 'Contains',
        runAfter: ['doubleDeath'],
        runAs: 'played',
        preSettleRead: {
            perish(event) {
                if (event.cause === 'sac') return;
                const { evolution = 'opossum' satisfies PrintId } = this.cardPrint;

                this.createEvent('play', {
                    pos: this.fieldPos,
                    card: this.initCard(evolution),
                });
            },
        },
    }),
    dropRubyOnDeath: defineSigil({
        name: 'Ruby Heart',
        description: 'When this card perishes, a [print:moxO|Ruby Mox] replaces it.',
        runAfter: ['doubleDeath'],
        runAs: 'played',
        preSettleRead: {
            perish() {
                this.createEvent('play', {
                    pos: this.fieldPos,
                    card: this.initCard('moxO' satisfies PrintId),
                });
            },
        },
    }),
    detonator: defineSigil({
        name: 'Detonator',
        description: 'When this card dies, adjacent and opposing cards are dealt {0} damage.',
        params: ['number'],
        runAs: 'played',
        preSettleWrite: {
            perish(event, [damage]) {
                if (event.cause === 'sac') return;
                if (!this.tryMark('detonator')) return;
                const opposing = positions.opposing(event.pos);
                const [side, lane] = event.pos;
                this.prependEvent('shoot', {
                    from: event.pos,
                    to: [side, lane - 1],
                    damage,
                    hitsSubmerged: true,
                });
                this.prependEvent('shoot', {
                    from: event.pos,
                    to: opposing,
                    damage,
                    hitsSubmerged: true,
                });
                this.prependEvent('shoot', {
                    from: event.pos,
                    to: [side, lane + 1],
                    damage,
                    hitsSubmerged: true,
                });
            },
        },
    }),
    doubleDeath: defineSigil({
        name: 'Double Death',
        description: 'When another creature you own dies, it dies again.',
        runAt: 'field',
        preSettleRead: {
            perish(event) {
                if (event.cause === 'transient') return;
                if (event.pos[0] !== this.side) return;
                if (event.pos[1] === this.fieldPos[1]) return;

                const card = this.getCard(event.pos);
                if (!card) return;

                this.createEvent('play', {
                    pos: event.pos,
                    card,
                    transient: true,
                });
            },
            play(event) {
                if (!event.transient) return;
                this.createEvent('perish', {
                    pos: event.pos,
                    cause: 'transient',
                });
            },
        },
    }),
    gemDependant: defineSigil({
        name: 'Gem Dependant',
        description: 'If this card\'s owner controls no [tribe:mox|Mox] cards when it is played, or at the start or end of their turn, this card perishes.',
        runAt: 'field',
        postSettle: {
            play(event) {
                if (this.isPlayed && !event.transient) perishWithoutMox(this);
            },
            phase(event) {
                if (this.tick.fight.turn.side !== this.side) return;
                if (event.phase === 'pre-turn' || event.phase === 'post-attack') perishWithoutMox(this);
            },
        },
    }),
};
