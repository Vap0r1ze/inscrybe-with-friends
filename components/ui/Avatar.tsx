import styles from './Avatar.module.css';
import classNames from 'classnames';
import Image from 'next/image';
import { isLocalDevelopment } from '@/lib/environment';
import { Text } from './Text';

export interface AvatarProps {
    name?: string | null;
    image?: string | null;
    // Outer size in game pixels, border included
    size?: number;
    // Draw a paper border, for avatars on the dark ground
    light?: boolean;
    className?: string;
}
export function Avatar({ name, image, size = 16, light, className }: AvatarProps) {
    // Local dev users have no real picture, so they get a letter
    const showImage = image && !isLocalDevelopment;

    return <span
        className={classNames(styles.avatar, className, { [styles.light]: light })}
        style={{ width: `${size}em`, height: `${size}em` }}
        title={name ?? undefined}
    >
        {showImage
            ? <Image className={styles.image} src={image} width={32} height={32} alt={name ? `${name}'s avatar` : 'Avatar'} />
            : <Text size={Math.round(size * 0.6)}>{name?.[0]?.toUpperCase() ?? '?'}</Text>}
    </span>;
}
