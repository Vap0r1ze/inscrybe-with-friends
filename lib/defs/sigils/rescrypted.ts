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
import { traits } from '../traits';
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
        description: `When this card perishes, select another card on the field. That card gains the [sigil:${sigil}] sigil.`,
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
    for (const trait of this.cardPrint.traits ?? []) traits[trait].onSwapped?.(this, this.traitParams[trait]);
    this.createEvent('swapStats', { pos: this.fieldPos, power: health + irradiated, health: Math.max(0, power - irradiated) });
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
        description: 'During your end step, this card perishes.',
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
        description: 'When this card perishes by combat, it deals {0} damage to adjacent and the opposing cards.',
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
        description: 'While this card is part of a [circuit], your [energy|energy] does not deplete from its current level.',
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
        description: 'The first time this card would take damage, it instead shifts to an adjacent empty space and a(n) {0} is created in its previous space to take the damage.',
        params: ['print'],
        runAfter: ['voidDamage', 'nutty', 'deflecting', 'armored'],
        runAs: 'attackee',
        preSettleWrite: { attack: dodge, shoot: dodge },
    }),
    activatedReflect: defineSigil({
        name: 'Reflective',
        description: '[activate|Activate]: Spend {0} [energy|energy] to make this card [sigil:deflecting|deflect] the next strike it would take, taking no damage and dealing the damage back to its attacker.',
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
        description: 'When this card takes damage, the card that summoned this attacks its attacker.',
        runAs: 'attackee',
        preSettleRead: { attack: callMaker, shoot: callMaker },
    }),
    swapper: defineSigil({
        name: 'Swapper',
        description: 'After this card is dealt damage, its [power|power] and [health|health] stats switch.',
        runAs: 'attackee',
        postSettle: { attack: swapStats, shoot: swapStats },
    }),
    nutty: defineSigil({
        name: 'Nutty',
        description: 'When this card strikes, it deals 0 damage and {0}s are added to your hand equal to this card\'s [power|Power] stat.',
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
        description: 'This card attacks the adjacent lanes and the lanes left and right of, as well as, the opposing space.',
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
        'When a card enters the opposing space, this card gains 1 [power|power] and 1 [health|health].',
        ctx => gainStats(ctx, ctx.fieldPos, 1, 1),
    ),
    freakout: defineSigil({
        name: 'Freakout',
        description: 'When a friendly card moves, this card immediately attacks.',
        runAt: 'field',
        postSettle: {
            move(event) {
                if (event.failed || event.to[0] !== this.side) return;
                this.createEvent('triggerAttack', { pos: this.fieldPos });
            },
            push({ failed, from: [side] }) {
                if (failed || side !== this.side) return;
                this.createEvent('triggerAttack', { pos: this.fieldPos });
            },
        },
    }),
    onCue: defineSigil({
        name: 'On Cue',
        description: 'When a card adjacent to this card makes an attack, this card deals 1 damage to the opposing space.',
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
        description: 'While this card is on the field, all cards with naturally 0 [power|power] have their [power|power] increased by 1.',
        buffs: ['incrZeroPower'],
    }),
    blackHole: defineSigil({
        name: 'Black Hole',
        description: 'At the end of your opponent\'s turn, the opposing card perishes.',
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
    shackler: giveWhenPlayed('Shackler', 'When this card is played, choose any other card. That card doesn\'t strike during its owner\'s next attack step.', 'Choose a card to shackle', 'shackled'),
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
    mageArmor: giveWhenPlayed('Mage Armor', 'When this card is played, select another card. That card gains the [sigil:armored] sigil.', 'Choose a card to gain Armored', 'armored'),

    stenchLatch: latch('Stench Latch', 'stinky', 'Stinky'),
    burialLatch: latch('Burial Latch', 'boneDigger', 'Bone Digger'),
    shieldLatch: latch('Shield Latch', 'armored', 'Armored'),
    skyLatch: latch('Sky Latch', 'airborne', 'Airborne'),
    vindictive: defineSigil({
        name: 'Vindictive',
        description: 'When this card perishes, choose a card. This card immediately attacks the chosen card.',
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
        description: 'When this card perishes by combat, its owner draws {0} cards.',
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
        description: 'While this card is on the field, the opposing and adjacent cards have 1 less [health|health].',
    }),
    fullOfOil: defineSigil({
        name: 'Full of Oil',
        description: 'When this card perishes by combat, the adjacent and opposing cards gain {0} [health|health].',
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
        description: 'When this card perishes, draw 1 card from your deck.',
        runAs: 'played',
        preSettleRead: {
            perish() {
                this.createEvent('draw', { side: this.side, source: 'main' });
            },
        },
    }),
    scavenger: defineSigil({
        name: 'Scavenger',
        description: 'While this card is on the field, when an opposing card perishes, you gain a [bones|bone].',
        runAt: 'field',
        postSettle: {
            perish(event) {
                if (event.pos[0] !== this.side) this.createEvent('bones', { side: this.side, amount: 1 });
            },
        },
    }),
    heartyOffering: defineSigil({
        name: 'Hearty Offering',
        description: 'This card is worth [blood|Blood] equal to its [health|health] when this card is sacrificed.',
    }),
    ironGut: defineSigil({
        name: 'Iron Gut',
        description: 'You may sacrifice unsacrificeable cards to pay for this card.',
    }),
    activatedSacrificeGems: defineSigil({
        name: 'Prismatic Sacrifice',
        description: '[activate|Activate]: Sacrifice this card to provide one of each [mox|gem] until your next draw step.',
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
        description: '[activate|Activate]: Sacrifice this card to give 1 other card {0} additional [health|health].',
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
        description: 'When this card is played, a(n) {0} is created in the opposing space.',
        params: ['print'],
        runAs: 'played',
        postSettle: {
            play(event, [print]) {
                this.createEvent('play', { pos: positions.opposing(event.pos), card: this.initCard(print) });
            },
        },
    }),
    droneHive: drawWhenDamaged('Drone Hive', 'When this card is damaged, a(n) {0} is created in your hand.'),

    spinewalker: strafeShedding('Spinewalker'),
    leapLeaver: strafeShedding('L33p L3av3r'),
    rooted: defineSigil({
        name: 'Rooted',
        description: 'This card cannot be moved from the space it is played in except by perishing.',
    }),
    hopper: defineSigil({
        name: 'Hopper',
        description: 'During your end step, this card moves to any empty space of your choice on your side of the field.',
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
        description: 'When a card is played on your side of the field, this card moves through adjacent spaces as close to it as possible.',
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
        description: 'When this card is played, move all cards on the field to the same space on the opposing side of the field.',
        prompt: 'Choose a card to move',
        runAs: 'played',
        requests: {
            play: {
                callFor(event) {
                    if (event.transient) return null;
                    const spaces = FIGHT_SIDES.flatMap(side => this.tick.fight.field[side].flatMap((card, lane): FieldPos[] => isRooted(card) ? [] : [[side, lane]]));
                    const cards = spaces.filter(pos => {
                        const card = this.getCard(pos);
                        return card && (!event.unmoved || event.unmoved.includes(card.uid!)) && spaces.some(([side, lane]) => side === pos[0] && lane !== pos[1]);
                    });
                    return cards.length ? [event.pos[0], { type: 'relocate', cards, spaces }] : null;
                },
                onResponse(event, res, req) {
                    const { move } = res as ActionRes<'relocate'>;
                    const { cards, spaces } = req as ActionReq<'relocate'>;
                    const [from, to] = [cards[move[0]], spaces[move[1]]];
                    if (!from || !to || from[0] !== to[0] || from[1] === to[1]) throw FightError.create(ErrorType.InvalidAction, 'You cannot move that card there');
                    const unmoved = cards.filter(pos => pos !== from).map(pos => this.getCard(pos)!.uid!);
                    this.createEvent('move', { from, to, swap: true, uid: this.getCard(from)!.uid });
                    this.createEvent('ask', { pos: this.pos, uid: this.card.uid, print: this.card.print, sigil: 'pinch', event: { ...event, unmoved } });
                },
            },
        },
    }),
    purist: defineSigil({
        name: 'Purist',
        description: 'The card opposing this card has its sigils removed until after it is discarded.',
        runAt: 'field',
        postSettle: { play: stripOpposing, move: stripOpposing, push: stripOpposing, transform: stripOpposing, newSigil: stripOpposing },
    }),
    plotArmor: defineSigil({
        name: 'Plot Armor',
        description: 'While this card is on the field, its owner cannot lose the game. Instead, negate lethal damage.',
    }),
    gemSkeptic: defineSigil({
        name: 'Gem Skeptic',
        description: 'While this card is on the field, you cannot play any other [tribe:mox|Gem] providing cards.',
    }),
    gemGuardian: defineSigil({
        name: 'Gem Guardian',
        description: 'While this card is on the field, any attacks targeting [tribe:mox|Gem] cards on your side of the field are negated.',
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
        description: 'When a [tribe:mox|Gem] card would be struck, this card swaps positions with it to receive the strike instead.',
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
        description: 'While this card is on the field, when a friendly [tribe:mox|Gem] card perishes by combat, a(n) {0} is created in its former space.',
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
        description: 'While this card is on the field, you may sacrifice [tribe:mox|Gem] cards for [blood|blood] equal to the [mox|gems] that they provide.',
    }),

    surveillance: defineSigil({
        name: 'Surveillance',
        description: 'While this card is on the field, your opponent must show you their hand at all times.',
    }),
    haunter: defineSigil({
        name: 'Haunter',
        description: 'The next card to occupy this space after this card perishes gains this card\'s other sigils.',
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
        description: '[activate|Activate]: If you have a blue [mox|gem], shuffle a [tribe:mox|Mox] card of your choice from your hand back into your deck, then draw a random other Common [tribe:mox|Mox] card from your deck.',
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
