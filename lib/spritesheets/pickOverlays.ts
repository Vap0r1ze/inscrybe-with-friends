import { Spritesheet } from '.';

export const PickOverlaySprites: Spritesheet = {
    path: '/assets/gbc/pick_overlays.png',
    size: [451, 119],
    tiled: {
        tileSize: [44, 58],
        borderWidth: { in: 1, out: 1 },
    },
    sprites: {
        sniper: [0, 0],
        sniperHover: [0, 1],
        shackler: [1, 0],
        shacklerHover: [1, 1],
        mageArmor: [2, 0],
        mageArmorHover: [2, 1],
        stenchLatch: [3, 0],
        stenchLatchHover: [3, 1],
        burialLatch: [4, 0],
        burialLatchHover: [4, 1],
        shieldLatch: [5, 0],
        shieldLatchHover: [5, 1],
        skyLatch: [6, 0],
        skyLatchHover: [6, 1],
        vindictive: [7, 0],
        vindictiveHover: [7, 1],
        activatedSacrificeHealth: [8, 0],
        activatedSacrificeHealthHover: [8, 1],
        hopper: [9, 0],
        hopperHover: [9, 1],
    },
};
