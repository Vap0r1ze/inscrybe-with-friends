import { signIn } from 'next-auth/react';
import { useEffect } from 'react';
import { isLocalDevelopment } from '@/lib/environment';

/** Goes to sign-in, and comes back to this page after. */
export function startSignIn() {
    if (isLocalDevelopment) window.location.assign('/auth/signin');
    else signIn('discord');
}

/** Sends the visitor to sign-in as soon as `needed` is true. */
export function useSignIn(needed: boolean) {
    useEffect(() => {
        if (!needed) return;
        if (isLocalDevelopment) window.location.replace('/auth/signin');
        else signIn('discord');
    }, [needed]);
}
