import styles from './Range.module.css';
import { PointerEvent, ReactNode, useRef, useState } from 'react';
import { Button } from './Button';
import { Spritesheet } from '@/lib/spritesheets';
import { Sprite } from '../sprites/Sprite';
import classNames from 'classnames';

export const rangeSheet: Spritesheet = {
    path: '/assets/sliders.png',
    size: [45, 30],
    tiled: {
        borderWidth: { in: 0, out: 0 },
        tileSize: [15, 18],
    },
    sprites: {
        on: [0, 0],
        off: [1, 0],
        soundOn: [2, 0],
        incr: [1, 18, 12, 12],
        decr: [13, 18, 12, 12],
    },
};

export interface RangeProps {
    className?: string;
    /** Shown above the slider. On phones the - and + buttons move up beside it. */
    label?: ReactNode;
    type?: string;
    min: number;
    max: number;
    steps: number;
    value?: number;
    onChange?: (value: number) => void;
}
export function Range({ className, label, type, min, max, steps, value, onChange }: RangeProps) {
    const [inputStep, setStep] = useState(0);
    const step = value != null ? (value - min) * steps : inputStep;
    const changeStep = (newStep: number) => {
        newStep = Math.max(0, Math.min(steps, newStep));
        if (onChange) onChange(min + newStep / steps * (max - min));
        else setStep(newStep);
    };

    const stepsRef = useRef<HTMLDivElement>(null);
    const scrubbing = useRef(false);

    // Dragging across the notes sets the step under the pointer; left of the first note is 0
    const scrubTo = (event: PointerEvent) => {
        const rect = stepsRef.current?.getBoundingClientRect();
        if (!rect) return;
        const newStep = Math.ceil((event.clientX - rect.left) / rect.width * steps);
        if (Math.max(0, Math.min(steps, newStep)) !== step) changeStep(newStep);
    };
    const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0) return;
        scrubbing.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        scrubTo(event);
    };
    const onPointerMove = (event: PointerEvent) => {
        if (scrubbing.current) scrubTo(event);
    };
    const stopScrub = () => {
        scrubbing.current = false;
    };

    const onSprite = type && rangeSheet.sprites[`${type}On`] ? `${type}On` : 'on';
    const offSprite = type && rangeSheet.sprites[`${type}Off`] ? `${type}Off` : 'off';

    return <div className={classNames(styles.slider, className)}>
        {label && <div className={styles.label}>{label}</div>}
        <Button className={classNames(styles.button, styles.decr)} onClick={() => changeStep(step - 1)}>
            <Sprite className={styles.buttonInner} sheet={rangeSheet} name="decr" />
        </Button>
        <div
            ref={stepsRef}
            className={styles.steps}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={stopScrub}
            onPointerCancel={stopScrub}
        >
            {Array.from({ length: steps }, (v, i) => (
                <div key={i} className={classNames(styles.step, {
                    [styles.off]: step < (i + 1),
                })}>
                    <Sprite className={styles.onStep} sheet={rangeSheet} name={onSprite} />
                    <Sprite className={styles.offStep} sheet={rangeSheet} name={offSprite} />
                </div>
            ))}
        </div>
        <Button className={classNames(styles.button, styles.incr)} onClick={() => changeStep(step + 1)}>
            <Sprite className={styles.buttonInner} sheet={rangeSheet} name="incr" />
        </Button>
    </div>;
}
