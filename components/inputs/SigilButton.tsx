import styles from './SigilButton.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { getSigilButtonSprite } from '@/lib/spritesheets/activatedSigils';
import { Sprite } from '../sprites/Sprite';

export interface SigilButtonProps {
    sigil: string;
    /** The sigil's params, since the button shows its cost. */
    params?: readonly unknown[];
    onClick?: () => void;
}
export function SigilButton({ sigil, params, onClick }: SigilButtonProps) {
    return <div className={styles.button} onClick={onClick}>
        <div className={styles.buttonBase}>
            <Sprite sheet={Spritesheets.buttonSigils} name={getSigilButtonSprite(sigil, params)} />
        </div>
        <div className={styles.buttonBottom}></div>
    </div>;
}
