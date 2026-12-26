import styles from './AccountMenu.module.css';
import { useState } from 'react';
import Link from 'next/link';
import { useClickOutside } from '@mantine/hooks';
import { Avatar } from '../ui/Avatar';
import { Text } from '../ui/Text';

export interface AccountMenuProps {
    user: { id: string, name?: string | null };
}
/** The signed-in player's avatar and name, which open a menu to sign out. */
export function AccountMenu({ user }: AccountMenuProps) {
    const [open, setOpen] = useState(false);
    const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));

    return <div ref={ref} className={styles.account} onKeyDown={event => event.key === 'Escape' && setOpen(false)}>
        <button className={styles.user} aria-label="Account" aria-expanded={open} data-hover-blip onClick={() => setOpen(open => !open)}>
            <Avatar name={user.name} userId={user.id} light />
            <Text size={12} className={styles.userName}>{user.name}</Text>
        </button>
        {open && <div className={styles.menu}>
            <Link className={styles.item} href="/auth/signout" data-hover-blip onClick={() => setOpen(false)}>
                <Text>Sign Out</Text>
            </Link>
        </div>}
    </div>;
}
