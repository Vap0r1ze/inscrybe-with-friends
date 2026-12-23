import { AuthErrors } from '@/lib/constants';
import { SignInError } from '@/components/SignInError';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

export default function AuthError() {
    const router = useRouter();
    const [ready, setReady] = useState(false);
    const errorCode = typeof router.query.error === 'string' ? router.query.error : null;

    useEffect(() => {
        if (!router.isReady) return;
        if (errorCode && window.opener) {
            window.opener.postMessage({ type: 'signinResult', error: errorCode }, window.location.origin);
            return window.close();
        }
        setReady(true);
    }, [router.isReady, errorCode]);

    if (!ready) return null;
    const message = errorCode ? AuthErrors[errorCode] : undefined;
    return <SignInError message={message ?? 'Something went wrong on our side.'} code={message ? null : errorCode} />;
}
