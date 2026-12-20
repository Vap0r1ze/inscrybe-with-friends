// Pages that show a game board: on phones they fit the board to the screen and offer fullscreen
const gamePages = ['/play/lobby/[lobbyId]/game', '/play/playtest'];

export function isGamePage(pathname: string) {
    return gamePages.includes(pathname);
}
