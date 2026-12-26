export const MAX_NAME_LENGTH = 32;

/** The name as it's saved: single spaces, and nothing invisible that could make it look empty or like someone else's. */
export function cleanPlayerName(name: string) {
    return name
        .replace(/\s+/g, ' ')
        .replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu, '')
        .trim();
}
