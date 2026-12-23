export const AuthErrors: Record<string, string> = {
    // Auth.js sends this when Discord returns without signing in, e.g. after pressing Cancel there
    OAuthCallbackError: 'Discord sign-in was cancelled or did not finish.',
    not_verified: 'You must verify your Discord account to sign in.',
};
