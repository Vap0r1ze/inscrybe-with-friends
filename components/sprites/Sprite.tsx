import { Spritesheet } from '@/lib/spritesheets';

export interface SpriteProps {
    sheet: Spritesheet;
    name: string;
    className?: string;
    /**
     * Draws the sprite this much smaller or larger, straight from the sheet, so its pixels are only
     * ever scaled up to the screen (never shrunk first and then scaled, which drops rows).
     */
    scale?: number;
}
export function Sprite({ className, sheet, name, scale = 1 }: SpriteProps) {
    const sprite = sheet.sprites[name];
    if (!sprite) throw new Error(`Sprite ${name} not found in sheet ${sheet.path}`);

    let [x, y] = sprite;
    const [sheetWidth, sheetHeight] = sheet.size;
    const [tileWidth, tileHeight] = sprite.length === 4 ? sprite.slice(2, 4) : sheet.tiled?.tileSize ?? [1, 1];
    if (sheet.tiled && sprite.length === 2) {
        x = sheet.tiled.borderWidth.out + x * (sheet.tiled.tileSize[0] + sheet.tiled.borderWidth.in);
        y = sheet.tiled.borderWidth.out + y * (sheet.tiled.tileSize[1] + sheet.tiled.borderWidth.in);
    }

    return <div className={className} style={{
        backgroundImage: `url(${sheet.path})`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${sheetWidth * scale}em ${sheetHeight * scale}em`,
        backgroundPosition: `-${x * scale}em -${y * scale}em`,
        imageRendering: 'pixelated',
        width: `${tileWidth * scale}em`,
        height: `${tileHeight * scale}em`,
    }}/>;
}
