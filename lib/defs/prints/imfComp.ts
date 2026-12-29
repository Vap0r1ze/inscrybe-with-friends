import { changeRuleset } from './change';
import { VANILLA } from './vanilla';

export const IMF_COMP = changeRuleset(VANILLA, {
    name: 'Inscrybe',
    prints: {
        starvation: { banned: true },
        greaterSmoke: { banned: true },
        adder: { cost: { type: 'blood', amount: 1 } },
        beaver: {
            health: 2,
            cost: { type: 'blood', amount: 1 },
        },
        dam: { banned: true },
        bee: { banned: true },
        beehive: {
            health: 3,
            sigils: ['beesWithin', 'mightyLeap'],
        },
        blackGoat: { sigils: ['twoSacs'] },
        bullfrog: { health: 3 },
        catUndead: { banned: true },
        chime: { banned: true },
        direWolfPup: {
            health: 2,
            cost: { type: 'blood', amount: 1 },
        },
        elkCub: { health: 2 },
        fieldMiceFused: { banned: true },
        alpha: { cost: { type: 'bone', amount: 5 } },
        skunk: { cost: { type: 'bone', amount: 2 } },
        grizzly: { health: 6 },
        riverSnapper: { cost: { type: 'blood', amount: 1 } },
        strangePupa: { banned: true },
        mothman: { banned: true },
        bellTentacle: { banned: true },
        handTentacle: { banned: true },
        mirrorTentacle: { banned: true },
        squirrel: { banned: true },
        gravediggerFused: { banned: true },
        skeleton: { banned: true },
        witheredCorpse: { banned: true },
        emptyVessel: { banned: true },
        moxG: { banned: true },
        moxO: { banned: true },
        moxB: { banned: true },
        stoat: {
            desc: 'Note: Health was increased to 3 to make it better than Bullfrog in at least one way. Bears a unique ability from Act 1.',
            health: 3,
        },
        wolfCub: { health: 2 },
        automaton: {
            desc: 'Note: The energy cost of this card was reduced to make it less terrible.',
            cost: { type: 'energy', amount: 2 },
        },
        energyBot: { cost: { type: 'energy', amount: 1 } },
        bolthound: {
            desc: 'Note: Health was increased to 3 to make it equivalent to other "Hound" cards.',
            health: 3,
        },
        explodeBot: {
            face: 'common',
            noSac: true,
        },
        gamblobot: { sigilParams: undefined },
        insectodrone: { health: 2 },
        leapingBot: {
            power: 1,
            cost: { type: 'energy', amount: 3 },
        },
        meatbot: {
            name: 'M3atB0t',
            power: 0,
            health: 1,
            cost: { type: 'energy', amount: 2 },
            sigils: ['twoSacs'],
        },
        sentryBotFused: { banned: true },
        steambot: {
            desc: 'Note: This card\'s attack was increased to make it worth 6 energy.',
            power: 3,
        },
        banshee: {
            health: 3,
            cost: { type: 'bone', amount: 3 },
        },
        bonelordHorn: {
            desc: 'Note: This card gives only 1 bone per 1 energy due to the previous effect being overpowered in combination with Bone Heap.',
            rare: true,
            scrybe: 'undead',
            sigilParams: undefined,
        },
        boneHeap: { sigilParams: undefined },
        franknstein: { conduit: true },
        pharoahsPets: {
            rare: true,
            scrybe: 'undead',
        },
        ghostShip: { cost: { type: 'bone', amount: 2 } },
        skeletonMage: { cost: { type: 'bone', amount: 3 } },
        tombRobber: {
            desc: 'Note: Withered corpses have the Boneless sigil and will not drop bones. This change was made to prevent multiple infinite combos involving Tomb Robber.',
            sigilParams: undefined,
        },
        zombie: {
            desc: 'This card was given the stinky sigil to differentiate it from Opossum. Suggested by FishGuy101.',
            cost: { type: 'bone', amount: 3 },
            sigils: ['stinky'],
        },
        blueMage: {
            rare: true,
            scrybe: 'wizard',
        },
        blueMageFused: { banned: true },
        hoverMage: { health: 2 },
        greenMage: { power: 'moxCards' },
        masterGO: {
            desc: 'He got buffed a while back. Thanks FishGuy101!',
            health: 4,
            sigils: ['gemDependant', 'bistrike'],
        },
        masterOB: {
            desc: 'Note: Attack was increased to make it an acceptable rare card and to demonstrate its sigil effect more clearly.',
            health: 3,
        },
        moxAll: { banned: true },
        muscleMage: { health: 2 },
        practiceMage: { sigils: ['stone'] },
        deadHand: null,
    },
    deckRules: {
        minCards: 20,
        maxCards: 35,
        maxRares: 5,
        maxRareCopies: 1,
    },
    sideDecks: {
        squirrels: {
            name: 'Squirrels',
            size: 10,
            pool: ['squirrel'],
        },
        skeletons: {
            name: 'Skeletons',
            size: 10,
            pool: ['skeleton'],
        },
        vessels: {
            name: 'Vessels',
            size: 10,
            pool: ['emptyVessel'],
        },
        mox: {
            name: 'Mox',
            size: 10,
            pool: ['moxG', 'moxO', 'moxB'],
        },
        // TODO: add sigiled vessels
    },
    sigilParams: {
        detonator: [5],
        skeletonStrafe: ['skeleton', 2, 1],
    },
});
