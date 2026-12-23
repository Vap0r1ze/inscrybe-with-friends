import styles from './Settings.module.css';
import { useEffect, useState } from 'react';
import { Sprite } from '../sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { HoverBorder } from '../ui/HoverBorder';

// Hides the browser bars so the game gets the whole screen. Not shown where the browser
// can't go fullscreen (e.g. iPhone Safari).
export function Fullscreen() {
    const [enabled, setEnabled] = useState(false);
    const [active, setActive] = useState(false);

    useEffect(() => {
        setEnabled(document.fullscreenEnabled);
        setActive(!!document.fullscreenElement);
        const onChange = () => setActive(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    if (!enabled) return null;

    const onClick = () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else document.documentElement.requestFullscreen().catch(() => {});
    };

    return <div
        className={styles.modalButton}
        data-hover-target
        data-hover-blip
        role="button"
        aria-label={active ? 'Exit fullscreen' : 'Fullscreen'}
        onClick={onClick}
    >
        <Sprite sheet={Spritesheets.icons} name={active ? 'fullscreenExit' : 'fullscreen'} />
        <HoverBorder color="--ui-dark" inset={-2} />
    </div>;
}
