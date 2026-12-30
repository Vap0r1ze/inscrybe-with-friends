import type { Card } from '../../engine/Card';
import { ReaderCardContext } from '../../engine/Effects';
import { SigilDef, defineSigil, isOwnerTurnEnd } from './define';

function strafe(ctx: ReaderCardContext, leaves?: Card) {
    ctx.createEvent('move', { from: ctx.fieldPos, to: ctx.fieldPos, uid: ctx.card.uid, strafe: true, leaves });
}

export function strafeShedding(name: string): SigilDef<['print']> {
    return defineSigil({
        name,
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction and plays a(n) {0} in the space behind it.',
        params: ['print'],
        runAt: 'field',
        postSettle: {
            phase(event, [print]) {
                if (isOwnerTurnEnd(this, event)) strafe(this, this.initCard(print));
            },
        },
    });
}

// Sigils that move cards at the end of their owner's turn.
export const movementSigils = {
    strafe: defineSigil({
        name: 'Strafe',
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (isOwnerTurnEnd(this, event)) strafe(this);
            },
        },
    }),
    strafePush: defineSigil({
        name: 'Hefty',
        description: 'At the end of the owner\'s turn, this and adjacent cards move in the sigil\'s direction.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (isOwnerTurnEnd(this, event)) this.createEvent('push', { from: this.fieldPos, dx: 1, uid: this.card.uid, strafe: true });
            },
        },
    }),
    skeletonStrafe: defineSigil({
        name: 'Skeleton Crew',
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction and plays a {1}/{2} {0} in the space behind it.',
        // The card it leaves, then that card's power and health
        params: ['print', 'number', 'number'],
        runAt: 'field',
        postSettle: {
            phase(event, [print, power, health]) {
                if (!isOwnerTurnEnd(this, event)) return;
                const card = this.initCard(print);
                const { state } = card;
                // Growth tells the card what its full health is
                state.growth = [health - state.health, typeof state.power === 'number' ? power - state.power : 0];
                state.power = power;
                state.health = health;
                strafe(this, card);
            },
        },
    }),
    squirrelStrafe: strafeShedding('Squirrel Shedder'),
};
