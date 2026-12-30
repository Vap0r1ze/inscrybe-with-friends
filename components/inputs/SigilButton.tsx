import styles from './SigilButton.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { ActivatedSigilSprites, getSigilButtonSprite } from '@/lib/spritesheets/activatedSigils';
import { Sprite } from '../sprites/Sprite';
import { Text } from '../ui/Text';

export interface SigilButtonProps {
    sigil: string;
    /** The sigil's params, since the button shows its cost. */
    params?: readonly unknown[];
    onClick?: () => void;
}
export function SigilButton({ sigil, params, onClick }: SigilButtonProps) {
    const name = getSigilButtonSprite(sigil, params);
    return <div className={styles.button} onClick={onClick}>
        <div className={styles.buttonBase}>
            {Object.hasOwn(ActivatedSigilSprites.sprites, name)
                ? <Sprite sheet={Spritesheets.buttonSigils} name={name} />
                : <div className={styles.missing}><Text size={9}>?</Text></div>}
        </div>
        <div className={styles.buttonBottom}></div>
    </div>;
}
