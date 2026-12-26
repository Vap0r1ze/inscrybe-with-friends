import styles from './AccountSettings.module.css';
import { trpc } from '@/lib/trpc';
import { Button } from '../inputs/Button';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import { Text } from '../ui/Text';
import { NameForm } from './NameForm';

const providerNames: Partial<Record<string, string>> = { discord: 'Discord', google: 'Google' };

export interface AccountSettingsProps {
    user: { id: string, name: string };
    onDelete: () => void;
    onClose: () => void;
}
export function AccountSettings({ user, onDelete, onClose }: AccountSettingsProps) {
    const { data: provider } = trpc.user.getProvider.useQuery(void 0, { refetchOnWindowFocus: false });
    const providerName = provider && providerNames[provider];

    return <Modal title="Account Settings" wide onClose={onClose}>
        <div className={styles.player}>
            <Avatar name={user.name} userId={user.id} size={32} />
            <NameForm className={styles.name} name={user.name} label="Name" button={<Text>Save</Text>} />
        </div>
        <Text className={styles.muted}>
            Other players see your name and picture.{provider === 'discord' && ' The picture is the one you use on Discord.'}
        </Text>
        <Button className={styles.signOut} href="/auth/signout"><Text size={12}>Sign Out</Text></Button>
        <div className={styles.links}>
            <Text className={styles.muted}>{providerName && `Signed in with ${providerName}`}</Text>
            <button className={styles.link} onClick={onDelete}><Text>Delete Account</Text></button>
        </div>
    </Modal>;
}
