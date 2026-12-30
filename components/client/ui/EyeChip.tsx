import styles from './EyeChip.module.css';
import classNames from 'classnames';
import { Sprite } from '@/components/sprites/Sprite';
import { Text } from '@/components/ui/Text';
import { Spritesheets } from '@/lib/spritesheets';

export function EyeChip({ label, className }: { label: string, className?: string }) {
    return <div className={classNames(styles.chip, className)} role="status">
        <Sprite className={styles.eye} sheet={Spritesheets.icons} name="eye" />
        <Text size={10}>{label}</Text>
    </div>;
}
