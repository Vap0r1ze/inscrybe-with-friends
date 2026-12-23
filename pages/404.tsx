import styles from './index.module.css';
import { useRouter } from 'next/router';
import { Button } from '@/components/inputs/Button';
import { Text } from '@/components/ui/Text';

/** Laid out like the home page. */
export default function NotFound() {
    const router = useRouter();

    return <main className={styles.home}>
        <div className={styles.logo} role="img" aria-label="Inscrybe logo" />
        <div className={styles.title}>
            <h1><Text size={24}>404</Text></h1>
            <Text size={14} className={styles.subtitle}>Page not found</Text>
        </div>
        <Button className={styles.back} onClick={() => router.push('/')}>
            <Text size={12}>Back to Home</Text>
        </Button>
    </main>;
}
