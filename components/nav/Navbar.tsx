import styles from './Navbar.module.css';
import classNames from 'classnames';
import Link from 'next/link';
import { trpc } from '@/lib/trpc';
import { Avatar } from '../ui/Avatar';
import { Text } from '../ui/Text';
import { Settings } from './Settings';
import { RulebookButton } from './RulebookButton';
import { Breadcrumbs } from './Breadcrumbs';
import { DiscordPopup } from './popups/DiscordPopup';
import { Fullscreen } from './Fullscreen';
import { Tools } from './Tools';
import { useRouter } from 'next/router';
import { isGamePage } from '@/lib/routes';

export interface NavbarProps {
    className?: string;
}
export function Navbar({ className }: NavbarProps) {
    const { data: session } = trpc.user.getSession.useQuery(void 0, {
        refetchOnWindowFocus: false,
    });
    const user = session?.user;
    const router = useRouter();

    return <div className={classNames(styles.nav, className)}>
        <Link href="/" className={styles.logo} aria-label="Home" />
        <Breadcrumbs />
        {router.pathname === '/play' && <Tools />}
        <div style={{ flex: 1 }} />
        {user && <div className={styles.user}>
            <Avatar name={user.name} userId={user.id} light tooltip={false} />
            <Text size={12} className={styles.userName}>{user.name}</Text>
        </div>}
        {isGamePage(router.pathname) && <Fullscreen />}
        <RulebookButton />
        <Settings />
        <DiscordPopup />
    </div>;
}
