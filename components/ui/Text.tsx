import classNames from 'classnames';
import styles from './Text.module.css';
import { ReactNode, useState, type JSX } from 'react';

interface FitProps {
    children?: ReactNode;
    size: number;
}
function Fit({ children, size }: FitProps) {
    const [scaledSize, setSize] = useState<number>();
    const containerRef = (ref: HTMLElement | null) => {
        const parent = ref?.parentElement;
        if (!ref || !parent || scaledSize != null) return;

        const measure = () => {
            // Not laid out yet (e.g. inside a hidden tab): wait until it is.
            if (!ref.clientWidth || !parent.clientWidth) return false;
            const parentStyle = getComputedStyle(parent);
            const parentWidth = parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight);
            setSize(size * Math.min(1, parentWidth / ref.clientWidth));
            return true;
        };
        if (measure()) return;

        const observer = new ResizeObserver(() => {
            if (measure()) observer.disconnect();
        });
        observer.observe(parent);
        return () => observer.disconnect();
    };

    return <span ref={containerRef} style={{
        visibility: scaledSize == null ? 'hidden' : 'visible',
        fontSize: `${scaledSize ?? size}em`,
    }}>{children}</span>;
}

interface TextProps {
    children?: ReactNode;
    className?: string;
    fit?: boolean;
    size?: number;
    /** Draws a 1 game pixel outline in this color around each glyph. */
    outline?: string;
}
export function Text({ className, children = null, fit, size = 9, outline }: TextProps) {
    const innerSize = fit ? 1 : size;
    const wrapper = (content: JSX.Element) => {
        if (fit) return <Fit size={size}>{content}</Fit>;
        return <>{content}</>;
    };

    return wrapper(<span className={classNames(styles.text, className, {
        [styles.fit]: fit,
    })} style={{
        fontSize: `${innerSize}em`,
        textShadow: outline && outlineShadow(outline, 1 / size),
    }}>{children}</span>);
}

/**
 * A solid outline one game pixel thick, from hard shadows (px is a game pixel in the text's em).
 * Font strokes are thinner than a game pixel, so shadows only a full pixel out leave gaps: half steps fill them.
 */
function outlineShadow(color: string, px: number) {
    const steps = [-1, -0.5, 0, 0.5, 1];
    const offsets = steps.flatMap(x => steps.map(y => [x, y])).filter(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) === 1);
    return offsets.map(([x, y]) => `${x * px}em ${y * px}em 0 ${color}`).join(', ');
}
