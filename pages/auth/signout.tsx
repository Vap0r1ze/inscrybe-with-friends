import { signOut } from 'next-auth/react';
import { useEffect, useRef } from 'react';
import { useHomeHref } from '@/hooks/useInstalledApp';

/** Signs out as soon as it opens. A page of its own, so that leaving for it asks about unsaved changes first. */
export default function SignOut() {
    const homeHref = useHomeHref();
    const startedRef = useRef(false);

    useEffect(() => {
        // Two at once would spoil each other's CSRF token, and neither would sign out
        if (startedRef.current) return;
        startedRef.current = true;
        // Replaces this page in the history, or going back would land here and sign out again
        signOut({ redirect: false }).finally(() => window.location.replace(homeHref));
    }, [homeHref]);

    return null;
}
