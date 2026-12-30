import styles from './PortraitSprite.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { Text } from '../ui/Text';
import { Sprite } from './Sprite';

export function PortraitSprite({ portrait }: { portrait: string }) {
    if (Object.hasOwn(Spritesheets.portraits.sprites, portrait)) return <Sprite sheet={Spritesheets.portraits} name={portrait} />;
    return <div className={styles.missing}><Text size={12}>?</Text></div>;
}
