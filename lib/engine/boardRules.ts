import { rulesets } from '../defs/prints';
import type { SigilPos } from '../defs/sigils';
import { type CardPos, type FieldPos, getCardPower } from './Card';
import { LIFE_LEAD } from './constants';
import { eventSettlers, type Event } from './Events';
import { cannotLose, getRadiation } from './field';
import { FIGHT_SIDES } from './Fight';
import type { FightTick } from './Tick';
import type { ActiveSigils } from './Effects';
import { cardCanPush, isWaterborne, oppositeSide, positions } from './utils';

export function aimStrafe({ fight, queue }: FightTick, event: Event) {
    if ((event.type !== 'move' && event.type !== 'push') || !event.strafe) return;
    const [side, lane] = event.from;
    const lanes = fight.field[side];
    const dx = lanes[lane]?.state.backward ? -1 : 1;
    if (event.type === 'push') {
        event.turnAround = !cardCanPush(lane, dx, lanes);
        event.dx = event.turnAround ? -dx : dx;
        return;
    }
    event.turnAround = lanes[lane + dx] !== null;
    event.to = [side, event.turnAround ? lane - dx : lane + dx];
    if (event.leaves) queue.unshift({ type: 'play', pos: event.from, card: event.leaves });
    delete event.leaves;
}

export function passOverSubmerged({ fight }: FightTick, event: Event) {
    // Normal attacks pass over a submerged card, so none of the effects of striking it should run
    if (event.type === 'attack' && !event.hitsSubmerged && fight.field[event.to[0]][event.to[1]]?.state.flipped) event.direct = true;
}

function takeRetaliations(queue: Event[], pos: FieldPos): Event[] {
    const isRetaliation = (event: Event) => event.type === 'attack' && !!event.retaliation && positions.isSameField(event.from, pos);
    const retaliations = queue.filter(isRetaliation);
    if (retaliations.length) queue.splice(0, queue.length, ...queue.filter(event => !isRetaliation(event)));
    return retaliations;
}

export function buryDead({ fight, queue, logger }: FightTick) {
    for (const side of FIGHT_SIDES) {
        for (const [lane, card] of fight.field[side].entries()) {
            if (card?.state.health !== 0) continue;
            if (queue.some(event => event.type === 'perish' && positions.isSameField(event.pos, [side, lane]))) continue;
            queue.unshift(...takeRetaliations(queue, [side, lane]), { type: 'perish', pos: [side, lane], cause: 'attack' });
            logger?.debug(`Triggered death at [${side}, ${lane}]`);
        }
    }
}

export function drownStranded({ fight, queue }: FightTick, event: Event) {
    if (event.type !== 'loseSigil') return;
    const [side, lane] = event.pos;
    const card = fight.field[side][lane];
    if (!card?.state.flipped || isWaterborne(card.state.sigils)) return;
    const { uid } = card;
    if (queue.some(queued => queued.type === 'perish' && queued.cause === 'drown' && queued.uid === uid)) return;
    const lastLoss = queue.findLastIndex(queued => queued.type === 'loseSigil' && queued.uid === uid);
    queue.splice(lastLoss + 1, 0, { type: 'perish', pos: event.pos, cause: 'drown', uid });
}

export function silenceFaced(active: ActiveSigils | null) {
    const purists = active?.postSettle.filter(([, sigil]) => sigil === 'purist');
    if (!active || !purists?.length) return active;
    const faced = purists.map(([pos]) => positions.opposing(pos[1]));
    const canRun = ([[area, pos], sigil]: SigilPos) => sigil !== 'purist' && !(area === 'field' && faced.some(other => positions.isSameField(other, pos)));
    return { ...active, postSettle: [...purists, ...active.postSettle.filter(canRun)], requests: active.requests.filter(canRun) };
}

export function updateRadiation({ fight, settled }: FightTick) {
    for (const side of FIGHT_SIDES) {
        for (const [lane, card] of fight.field[side].entries()) {
            if (!card?.state.health) continue;
            const amount = getRadiation(fight.field, side, lane);
            if (amount === (card.state.irradiated ?? 0)) continue;
            const event: Event<'irradiate'> = { type: 'irradiate', pos: [side, lane], amount };
            eventSettlers.irradiate(fight, event);
            settled.push(event);
        }
    }
}

export function claimHaunts({ fight }: FightTick): Event[] {
    if (!fight.haunted) return [];
    const events: Event[] = [];
    for (const side of FIGHT_SIDES) {
        for (const [lane, sigils] of fight.haunted[side].entries()) {
            if (!sigils || !fight.field[side][lane]?.state.health) continue;
            const pos: FieldPos = [side, lane];
            events.push({ type: 'haunt', pos, sigils: [] }, ...sigils.map(sigil => ({ type: 'newSigil' as const, pos: ['field', pos] as CardPos, sigil })));
        }
    }
    return events;
}

export function isLethalNegated({ fight }: FightTick, event: Event) {
    if (event.type !== 'attack') return false;
    const { prints } = rulesets[fight.opts.ruleset];
    const [side] = event.from;
    const [toSide, toLane] = event.to;
    if (!event.direct && fight.field[toSide][toLane]) return false;
    const damage = event.damage ?? getCardPower(prints, fight, event.from)!;
    const them = oppositeSide(side);
    return cannotLose(fight.field[them]) && fight.points[side] - fight.points[them] + damage >= LIFE_LEAD;
}

export function endLife({ fight, queue }: FightTick) {
    if (queue.length) return;
    const lead = fight.points.player - fight.points.opposing;
    if (Math.abs(lead) >= LIFE_LEAD) queue.unshift({ type: 'lifeLoss', side: lead > 0 ? 'opposing' : 'player' });
}
