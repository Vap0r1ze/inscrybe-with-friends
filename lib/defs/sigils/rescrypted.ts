import { ActionReq, ActionRes } from '../../engine/Actions';
import type { Card, FieldPos } from '../../engine/Card';
import { MoxType } from '../../engine/constants';
import type { CardContext, NoopCardContext, ReaderCardContext } from '../../engine/Effects';
import { ErrorType, FightError } from '../../engine/Errors';
import type { Event } from '../../engine/Events';
import { getCircuit, getGems, getHeldMoxes, isMoxCard } from '../../engine/field';
import { FIGHT_SIDES, Fight, FightSide } from '../../engine/Fight';
import { isRooted, positions } from '../../engine/utils';
import { drawWhenDamaged } from './cards';
import { whenFaced } from './combat';
import { detonate } from './death';
import { SigilDef, defineSigil, isCombatDeath, isOwnerTurnEnd } from './define';
import { strafeShedding } from './movement';
import { canPay, payCost } from './resources';
import type { Sigil } from '.';

// TODO: this needs its sound before it can be built
// - Broken Obol's hidden trait: needs its sound

type Damage = Event<'attack' | 'shoot'>;

const EVERY_GEM = MoxType.Green | MoxType.Orange | MoxType.Blue;

function pickFrom(ctx: NoopCardContext, targets: FieldPos[]): [FightSide, ActionReq] | null {
    return targets.length ? [ctx.side, { type: 'pick', overlay: 'target', targets }] : null;
}

function otherCards(ctx: NoopCardContext): FieldPos[] {
    return FIGHT_SIDES.flatMap(side => ctx.tick.fight.field[side].flatMap((card, lane): FieldPos[] => (
        card && card.state.health > 0 && !positions.isSameField([side, lane], ctx.fieldPos) ? [[side, lane]] : []
    )));
}

const getPick = (res: ActionRes, req: ActionReq): FieldPos => (req as ActionReq<'pick'>).targets[(res as ActionRes<'pick'>).idx];

const isOnBoard = ({ tick }: NoopCardContext, lane: number) => lane >= 0 && lane < tick.fight.opts.lanes;

function gainStats(ctx: ReaderCardContext, pos: FieldPos, health: number, power?: number): void {
    const card = ctx.getCard(pos);
    if (!card || card.state.health === 0) return;
    ctx.createEvent('stats', {
        pos,
        health: card.state.health + health,
        ...(power != null && { power: ctx.getBasePower(pos)! + power }),
    });
}

function latch(name: string, sigil: string, sigilName: string): SigilDef<[]> {
    return defineSigil({
        name,
        description: `When this card perishes, choose another card on the board. That card gains [sigil:${sigil}].`,
        prompt: `Choose a card to gain ${sigilName}`,
        runAs: 'played',
        requests: {
            perish: {
                callFor() {
                    return pickFrom(this, otherCards(this));
                },
                onResponse(event, res, req) {
                    this.createEvent('newSigil', { pos: ['field', getPick(res, req)], sigil: sigil as Sigil });
                },
            },
        },
    });
}

function giveWhenPlayed(name: string, description: string, prompt: string, sigil: string): SigilDef<[]> {
    return defineSigil({
        name,
        description,
        prompt,
        runAs: 'played',
        requests: {
            play: {
                callFor(event) {
                    return event.transient ? null : pickFrom(this, otherCards(this));
                },
                onResponse(event, res, req) {
                    this.createEvent('newSigil', { pos: ['field', getPick(res, req)], sigil: sigil as Sigil });
                },
            },
        },
    });
}

function absorbDamage(this: CardContext): void {
    this.cancel();
    this.prependEvent('loseSigil', { pos: this.fieldPos, sigil: 'armored' });
}

function dodge(this: CardContext, event: Damage, [print]: [string]): void {
    if (isRooted(this.card)) return;
    const [side, lane] = this.fieldPos;
    const free = [lane + 1, lane - 1].find(other => isOnBoard(this, other) && !this.getCard([side, other]));
    if (free == null) return;
    this.cancel();
    const card = this.initCard(print);
    card.state.maker = this.card.uid;
    this.prependEvent('loseSigil', { pos: this.fieldPos, sigil: 'looseLimb' });
    this.prependEvent('move', { from: this.fieldPos, to: [side, free] });
    this.prependEvent('play', { pos: this.fieldPos, card });
}

