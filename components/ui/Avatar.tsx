import styles from './Avatar.module.css';
import classNames from 'classnames';
import Image from 'next/image';
import { isLocalDevelopment } from '@/lib/environment';
import { Text } from './Text';

export interface AvatarProps {
    name?: string | null;
    // Whose picture to show, fetched fresh from Discord through /api/avatar
    userId?: string | null;
    // Outer size in game pixels, border included
    size?: number;
    // Draw a paper border, for avatars on the dark ground
    light?: boolean;
    className?: string;
}
export function Avatar({ name, userId, size = 16, light, className }: AvatarProps) {
    // Local dev users have no real picture, so they get a letter
    const showImage = userId && !isLocalDevelopment;

    return <span
        className={classNames(styles.avatar, className, { [styles.light]: light })}
        style={{ width: `${size}em`, height: `${size}em` }}
        title={name ?? undefined}
    >
        {showImage
            ? <Image className={styles.image} src={`/api/avatar/${userId}`} width={32} height={32} unoptimized alt={name ? `${name}'s avatar` : 'Avatar'} />
            : <Text size={Math.round(size * 0.6)}>{name?.[0]?.toUpperCase() ?? '?'}</Text>}
    </span>;
}
