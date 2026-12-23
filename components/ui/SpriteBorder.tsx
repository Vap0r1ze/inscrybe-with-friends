import { Spritesheet } from '@/lib/spritesheets';
import { useSpriteImage } from '@/hooks/useSpriteImage';
import { CSSProperties, ReactNode } from 'react';

export interface SpriteBorderProps {
    sheet: Spritesheet;
    name: string;
    /** Edges kept as-is, in sprite pixels: [top, right, bottom, left]. The middle repeats to fill. */
    slice: [number, number, number, number];
    className?: string;
    style?: CSSProperties;
    children?: ReactNode;
}
/** A box drawn with a sprite as a 9-slice (CSS border-image), at 1em per sprite pixel. */
export function SpriteBorder({ sheet, name, slice, className, style, children }: SpriteBorderProps) {
    const url = useSpriteImage(sheet, name);
    const [t, r, b, l] = slice;

    return <div className={className} style={{
        borderStyle: 'solid',
        borderColor: 'transparent',
        borderWidth: 0,
        borderImage: url ? `url(${url}) ${t} ${r} ${b} ${l} fill / ${t}em ${r}em ${b}em ${l}em / 0 repeat` : undefined,
        imageRendering: 'pixelated',
        ...style,
    }}>{children}</div>;
}