function callMaker(this: ReaderCardContext, event: Damage): void {
    const { maker } = this.card.state;
    if (maker == null) return;
    for (const side of FIGHT_SIDES) {
        const lane = this.tick.fight.field[side].findIndex(card => card?.uid === maker);
        if (lane >= 0) this.createEvent('attack', { from: [side, lane], to: event.from });
    }
}

function swapStats(this: ReaderCardContext): void {
    const { power, health, irradiated = 0 } = this.card.state;
    if (health === 0 || typeof power !== 'number') return;
    this.createEvent('stats', { pos: this.fieldPos, power: health + irradiated, health: Math.max(0, power - irradiated) });
}

function stripOpposing(this: ReaderCardContext): void {
    const pos = positions.opposing(this.fieldPos);
    const card = this.getCard(pos);
    for (const sigil of card?.state.sigils ?? []) this.createEvent('loseSigil', { pos, sigil, uid: card!.uid });
}

const isDeflecting = (card: Readonly<Card> | null): boolean => card?.state.sigils.includes('deflecting') ?? false;

export const rescryptedSigils = {
    brittleTurnEnd: defineSigil({
        name: 'Brittle',
        icon: 'brittle',
        description: 'At the end of the owner\'s turn, this card perishes.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (isOwnerTurnEnd(this, event)) this.createEvent('perish', { pos: this.fieldPos, cause: 'attack', uid: this.card.uid });
            },
        },
    }),
    detonatorCombat: defineSigil({
        name: 'Detonator',
        icon: 'detonator',
        description: 'When this card perishes, except by sacrifice or hammer, adjacent and opposing cards are dealt {0} damage.',
        params: ['number'],
        runAs: 'played',
        preSettleWrite: {
            perish(event, [damage]) {
                if (isCombatDeath(event.cause)) detonate(this, event.pos, damage);
            },
        },
    }),
    conduitKeepEnergy: defineSigil({
        name: 'Energy Conduit',
        icon: 'conduitGainEnergy',
        description: 'While this card is part of a [circuit], its owner\'s [energy|Energy] is not used up.',
        runAt: 'field',
        preSettleWrite: {
            energySpend(event) {
                const [side, lane] = this.fieldPos;
                if (event.side === side && getCircuit(this.prints, this.tick.fight.field[side])[lane]) this.cancel();
            },
        },
    }),

    armored: defineSigil({
        name: 'Armored',
        description: 'The first time this card would take damage, it doesn\'t, and it loses this sigil.',
        runAfter: ['voidDamage', 'nutty', 'deflecting'],
        runAs: 'attackee',
        preSettleWrite: { attack: absorbDamage, shoot: absorbDamage },
    }),
    looseLimb: defineSigil({
        name: 'Loose Limb',
        description: 'The first time this card would take damage, it moves to an adjacent empty space instead and leaves a(n) {0} in its place.',
        params: ['print'],
        runAfter: ['voidDamage', 'nutty', 'deflecting', 'armored'],
        runAs: 'attackee',
        preSettleWrite: { attack: dodge, shoot: dodge },
    }),
    activatedReflect: defineSigil({
        name: 'Reflective',
        description: '[activate|Activate]: Pay {0} [energy|Energy] to give this card [sigil:deflecting].',
        params: ['number'],
        runAs: 'played',
        pays: 'energy',
        canActivate: (fight, [side, lane], [cost]) => canPay(fight, side, 'energy', cost) && !isDeflecting(fight.field[side][lane]),
        preSettleRead: {
            activate(event, [cost]) {
                if (isDeflecting(this.card)) throw FightError.create(ErrorType.InvalidAction, 'This card is already deflecting.');
                payCost(this, this.side, 'energy', cost);
                this.createEvent('newSigil', { pos: this.pos, sigil: 'deflecting' });
            },
        },
    }),
    deflecting: defineSigil({
        name: 'Deflecting',
        description: 'The next strike against this card deals its damage to the striker instead. Then this card loses this sigil.',
        runAfter: ['voidDamage', 'nutty'],
        runAs: 'attackee',
        preSettleWrite: {
            attack(event) {
                this.cancel();
                this.prependEvent('loseSigil', { pos: this.fieldPos, sigil: 'deflecting' });
                this.prependEvent('shoot', { from: this.fieldPos, to: event.from, damage: event.damage ?? this.getPower(event.from)! });
            },
        },
    }),
    valuable: defineSigil({
        name: 'Valuable',
        description: 'When this card takes damage, the card that created it attacks the one that dealt it.',
        runAs: 'attackee',
        preSettleRead: { attack: callMaker, shoot: callMaker },
    }),
    swapper: defineSigil({
        name: 'Swapper',
        description: 'After this card takes damage, its [power|Power] and [health|Health] trade places.',
        runAs: 'attackee',
        postSettle: { attack: swapStats, shoot: swapStats },
    }),
    nutty: defineSigil({
        name: 'Nutty',
        description: 'This card deals no damage when it strikes. Instead, a(n) {0} is created in your hand for each of its [power|Power].',
        params: ['print'],
        runAfter: ['voidDamage'],
        runAs: 'played',
        preSettleWrite: {
            attack(event, [print]) {
                this.cancel();
                const amount = event.damage ?? this.getPower(event.from)!;
                for (let i = 0; i < amount; i++) this.prependEvent('draw', { side: this.side, card: this.initCard(print) });
            },
        },
    }),
    areaOfEffect: defineSigil({
        name: 'Area Of Effect',
        description: 'This card strikes the cards next to it, then the opposing space and the spaces to the left and right of that.',
        runAs: 'played',
        preSettleWrite: {
            triggerAttack(event) {
                this.cancelDefault();
                const [side, lane] = event.pos;
                const damage = this.getPower(event.pos);
                if (!damage) return;
                for (const other of [lane - 1, lane + 1]) this.createEvent('shoot', { from: event.pos, to: [side, other], damage });
                const [across] = positions.opposing(event.pos);
                for (const other of [lane - 1, lane, lane + 1]) this.createEvent('attack', { from: event.pos, to: [across, other] });
            },
        },
    }),
    alert: whenFaced(
        'Alert',
        'When a card is played in or moves into the space opposing this card, this card gains 1 [power|Power] and 1 [health|Health].',
        ctx => gainStats(ctx, ctx.fieldPos, 1, 1),
    ),
    freakout: defineSigil({
        name: 'Freakout',
        description: 'When another card on the owner\'s side moves, this card attacks right away.',
        runAt: 'field',
        postSettle: {
            move(event) {
                if (event.failed || event.to[0] !== this.side || positions.isSameField(event.to, this.fieldPos)) return;
                this.createEvent('triggerAttack', { pos: this.fieldPos });
            },
            push({ failed, from: [side, lane], dx }) {
                if (failed || side !== this.side || positions.isSameField([side, lane + dx], this.fieldPos)) return;
                this.createEvent('triggerAttack', { pos: this.fieldPos });
            },
        },
    }),
    onCue: defineSigil({
        name: 'On Cue',
        description: 'When an adjacent card attacks, this card deals 1 damage to the opposing space.',
        runAt: 'field',
        postSettle: {
            attack(event) {
                if (event.hitsSubmerged || event.onCue || !positions.isAdjacent(event.from, this.fieldPos)) return;
                this.createEvent('attack', { from: this.fieldPos, to: positions.opposing(this.fieldPos), damage: 1, onCue: true });
            },
        },
    }),
    invigorator: defineSigil({
        name: 'Invigorator',
        description: 'Every card on the board that normally has 0 [power|Power] gains 1.',
        buffs: ['incrZeroPower'],
    }),
    blackHole: defineSigil({
        name: 'Black Hole',
        description: 'At the end of the opponent\'s turn, the opposing card perishes.',
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (event.phase !== 'post-attack' || this.tick.fight.turn.side === this.side) return;
                const pos = positions.opposing(this.fieldPos);
                const card = this.getCard(pos);
                if (card) this.createEvent('perish', { pos, cause: 'attack', uid: card.uid });
            },
        },
    }),
    shackler: giveWhenPlayed('Shackler', 'When this card is played, choose another card on the board. It doesn\'t strike on its owner\'s next turn.', 'Choose a card to shackle', 'shackled'),
    shackled: defineSigil({
        name: 'Shackled',
        description: 'This card doesn\'t strike. It loses this sigil at the end of its owner\'s turn.',
        runAt: 'field',
        preSettleWrite: {
            triggerAttack(event) {
                if (positions.isSameField(event.pos, this.fieldPos)) this.cancel();
            },
        },
        postSettle: {
            phase(event) {
                if (isOwnerTurnEnd(this, event)) this.createEvent('loseSigil', { pos: this.fieldPos, sigil: 'shackled', uid: this.card.uid });
            },
        },
    }),
    mageArmor: giveWhenPlayed('Mage Armor', 'When this card is played, choose another card on the board. That card gains [sigil:armored].', 'Choose a card to gain Armored', 'armored'),

    stenchLatch: latch('Stench Latch', 'stinky', 'Stinky'),
    burialLatch: latch('Burial Latch', 'boneDigger', 'Bone Digger'),
    shieldLatch: latch('Shield Latch', 'armored', 'Armored'),
    skyLatch: latch('Sky Latch', 'airborne', 'Airborne'),
    vindictive: defineSigil({
        name: 'Vindictive',
        description: 'When this card perishes, choose a card on the board. This card strikes it.',
        prompt: 'Choose a card to strike',
        runAs: 'played',
        requests: {
            perish: {
                callFor(event) {
                    return event.power ? pickFrom(this, otherCards(this)) : null;
                },
                onResponse(event, res, req) {
                    this.createEvent('shoot', { from: event.pos, to: getPick(res, req), damage: event.power!, posthumous: true });
                },
            },
        },
    }),
    loaded: defineSigil({
        name: 'Loaded',
        description: 'When this card perishes, except by sacrifice or hammer, its owner draws {0} cards.',
        params: ['number'],
        runAs: 'played',
        preSettleRead: {
            perish(event, [amount]) {
                if (!isCombatDeath(event.cause)) return;
                for (let i = 0; i < amount; i++) this.createEvent('draw', { side: this.side, source: 'main' });
            },
        },
    }),
    radiotherapy: defineSigil({
        name: 'Radiotherapy',
        description: 'While this card is on the board, adjacent and opposing cards have 1 less [health|Health].',
    }),
    fullOfOil: defineSigil({
        name: 'Full of Oil',
        description: 'When this card perishes, except by sacrifice or hammer, adjacent and opposing cards gain {0} [health|Health].',
        params: ['number'],
        runAs: 'played',
        preSettleRead: {
            perish(event, [health]) {
                if (!isCombatDeath(event.cause)) return;
                const [side, lane] = event.pos;
                for (const pos of [[side, lane - 1], positions.opposing(event.pos), [side, lane + 1]] satisfies FieldPos[]) gainStats(this, pos, health);
            },
        },
    }),
    giftBearer: defineSigil({
        name: 'Gift Bearer',
        description: 'When this card perishes, its owner draws a card.',
        runAs: 'played',
        preSettleRead: {
            perish() {
                this.createEvent('draw', { side: this.side, source: 'main' });
            },
        },
    }),
    scavenger: defineSigil({
        name: 'Scavenger',
        description: 'When an opposing card perishes, the owner gains a [bones|Bone].',
        runAt: 'field',
        postSettle: {
            perish(event) {
                if (event.pos[0] !== this.side) this.createEvent('bones', { side: this.side, amount: 1 });
            },
        },
    }),
    heartyOffering: defineSigil({
        name: 'Hearty Offering',
        description: 'When sacrificed, this card counts as as much [blood|Blood] as it has [health|Health].',
    }),
    ironGut: defineSigil({
        name: 'Iron Gut',
        description: 'Cards that can\'t be sacrificed still can be to play this card.',
    }),
    activatedSacrificeGems: defineSigil({
        name: 'Prismatic Sacrifice',
        description: '[activate|Activate]: Sacrifice this card to have one of each [mox|Gem] until your next turn.',
        runAs: 'played',
        canActivate: () => true,
        preSettleRead: {
            activate(event) {
                this.createEvent('perish', { pos: event.pos, cause: 'sac' });
                this.createEvent('gems', { side: this.side, gems: EVERY_GEM });
            },
        },
    }),
    activatedSacrificeHealth: defineSigil({
        name: 'Fortify',
        description: '[activate|Activate]: Sacrifice this card to give another card {0} [health|Health].',
        prompt: 'Choose a card to fortify',
        params: ['number'],
        runAs: 'played',
        canActivate: (fight, pos) => hasOtherCard(fight, pos),
        preSettleRead: {
            activate(event) {
                if (!hasOtherCard(this.tick.fight, event.pos)) throw FightError.create(ErrorType.InvalidAction, 'There is no other card to fortify.');
            },
        },
        requests: {
            activate: {
                callFor() {
                    return pickFrom(this, otherCards(this));
                },
                onResponse(event, res, req, [health]) {
                    this.createEvent('perish', { pos: this.fieldPos, cause: 'sac' });
                    gainStats(this, getPick(res, req), health);
                },
            },
        },
    }),

    broodParasite: defineSigil({
        name: 'Brood Parasite',
        description: 'When this card is played, a(n) {0} is created in the opposing space if it\'s empty.',
        params: ['print'],
        runAs: 'played',
        postSettle: {
            play(event, [print]) {
                this.createEvent('play', { pos: positions.opposing(event.pos), card: this.initCard(print) });
            },
        },
    }),
    droneHive: drawWhenDamaged('Drone Hive'),

    spinewalker: strafeShedding('Spinewalker'),
    leapLeaver: strafeShedding('L33p L3av3r'),
    rooted: defineSigil({
        name: 'Rooted',
        description: 'This card can\'t be moved from its space.',
    }),
    hopper: defineSigil({
        name: 'Hopper',
        description: 'At the end of the owner\'s turn, this card moves to an empty space of their choice on their side.',
        prompt: 'Choose a space to move to',
        runAt: 'field',
        requests: {
            phase: {
                callFor(event) {
                    if (!isOwnerTurnEnd(this, event) || isRooted(this.card)) return null;
                    const { side } = this;
                    return pickFrom(this, this.tick.fight.field[side].flatMap((card, lane): FieldPos[] => card ? [] : [[side, lane]]));
                },
                onResponse(event, res, req) {
                    this.createEvent('move', { from: this.fieldPos, to: getPick(res, req) });
                },
            },
        },
    }),
    rampager: defineSigil({
        name: 'Rampager',
        description: 'At the end of the owner\'s turn, this card moves in the sigil\'s direction, trading places with any card in the way.',
        runAfter: ['strafe', 'strafePush', 'skeletonStrafe', 'squirrelStrafe', 'spinewalker', 'leapLeaver'],
        runAt: 'field',
        postSettle: {
            phase(event) {
                if (!isOwnerTurnEnd(this, event)) return;
                const [side, lane] = this.fieldPos;
                const canEnter = (to: number) => isOnBoard(this, to) && !isRooted(this.getCard([side, to]));
                const dx = this.card.state.backward ? -1 : 1;
                const turnAround = !canEnter(lane + dx);
                this.createEvent('move', {
                    from: this.fieldPos,
                    to: [side, turnAround ? lane - dx : lane + dx],
                    turnAround,
                    swap: true,
                    uid: this.card.uid,
                });
            },
        },
    }),
    clinger: defineSigil({
        name: 'Clinger',
        description: 'When another card is played on the owner\'s side, this card moves as close to it as it can.',
        runAt: 'field',
        postSettle: {
            play(event) {
                const [side, lane] = this.fieldPos;
                if (event.transient || event.pos[0] !== side || event.pos[1] === lane) return;
                const dx = Math.sign(event.pos[1] - lane);
                let to = lane;
                while (!this.getCard([side, to + dx])) to += dx;
                if (to !== lane) this.createEvent('move', { from: this.fieldPos, to: [side, to] });
            },
        },
    }),

    pinch: defineSigil({
        name: 'Pinch',
        description: 'When this card is played, every card on the board moves to the opposing space. Cards that oppose each other trade places.',
        runAs: 'played',
        postSettle: {
            play(event) {
                if (event.transient) return;
                const { field } = this.tick.fight;
                for (let lane = 0; lane < this.tick.fight.opts.lanes; lane++) {
                    const side = FIGHT_SIDES.find(side => field[side][lane]);
                    if (!side) continue;
                    const from: FieldPos = [side, lane];
                    this.createEvent('move', { from, to: positions.opposing(from), swap: true, uid: field[side][lane]!.uid });
                }
            },
        },
    }),
    purist: defineSigil({
        name: 'Purist',
        description: 'Any card that opposes this card loses its sigils for good.',
        runAt: 'field',
        postSettle: { play: stripOpposing, move: stripOpposing, push: stripOpposing, transform: stripOpposing, newSigil: stripOpposing },
    }),
    plotArmor: defineSigil({
        name: 'Plot Armor',
        description: 'While this card is on the board, damage that would cost its owner a life is negated.',
    }),
    gemSkeptic: defineSigil({
        name: 'Gem Skeptic',
        description: 'While this card is on the board, its owner can\'t play other [tribe:mox|Mox] cards.',
    }),
    gemGuardian: defineSigil({
        name: 'Gem Guardian',
        description: 'If a card would strike a [tribe:mox|Mox] card on the owner\'s side, it does not.',
        runAfter: ['airborne', 'mightyLeap'],
        runAt: 'field',
        preSettleWrite: {
            attack(event) {
                if (isStruckMox(this, event)) this.cancel();
            },
        },
    }),
    gemscavator: defineSigil({
        name: 'Gemscavator',
        description: 'When a [tribe:mox|Mox] card on the owner\'s side would be struck, this card trades places with it and is struck instead.',
        runAfter: ['airborne', 'mightyLeap', 'gemGuardian'],
        runAt: 'field',
        preSettleWrite: {
            attack(event) {
                if (!isStruckMox(this, event) || isMoxCard(this.cardPrint)) return;
                if (isRooted(this.card) || isRooted(this.getCard(event.to))) return;
                this.cancel();
                this.prependEvent('move', { from: this.fieldPos, to: event.to, swap: true });
                this.prependEvent('attack', { ...event });
            },
        },
    }),
    ruinEater: defineSigil({
        name: 'Ruin Eater',
        description: 'When a [tribe:mox|Mox] card on the owner\'s side perishes, except by sacrifice or hammer, a(n) {0} replaces it.',
        params: ['print'],
        runAt: 'field',
        preSettleRead: {
            perish(event, [print]) {
                const card = this.getCard(event.pos);
                if (event.pos[0] !== this.side || !card || !isMoxCard(this.prints[card.print]) || !isCombatDeath(event.cause)) return;
                this.createEvent('play', { pos: event.pos, card: this.initCard(print) });
            },
        },
    }),
    rockCandy: defineSigil({
        name: 'Rock Candy',
        description: 'While this card is on the board, its owner can sacrifice [tribe:mox|Mox] cards. They count as 1 [blood|Blood] for each [mox|Gem] they provide.',
    }),

    surveillance: defineSigil({
        name: 'Surveillance',
        description: 'The opponent\'s hand is visible to the owner.',
    }),
    haunter: defineSigil({
        name: 'Haunter',
        description: 'When this card perishes, the next card in its space gains its other sigils.',
        runAs: 'played',
        preSettleRead: {
            perish(event) {
                const sigils = this.card.state.sigils.filter(sigil => sigil !== 'haunter');
                if (event.cause !== 'transient' && sigils.length) this.createEvent('haunt', { pos: event.pos, sigils });
            },
        },
    }),
    activatedTrade: defineSigil({
        name: 'Bad Deal',
        description: '[activate|Activate]: If you have a blue [mox|Gem], trade a [tribe:mox|Mox] in your hand for another from your deck.',
        prompt: 'Choose a Mox in your hand to trade',
        runAs: 'played',
        canActivate: (fight, [side]) => (getGems(fight, side) & MoxType.Blue) !== 0 && getHeldMoxes(fight, side).length > 0,
        preSettleRead: {
            activate() {
                if (!(getGems(this.tick.fight, this.side) & MoxType.Blue)) throw FightError.create(ErrorType.InsufficientResources, 'Requires a blue gem');
                if (!getHeldMoxes(this.tick.fight, this.side).length)
                    throw FightError.create(ErrorType.InvalidAction, 'You have no Mox in your hand to trade.');
            },
        },
        requests: {
            activate: {
                callFor(): [FightSide, ActionReq] | null {
                    const { fight, host } = this.tick;
                    const { side } = this;
                    const hand = getHeldMoxes(fight, side);
                    const choices: number[] = host.decks[side].main.filter(idx => isMoxCard(this.prints[fight.decks[side].main[idx]])).sort((a, b) => a - b);
                    return hand.length && choices.length ? [side, { type: 'trade', hand, choices }] : null;
                },
                onResponse(event, res, req) {
                    const { card, idx } = res as ActionRes<'trade'>;
                    const { hand, choices } = req as ActionReq<'trade'>;
                    if (!hand.includes(card) || !choices.includes(idx)) throw FightError.create(ErrorType.InvalidAction, 'You cannot trade those cards');
                    this.createEvent('returnCard', { side: this.side, card });
                    this.createEvent('draw', { side: this.side, source: 'main', idx });
                },
            },
        },
    }),
};

function isStruckMox(ctx: NoopCardContext, event: Readonly<Event<'attack'>>): boolean {
    const card = ctx.getCard(event.to);
    return !event.direct && event.to[0] === ctx.side && card != null && isMoxCard(ctx.prints[card.print]);
}

function hasOtherCard({ field }: Fight, pos: FieldPos): boolean {
    return FIGHT_SIDES.some(side => field[side].some((card, lane) => card && !positions.isSameField([side, lane], pos)));
}
