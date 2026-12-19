export const isLocalDevelopment =
    process.env.APP_MODE === 'local'
    || process.env.NEXT_PUBLIC_APP_MODE === 'local';
