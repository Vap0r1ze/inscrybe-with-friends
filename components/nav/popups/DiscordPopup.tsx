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
        <Text size={12}>Inscrybe has a <a className={styles.discordLink} href={DISCORD_LINK} target="_blank">Discord server</a></Text>
        <Text size={12}>I&apos;m adding new things all the time, and I&apos;d love to hear your feedback. It&apos;s also a good place to find people to play with</Text>
        <Button className={styles.button} onClick={() => close()}><Text size={12}>Omg sick I joined</Text></Button>
        <Button className={styles.button} onClick={() => close()}><Text size={12}>I&apos;ll join later in Settings</Text></Button>
    </Modal>;
}
