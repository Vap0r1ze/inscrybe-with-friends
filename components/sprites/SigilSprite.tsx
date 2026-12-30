import styles from './SigilSprite.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { getSigilIcon, isSigil } from '@/lib/defs/sigils';
import { Text } from '../ui/Text';
import { Sprite } from './Sprite';

export function SigilSprite({ sigil, scale = 1 }: { sigil: string, scale?: number }) {
    const name = isSigil(sigil) ? getSigilIcon(sigil) : sigil;
    if (Object.hasOwn(Spritesheets.sigils.sprites, name)) return <Sprite sheet={Spritesheets.sigils} name={name} scale={scale} />;
    return <div className={styles.missing} style={{ width: `${17 * scale}em`, height: `${17 * scale}em` }}>
        <Text size={9}>?</Text>
    </div>;
}
