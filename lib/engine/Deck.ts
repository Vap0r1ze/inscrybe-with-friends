export const DECK_TYPES = ['main', 'side'] as const;
export type DeckType = typeof DECK_TYPES[number];

export type DeckCards = Record<DeckType, string[]>;
export type ShuffledDecks = Record<DeckType, number[]>;

/** How many decks one player can have */
export const MAX_DECKS = 20;

export const SHARE_CODE_LENGTH = 6;
