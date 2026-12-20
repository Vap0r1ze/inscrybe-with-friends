import styles from './index.module.css';
import { useRouter } from 'next/router';
import { Button } from '@/components/inputs/Button';
import { Text } from '@/components/ui/Text';

export default function Home() {
    const router = useRouter();

    return <main className={styles.home}>
        <div className={styles.logo} role="img" aria-label="Inscrybe logo" />
        <div className={styles.title}>
            <h1><Text size={24}>Inscrybe</Text></h1>
            <Text size={14} className={styles.subtitle}>w/ Friends</Text>
        </div>
        <Button className={styles.play} onClick={() => router.push('/play')}>
            <Text size={16}>Play</Text>
        </Button>
    </main>;
}
