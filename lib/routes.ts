// Pages that show a game board: on phones they fit the board to the screen and offer fullscreen
const gamePages = ['/play/game/[gameId]', '/play/playtest', '/play/replay/[gameId]'];

export function isGamePage(pathname: string) {
    return gamePages.includes(pathname);
}

// Watching and replays need no account. A challenge link leads to its game once it starts, and asks for sign-in itself before that
const publicPlayPages = ['/play/game/[gameId]', '/play/replay/[gameId]', '/play/vs/[code]'];

/** Pages of the game itself, with its top bar. They need a signed-in user, except the ones in `isPublicPlayPage`. */
export function isPlayPage(pathname: string) {
    return /^\/play(?:\/|$)/.test(pathname);
}

export function isPublicPlayPage(pathname: string) {
    return publicPlayPages.includes(pathname);
}

/** Page names for the browser tab. Pages about one game or challenge replace theirs once the players are known. */
export const pageNames: Partial<Record<string, string>> = {
    '/play': 'Play',
    '/play/edit-decks': 'Edit Decks',
    '/play/games': 'Games',
    '/play/bots': 'Bots',
    '/play/playtest': 'Playtest',
    '/play/vs/[code]': 'Challenge',
    '/play/game/[gameId]': 'Game',
    '/play/replay/[gameId]': 'Replay',
    '/play/animations': 'Animations',
    '/auth/signin': 'Sign In',
    '/auth/signout': 'Sign Out',
    '/auth/error': 'Sign-In Failed',
    '/auth/internal-error': 'Sign-In Failed',
    '/privacy': 'Privacy Policy',
    '/credits': 'Credits',
    '/delete-account': 'Delete Account',
    '/404': 'Page Not Found',
};
