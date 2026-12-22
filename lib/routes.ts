// Pages that show a game board: on phones they fit the board to the screen and offer fullscreen
const gamePages = ['/play/game/[gameId]', '/play/playtest', '/play/replay/[gameId]'];

export function isGamePage(pathname: string) {
    return gamePages.includes(pathname);
}

/** Everything under /play needs a signed-in user. */
export function isPlayPage(pathname: string) {
    return /^\/play(?:\/|$)/.test(pathname);
}
