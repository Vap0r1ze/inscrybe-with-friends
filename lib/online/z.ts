import { z } from 'zod';
import { RULESET_IDS } from '../defs/prints';
import { Sigil, isSigil } from '../defs/sigils';
import { FightFeatures, FightOptions, FightSide } from '../engine/Fight';
import { DeckCards, DeckType } from '../engine/Deck';
import { Action, ActionRes, PlayerMessage } from '../engine/Actions';

// TODO: make more restrictive: maximum array sizes, print id enums, string max lengths, etc.

export const zFightOptions = z.object({
    lanes: z.number(),
    features: z.array(z.union([
        z.literal(FightFeatures.Anticipated),
        z.literal(FightFeatures.EarlyPlay),
        z.literal(FightFeatures.Rotary),
        z.literal(FightFeatures.Starvation),
        z.literal(FightFeatures.FairHand),
        z.literal(FightFeatures.NoSecondDraw),
    ])),
    startingHand: z.number(),
    lives: z.number(),
    hammersPerTurn: z.number(),
    ruleset: z.enum(RULESET_IDS),
}) satisfies z.ZodType<FightOptions>;

export { defaultFightOptions } from '../gameSettings';

export const zDeckCards = z.object({
    main: z.array(z.string()),
    side: z.array(z.string()),
}) satisfies z.ZodType<DeckCards>;

const MAX_SAVED_CARDS = 200;
const MAX_PRINT_ID_LENGTH = 100;
const MAX_SACS = 20;

const zShortArray = <T extends z.ZodTypeAny>(item: T, max: number, message: string) =>
    z.custom<z.input<T>[]>(value => Array.isArray(value) && value.length <= max, message).pipe(z.array(item));

const zSavedCards = zShortArray(z.string().max(MAX_PRINT_ID_LENGTH), MAX_SAVED_CARDS, `Decks can have up to ${MAX_SAVED_CARDS} cards`);

export const zSavedDeckCards = z.object({
    main: zSavedCards,
    side: zSavedCards,
}) satisfies z.ZodType<DeckCards>;

export const zFightSide = z.union([z.literal('player'), z.literal('opposing')]) satisfies z.ZodType<FightSide>;

export const zFightSides = z.object({
    player: z.string(),
    opposing: z.string(),
}) satisfies z.ZodType<Record<FightSide, string>>;

// export const zShuffledDecks = z.object({
//     main: z.array(z.number()),
//     side: z.array(z.number()),
// }) satisfies z.ZodType<ShuffledDecks>;

// export const zFightHost = z.object({
//     fight: {},
//     decks: z.record(zFightSide, zShuffledDecks),
// }) satisfies z.ZodType<FightHost>;

// export const zEvent = z.object({
//     type: z.string(),
//     side: zFightSide,
// });

export const zDeckType = z.union([z.literal('main'), z.literal('side')]) satisfies z.ZodType<DeckType>;

export const zAction = z.union([
    z.object({
        type: z.literal('draw'),
        deck: zDeckType,
    }),
    z.object({
        type: z.literal('bellRing'),
    }),
    z.object({
        type: z.literal('hammer'),
        lane: z.number(),
    }),
    z.object({
        type: z.literal('play'),
        card: z.number(),
        lane: z.number(),
        sacs: zShortArray(z.number(), MAX_SACS, 'Too many sacrifices').optional(),
    }),
    z.object({
        type: z.literal('activate'),
        lane: z.number(),
        sigil: z.custom<Sigil>(value => typeof value === 'string' && isSigil(value), 'Unknown sigil'),
    }),
]) satisfies z.ZodType<Action>;

export const zActionRes = z.union([
    z.object({
        type: z.literal('pick'),
        idx: z.number(),
    }),
    z.object({
        type: z.literal('chooseDraw'),
        idx: z.number(),
    }),
    z.object({
        type: z.literal('trade'),
        card: z.number(),
        idx: z.number(),
    }),
    z.object({
        type: z.literal('relocate'),
        move: z.tuple([z.number(), z.number()]),
    }),
]) satisfies z.ZodType<ActionRes>;

export const zPlayerMessage = z.union([z.object({
    type: z.literal('action'),
    action: zAction,
}), z.object({
    type: z.literal('response'),
    res: zActionRes,
})]) satisfies z.ZodType<PlayerMessage>;
