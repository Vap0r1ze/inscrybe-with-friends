import { Spritesheet } from '.';

/** Art drawn over cards: the frame for added sigils, and the mark on cards that can't be sacrificed. */
export const CardMarkSprites: Spritesheet = {
    path: '/assets/gbc/card_marks.png',
    size: [31, 21],
    sprites: {
        stamp: [1, 1, 19, 19],
        noSac: [21, 1, 9, 15],
    },
};
