import { SignInError } from '@/components/SignInError';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

export default function AuthInternalError() {
    const router = useRouter();
    const [ready, setReady] = useState(false);
    const errorCode = typeof router.query.error === 'string' ? router.query.error : null;

    useEffect(() => {
        if (!router.isReady) return;
        if (window.opener) {
            window.opener.postMessage({ type: 'signinResult', internalError: errorCode }, window.location.origin);
            window.close();
        }
        setReady(true);
    }, [router.isReady, errorCode]);

    if (!ready) return null;
    return <SignInError message="Something went wrong on our side." code={errorCode} />;
}
