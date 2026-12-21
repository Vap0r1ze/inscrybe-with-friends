import { useEffect, useRef, useState } from 'react';

/** A frame counter from 0 to fps - 1 that ticks fps times a second, on one animation-frame loop. */
export function useFrame(fps: number) {
    const [frame, setFrame] = useState(0);
    const [paused, setPaused] = useState(false);
    const frameRef = useRef(0);

    useEffect(() => {
        if (paused) return;
        let request = 0;
        const animate: FrameRequestCallback = time => {
            const newFrame = Math.floor(time / 1e3 * fps) % fps;
            if (newFrame !== frameRef.current) {
                frameRef.current = newFrame;
                setFrame(newFrame);
            }
            request = requestAnimationFrame(animate);
        };
        request = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(request);
    }, [fps, paused]);

    return [frame, setPaused] as const;
}
