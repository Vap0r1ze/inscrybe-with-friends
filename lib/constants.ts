export const SITE_URL = 'https://inscrybe.vap.dev';

const DAY = 24 * 60 * 60 * 1000;
/** How long someone can leave a game on their turn before their opponent can claim the win. */
export const CLAIM_AFTER = 3 * DAY;
/** How long before that they start being warned. */
export const CLAIM_WARNING = 2 * DAY;

export const AuthErrors: Record<string, string> = {
    // Auth.js sends this when Discord or Google returns without signing in, e.g. after pressing Cancel there
    OAuthCallbackError: 'Sign-in was cancelled or did not finish.',
    not_verified: 'You must verify your Discord account to sign in.',
};
