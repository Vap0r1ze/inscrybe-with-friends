import type { SpecialStat, Tribe } from '../engine/Card';

export interface RulebookPage {
    title: string;
    /** Can link to other entries, like sigil descriptions. */
    description: string;
}

/** Rules that aren't about one card or sigil. Linked as `[id]` or `[id|text]`. */
export const basePages = {
    power: {
        title: 'Power',
        description: 'How much damage a card deals when it attacks. A card with 0 Power doesn\'t attack.',
    },
    health: {
        title: 'Health',
        description: 'How much damage a card can take. It perishes when its Health reaches 0.',
    },
    blood: {
        title: 'Blood',
        description: 'Paid by sacrificing your cards on the board. Most cards are worth 1 Blood each.',
    },
    bones: {
        title: 'Bones',
        description: 'You get 1 Bone each time one of your cards dies. You keep them until you spend them on cards or sigils.',
    },
    energy: {
        title: 'Energy',
        description: 'Spent to play cards and use some sigils. At the start of your turn, your max Energy goes up by 1, to at most 6, and your Energy refills.',
    },
    mox: {
        title: 'Gems',
        description: 'Green, Orange and Blue Gems come from cards on your side of the board, mostly [tribe:mox|Mox] cards. You need the right Gems to play a card, but they are not used up.',
    },
    activate: {
        title: 'Activate',
        description: 'Click this sigil on your turn to use it. You can use it as often as you can pay for it.',
    },
    circuit: {
        title: 'Circuit',
        description: 'Two Conduit cards on your side of the board complete a circuit. The spaces between them are inside it.',
    },
} satisfies Record<string, RulebookPage>;

/** Tribes that card text links to, as `[tribe:id|text]`. The cards in the tribe are listed after the text. */
export const tribePages: Partial<Record<Tribe, RulebookPage>> = {
    ant: { title: 'Ant', description: 'Cards counted by [stat:ants|Ant Power].' },
    mox: { title: 'Mox', description: 'Cards that provide [mox|Gems].' },
    tentacle: { title: 'Tentacle', description: 'What a card with [sigil:waterborneTentacle|Kraken Waterborne] can become.' },
};

/** Power that depends on the board, shown as a symbol instead of a number. */
export const statPages: Record<SpecialStat, RulebookPage> = {
    ants: { title: 'Ant Power', description: 'This card\'s [power|Power] is the number of [tribe:ant|Ants] on your side of the board, up to 2.' },
    hand: { title: 'Hand Power', description: 'This card\'s [power|Power] is the number of cards in your hand.' },
    bells: {
        title: 'Bell Power',
        description: 'This card\'s [power|Power] is 4 in the leftmost space, and 1 less for each space to the right. It gains 1 for each [print:chime|Chime] next to it.',
    },
    mirror: { title: 'Mirror Power', description: 'This card\'s [power|Power] is the same as the opposing card\'s.' },
    moxes: { title: 'Green Gem Power', description: 'This card\'s [power|Power] is the number of cards on your side of the board that provide a Green [mox|Gem].' },
    moxCards: { title: 'Mox Power', description: 'This card\'s [power|Power] is the number of [tribe:mox|Mox] cards on your side of the board.' },
};
