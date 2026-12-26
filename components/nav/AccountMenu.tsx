import styles from './AccountMenu.module.css';
import { useState } from 'react';
import { AccountSettings } from '../account/AccountSettings';
import { DeleteAccountModal } from '../account/DeleteAccount';
import { Avatar } from '../ui/Avatar';
import { Text } from '../ui/Text';

export interface AccountMenuProps {
    user: { id: string, name: string };
}
/** The signed-in player's avatar and name, which open their account settings. */
export function AccountMenu({ user }: AccountMenuProps) {
    const [open, setOpen] = useState<'settings' | 'delete' | null>(null);
    const close = () => setOpen(null);

    return <>
        <button className={styles.user} aria-label="Account Settings" data-hover-blip onClick={() => setOpen('settings')}>
            <Avatar name={user.name} userId={user.id} light />
            <Text size={12} className={styles.userName}>{user.name}</Text>
        </button>
        {open === 'settings' && <AccountSettings user={user} onDelete={() => setOpen('delete')} onClose={close} />}
        {open === 'delete' && <DeleteAccountModal onClose={close} />}
    </>;
}
