import styles from '../SignInOptions.module.css';
import home from '@/pages/index.module.css';
import { Box } from '../ui/Box';
import { Text } from '../ui/Text';
import { NameForm } from './NameForm';

/** Asked once, after a first sign-in with Google. */
export function PickName() {
    return <main className={styles.page}>
        <div className={home.logo} role="img" aria-label="Inscrybe logo" />
        <Box className={styles.panel}>
            <h1><Text size={16}>Pick a name</Text></h1>
            <Text size={12}>This is what other players see. We don&apos;t show them your Google name or picture.</Text>
            <NameForm name="" stacked button={<Text size={12}>Start Playing</Text>} />
        </Box>
    </main>;
}
