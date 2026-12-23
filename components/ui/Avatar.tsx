import styles from './Avatar.module.css';
import classNames from 'classnames';
import Image from 'next/image';
import { isLocalDevelopment } from '@/lib/environment';
import { Text } from './Text';

export interface AvatarProps {
    name?: string | null;
    // Whose picture to show, fetched fresh from Discord through /api/avatar
    userId?: string | null;
    // A picture to show instead of looking up the user's
    src?: string;
    // Outer size in game pixels, border included
    size?: number;
    // Draw a paper border, for avatars on the dark ground
    light?: boolean;
    // Show the name on hover, for avatars without the name beside them
    tooltip?: boolean;
    className?: string;
}
export function Avatar({ name, userId, src, size = 16, light, tooltip, className }: AvatarProps) {
    // Local dev users have no real picture, so they get a letter
    const image = src ?? (userId && !isLocalDevelopment ? `/api/avatar/${userId}` : null);

    return <span
        className={classNames(styles.avatar, className, { [styles.light]: light })}
        style={{ width: `${size}em`, height: `${size}em` }}
        data-tooltip={tooltip ? name : undefined}
    >
        {image
            ? <Image className={styles.image} src={image} width={32} height={32} unoptimized alt={name ? `${name}'s avatar` : 'Avatar'} />
            : <Text size={Math.round(size * 0.6)}>{name?.[0]?.toUpperCase() ?? '?'}</Text>}
    </span>;
}
