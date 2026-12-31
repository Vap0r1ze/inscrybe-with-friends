import { Spritesheet } from '.';

export const IconSprites: Spritesheet = {
    path: '/assets/icons.png',
    size: [91, 61],
    sprites: {
        settings: [1, 1, 19, 19],
        fullscreen: [21, 1, 19, 19],
        fullscreenExit: [41, 1, 19, 19],
        book: [71, 1, 19, 19],
        dots: [61, 1, 3, 13],

        disk: [1, 21, 15, 15],
        // The empty column on the right makes the width even, so it centers on whole pixels in the side deck button
        pencil: [17, 21, 12, 11],
        plus: [33, 21, 15, 15],
        trash: [49, 21, 15, 15],
        caret: [65, 21, 5, 5],

        eye: [1, 37, 14, 7],
        back: [17, 37, 7, 7],
        close: [25, 37, 7, 7],
        list: [33, 37, 7, 7],

        clipboard: [1, 45, 15, 15],
        search: [17, 45, 10, 10],
    },
};
