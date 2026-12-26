export const isLocalDevelopment =
    process.env.APP_MODE === 'local'
    || process.env.NEXT_PUBLIC_APP_MODE === 'local';

/** Whether players can also sign in with Google. Without its keys, sign-in goes straight to Discord. Set in next.config.js. */
export const hasGoogleSignIn = process.env.NEXT_PUBLIC_GOOGLE_SIGN_IN === 'true';
