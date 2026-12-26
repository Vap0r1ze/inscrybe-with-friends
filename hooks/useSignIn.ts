import { signIn } from 'next-auth/react';
import { useEffect } from 'react';
import { hasGoogleSignIn, isLocalDevelopment } from '@/lib/environment';

function getSignInPage() {
    return `/auth/signin?${new URLSearchParams({ callbackUrl: window.location.pathname + window.location.search })}`;
}

/** With only one way to sign in there is nothing to pick, so that goes straight to Discord. */
const hasSignInPage = isLocalDevelopment || hasGoogleSignIn;

/** Goes to sign-in, and comes back to this page after. */
export function startSignIn() {
    if (hasSignInPage) window.location.assign(getSignInPage());
    else signIn('discord');
}

/** Sends the visitor to sign-in as soon as `needed` is true. */
export function useSignIn(needed: boolean) {
    useEffect(() => {
        if (!needed) return;
        if (hasSignInPage) window.location.replace(getSignInPage());
        else signIn('discord');
    }, [needed]);
}
