import { Spritesheet } from '@/lib/spritesheets';
import { useAwaiter } from './useAsync';

const cache = new Map<string, string>();

/** How a sprite is copied out of its sheet: a variant key plus a canvas step that may redraw it. */
export interface SpriteImageVariant {
    key: string;
    width?: (spriteW: number) => number;
    draw: (ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement) => void;
}

/** Cuts one sprite out of its sheet into a data URL, for CSS that needs a standalone image (border-image). */
export function useSpriteImage(sheet: Spritesheet, name: string, variant?: SpriteImageVariant) {
    const cacheKey = `${sheet.path}:${name}:${variant?.key ?? ''}`;
    const cached = cache.get(cacheKey);

    const [computed] = useAwaiter(async () => {
        if (cache.has(cacheKey)) return null;
        const [x, y, w, h] = sheet.sprites[name];
        const img = new Image();
        img.src = sheet.path;
        await img.decode();

        const sprite = document.createElement('canvas');
        sprite.width = w;
        sprite.height = h;
        sprite.getContext('2d')!.drawImage(img, -x, -y);
        if (!variant) return sprite.toDataURL();

        const out = document.createElement('canvas');
        out.width = variant.width?.(w) ?? w;
        out.height = h;
        variant.draw(out.getContext('2d')!, sprite);
        return out.toDataURL();
    }, [cacheKey]);

    if (computed) cache.set(cacheKey, computed);
    return computed ?? cached ?? null;
}
