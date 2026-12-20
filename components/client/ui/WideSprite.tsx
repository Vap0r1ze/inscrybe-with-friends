import { Spritesheet } from '@/lib/spritesheets';
import { useSpriteImage } from '@/hooks/useSpriteImage';
import { CSSProperties } from 'react';

export interface WideSpriteProps {
    sheet: Spritesheet;
    name: string;
    /** Sprite columns kept on each side; the column just inside the left cap is repeated between them. */
    cap: number;
    className?: string;
    style?: CSSProperties;
}
/**
 * Draws a button sprite wider than it is, keeping its icon centered: the edges stay, a plain
 * column of the button fills the middle, and the icon (everything between the caps) sits on top.
 */
export function WideSprite({ sheet, name, cap, className, style }: WideSpriteProps) {
    const frame = useSpriteImage(sheet, name, {
        key: `frame${cap}`,
        draw(ctx, sprite) {
            ctx.drawImage(sprite, 0, 0);
            for (let x = cap + 1; x < sprite.width - cap; x++) {
                ctx.clearRect(x, 0, 1, sprite.height);
                ctx.drawImage(sprite, cap, 0, 1, sprite.height, x, 0, 1, sprite.height);
            }
        },
    });
    const icon = useSpriteImage(sheet, name, {
        key: `icon${cap}`,
        width: w => w - cap * 2,
        draw(ctx, sprite) {
            ctx.drawImage(sprite, -cap, 0);
        },
    });
    const [, , w, h] = sheet.sprites[name];

    return <div className={className} style={{
        position: 'relative',
        height: `${h}em`,
        borderStyle: 'solid',
        borderColor: 'transparent',
        borderWidth: 0,
        borderImage: frame ? `url(${frame}) 0 ${cap} 0 ${cap} fill / 0 ${cap}em 0 ${cap}em / 0 stretch` : undefined,
        imageRendering: 'pixelated',
        ...style,
    }}>
        {icon && <div style={{
            position: 'absolute',
            top: 0,
            left: `calc(50% - ${(w - cap * 2) / 2}em)`,
            width: `${w - cap * 2}em`,
            height: `${h}em`,
            backgroundImage: `url(${icon})`,
            backgroundSize: '100% 100%',
            imageRendering: 'pixelated',
        }} />}
    </div>;
}
