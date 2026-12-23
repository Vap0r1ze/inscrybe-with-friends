import styles from './DiscordPopup.module.css';
import { Button } from '@/components/inputs/Button';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { useEffect, useState } from 'react';

const DISCORD_LINK = 'https://discord.gg/me2Me5ztMz';

export function DiscordPopup() {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (localStorage.getItem('discordPopupSeed')) return;
        setOpen(true);
    }, []);

    function close() {
        setOpen(false);
        localStorage.setItem('discordPopupSeed', 'true');
    }

    if (!open) return null;
    return <Modal title="Hi players!" locked onClose={close}>
        <Text size={12}>I made a <a className={styles.discordLink} href={DISCORD_LINK} target="_blank">Discord server</a> for Inscrybe w/ Friends</Text>
        <Text size={12}>At some point I may have more time to work on this fangame, and I would love to hear your feedback on things</Text>
        <Button className={styles.button} onClick={() => close()}><Text size={12}>Omg sick I joined</Text></Button>
        <Button className={styles.button} onClick={() => close()}><Text size={12}>I&apos;ll join later in Settings</Text></Button>
    </Modal>;
}
