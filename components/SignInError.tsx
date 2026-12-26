import styles from '@/pages/index.module.css';
import classNames from 'classnames';
import { useRouter } from 'next/router';
import { AuthErrors } from '@/lib/constants';
import { useInstalledApp } from '@/hooks/useInstalledApp';
import { Button } from './inputs/Button';
import { Text } from './ui/Text';

export interface SignInErrorProps {
    /** A key of AuthErrors. Others are shown small, to quote in a bug report */
    code?: string | null;
}
/** Laid out like the home page. */
export function SignInError({ code }: SignInErrorProps) {
    const router = useRouter();
    const installed = useInstalledApp();
    const message = code ? AuthErrors[code] : undefined;

    return <main className={classNames(styles.home, styles.signInError)}>
        <div className={styles.logo} role="img" aria-label="Inscrybe logo" />
        <div className={styles.title} role="alert">
            <h1><Text size={24}>Sign-in failed</Text></h1>
            <Text size={12} className={styles.subtitle}>{message ?? 'Something went wrong on our side.'}</Text>
            {code && !message && <Text className={styles.subtitle}>Error: {code}</Text>}
        </div>
        <div className={styles.actions}>
            <Button className={styles.back} onClick={() => router.push('/play')}>
                <Text size={12}>Try Again</Text>
            </Button>
            {/* The app has no home page: its Play menu would only start sign-in again */}
            {!installed && <Button className={styles.back} onClick={() => router.push('/')}>
                <Text size={12}>Back to Home</Text>
            </Button>}
        </div>
    </main>;
}
