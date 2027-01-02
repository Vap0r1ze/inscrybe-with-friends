import { Spritesheet } from '.';

export type BattleTheme = 'nature' | 'undead';

export const BattleSprites = (id: BattleTheme): Spritesheet => ({
    path: `/assets/gbc/fight/${id}.png`,
    size: [573, 252],
    sprites: {
        slot: [0, 0, 44, 58],
        slotHover: [45, 0, 44, 58],
        earlySlot: [0, 59, 44, 32],
        earlySlotHover: [0, 59, 44, 32],

        bones: [90, 60, 11, 16],
        energy: [90, 0, 12, 15],
        energyUsed: [103, 0, 12, 15],
        energyEmpty: [116, 0, 12, 15],
        blood: [90, 44, 11, 15],
        bloodEmpty: [102, 44, 11, 15],
        moxBEmpty: [90, 16, 12, 13],
        moxB: [90, 30, 12, 13],
        moxGEmpty: [103, 16, 12, 13],
        moxG: [103, 30, 12, 13],
        moxOEmpty: [116, 16, 12, 13],
        moxO: [116, 30, 12, 13],

        bellDisabled: [25, 214, 91, 36],
        bell: [25, 177, 91, 36],
        bellHover: [25, 140, 91, 36],
        bellActive: [25, 103, 91, 36],

        hammerDisabled: [253, 219, 27, 21],
        hammer: [253, 153, 27, 21],
        hammerHover: [253, 175, 27, 21],
        hammerActive: [253, 197, 27, 21],
        hammerSelected: [281, 153, 27, 21],

        stamp_nature: [281, 175, 19, 19],
        stamp_undead: [301, 175, 19, 19],
        stamp_techno: [321, 175, 19, 19],
        stamp_magick: [341, 175, 19, 19],

        board: [262, 0, 178, 152],
        boardLeft: [129, 0, 132, 152],
        boardRight: [441, 0, 132, 152],
        boardBorder: [129, 153, 12, 16],
        middle: [142, 153, 44, 4],

        candleHolder1: [129, 176, 24, 14],
        candleHolder2: [129, 191, 24, 14],
        candleHolder3: [154, 176, 24, 14],
        candle1: [129, 226, 7, 16],
        candle2: [137, 226, 7, 16],
        candle3: [145, 226, 7, 16],
        candleOut1: [153, 226, 7, 16],
        candleOut2: [161, 226, 7, 16],
        candleOut3: [169, 226, 7, 16],
    },
});
