import { Spritesheet } from '.';

export const StatSprites: Spritesheet = {
    path: '/assets/gbc/stats.png',
    size: [54, 15],
    tiled: {
        tileSize: [8, 13],
        borderWidth: { in: 3, out: 1 },
    },
    sprites: {
        hand: [0, 0],
        mirror: [1, 0],
        bells: [2, 0],
        ants: [3, 0],
        moxes: [4, 0],
        moxCards: [4, 0],
    },
};

/** The same symbols cut to their edges: on cards they line up with the numbers, which leaves the short ones low in their tile. */
export const StatIconSprites: Spritesheet = {
    path: StatSprites.path,
    size: StatSprites.size,
    sprites: {
        hand: [1, 8, 8, 6],
        mirror: [12, 1, 6, 13],
        bells: [23, 8, 7, 6],
        ants: [34, 2, 6, 12],
        moxes: [45, 8, 7, 6],
        moxCards: [45, 8, 7, 6],
    },
};
