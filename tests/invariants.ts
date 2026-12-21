import { FIGHT_SIDES, FightSide } from '@/lib/engine/Fight';
import { FightHost } from '@/lib/engine/Host';

/**
 * Rules that must hold after any action has fully settled, regardless of which cards are in play.
 * Returns a list of violations so a failing test can print all of them at once.
 */
export function checkInvariants(host: FightHost): string[] {
    const { fight } = host;
    const problems: string[] = [];
    const fail = (msg: string) => problems.push(msg);

    for (const side of FIGHT_SIDES) {
        const player = fight.players[side];

        const lanes = Object.keys(fight.field[side]);
        if (lanes.length !== fight.opts.lanes)
            fail(`${side} field has cards outside the board (lanes ${lanes.join(', ')})`);

        fight.field[side].forEach((card, lane) => {
            if (!card) return;
            if (card.state.health < 0) fail(`${side}[${lane}] ${card.print} has negative health`);
            // A waiting request pauses settling, so deaths may still be pending.
            if (card.state.health === 0 && !host.waitingFor)
                fail(`${side}[${lane}] ${card.print} is on the field with 0 health`);
        });

        if (player.bones < 0) fail(`${side} has negative bones (${player.bones})`);
        const [energy, maxEnergy] = player.energy;
        if (energy < 0) fail(`${side} has negative energy (${energy})`);
        if (energy > maxEnergy) fail(`${side} has more energy than its max (${energy}/${maxEnergy})`);
        if (maxEnergy > 6) fail(`${side} max energy is above 6 (${maxEnergy})`);

        if (player.handSize !== fight.hands[side].length)
            fail(`${side} handSize is ${player.handSize} but hand has ${fight.hands[side].length} cards`);

        const mustPlay = fight.mustPlay[side];
        if (mustPlay != null && !fight.hands[side][mustPlay])
            fail(`${side} mustPlay points at hand index ${mustPlay}, which is empty`);

        for (const deckType of ['main', 'side'] as const) {
            const remaining = host.decks[side][deckType];
            if (new Set(remaining).size !== remaining.length)
                fail(`${side} ${deckType} deck has duplicate indexes`);
            if (remaining.some(idx => fight.decks[side][deckType][idx] == null))
                fail(`${side} ${deckType} deck has an index with no card`);
            if (player.deckSizes[deckType] !== remaining.length)
                fail(`${side} ${deckType} deckSize is ${player.deckSizes[deckType]} but ${remaining.length} cards are left`);
        }
    }

    // The client follows field cards between lanes by uid, so each needs its own.
    const fieldUids = FIGHT_SIDES.flatMap(side => fight.field[side].flatMap((card, lane) => {
        if (!card) return [];
        if (card.uid == null) fail(`${side}[${lane}] ${card.print} has no uid`);
        return card.uid == null ? [] : [card.uid];
    }));
    if (new Set(fieldUids).size !== fieldUids.length) fail(`field has duplicate card uids (${fieldUids.join(', ')})`);

    const [a, b] = FIGHT_SIDES.map(side => fight.points[side]);
    if (!host.waitingFor && Math.abs(a - b) >= 5)
        fail(`scale is at ${a} vs ${b} without a life being lost`);

    return problems;
}

export function sideOf(host: FightHost): FightSide {
    return host.waitingFor?.side ?? host.fight.turn.side;
}
