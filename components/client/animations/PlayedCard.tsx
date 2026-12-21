import { usePresence, useAnimate, AnimationPlaybackControls } from 'motion/react';
import { useClientProp } from '@/hooks/useClientStore';
import { ReactNode, useEffect, useRef } from 'react';
import { positions } from '@/lib/engine/utils';
import { FieldPos } from '@/lib/engine/Card';
import { ATTACK_IMPACT, ATTACK_LEAN_EM, eventSeconds, rowIndex } from './timing';

const getParents = (el: HTMLElement, selector?: string) => {
    const parents: HTMLElement[] = [];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        if (!selector || parent.matches(selector)) parents.push(parent);
    }
    return parents;
};

export interface PlayedCardProps {
    opposing?: boolean
    children?: ReactNode
    lane: number
}
export function PlayedCard({ children, opposing, lane }: PlayedCardProps) {
    const [animation] = useClientProp('animating');
    const [isPresent, safeToRemove] = usePresence();
    const [scope, animate] = useAnimate<HTMLDivElement>();
    const lastAnimationRef = useRef<typeof animation>(undefined);

    useEffect(() => {
        if (!isPresent && !animation) return safeToRemove?.();
        if (!animation) return void (lastAnimationRef.current = null);

        const el = scope.current;

        const { event } = animation;
        const pos: FieldPos = [opposing ? 'opposing' : 'player', lane];
        const is = (cmpPos: FieldPos) => positions.isSameField(cmpPos, pos);
        const rowOf = (pos: FieldPos) => rowIndex(pos[0]);
        const zEls = [el, ...getParents(el, '[data-z-plane]')];

        const controls: AnimationPlaybackControls[] = [];
        // Cards that arrive by moving stay hidden until the moving copy lands.
        let hidden = false;

        // Exit animations
        if (!isPresent) {
            if (event.type === 'move') {
                // Move away
                const dx = (event.to[1] - event.from[1]) * 100;
                const dy = (rowOf(event.to) - rowOf(event.from)) * 100;
                controls.push(animate(el, { x: `${dx}%`, y: `${dy}%` }, { duration: eventSeconds('move') }));
            } else if (event.type === 'perish' && is(event.pos)) {
                // Die
                controls.push(animate(el, { opacity: 0 }, { duration: eventSeconds('perish') }));
            } else if (event.type === 'push') { // NOTE: The moving cards should be the only exiting element in the push event
                // Move away
                const dx = event.dx * 100;
                controls.push(animate(el, { x: `${dx}%` }, { duration: eventSeconds('push') }));
            } else if (event.type === 'transform' && is(event.pos)) {
                controls.push(animate(el, { opacity: [1, 0] }, { duration: eventSeconds('transform') }));
            }
        }

        // Enter animations
        if (isPresent) {
            if (event.type === 'play' && is(event.pos)) {
                // Fade in
                controls.push(animate(el, { opacity: [0, 1] }, { duration: eventSeconds('play') }));
            } else if (event.type === 'move' && is(event.to) && !event.failed) {
                // Pop in
                hidden = true;
            } else if (event.type === 'move' && is(event.from) && event.failed) {
                // Shake
                controls.push(animate(el, {
                    x: ['0%', '10%', '-10%', '0%'],
                }, { duration: eventSeconds('move'), ease: 'easeInOut' }));
            } else if (event.type === 'attack' && is(event.from)) {
                // Attack
                const dx = (event.to[1] - event.from[1]) * ATTACK_LEAN_EM;
                const dy = (rowOf(event.to) - rowOf(event.from)) * 100;
                controls.push(animate(el, {
                    x: ['0', '0', '0', `${dx}em`, '0'],
                    y: ['0%', `${-dy/8}%`, `${-dy/8}%`, `${dy/4}%`, `${dy/4}%`, '0%'],
                }, { duration: eventSeconds('attack'), ease: 'easeOut' }));
                zEls.forEach(zEl => zEl.style.zIndex = '1');
            } else if (event.type === 'attack' && is(event.to) && !event.direct) {
                // Hit
                const dy = (rowOf(event.to) - rowOf(event.from)) * 1;
                const duration = eventSeconds('attack');
                controls.push(animate(el, {
                    x: ['0%', '10%', '-10%', '0%'],
                    y: ['0%', `${dy}%`, '0%'],
                }, { duration: duration * (1 - ATTACK_IMPACT), delay: duration * ATTACK_IMPACT, ease: 'easeOut' }));
            } else if (event.type === 'push' && is([event.from[0], event.from[1] + event.dx]) && !event.failed) {
                // Pop in
                hidden = true;
            } else if (event.type === 'push' && is(event.from) && event.failed) {
                // Shake
                controls.push(animate(el, {
                    x: ['0%', '10%', '-10%', '0%'],
                }, { duration: eventSeconds('push'), ease: 'easeInOut' }));
            } else if (event.type === 'transform' && is(event.pos)) {
                controls.push(animate(el, { opacity: [0, 1] }, { duration: eventSeconds('transform') }));
            }
        }

        if (hidden) el.style.visibility = 'hidden';

        return () => {
            // Jump to the end rather than freeze mid-way, so no card is left offset or faded.
            controls.forEach(c => c.complete());
            if (hidden) el.style.visibility = '';
            zEls.forEach(zEl => zEl.style.zIndex = '');
            if (lastAnimationRef.current !== animation) safeToRemove?.();
            lastAnimationRef.current = animation;
        };
    }, [isPresent, animation, safeToRemove, animate, scope, lane, opposing]);

    return <div ref={scope}>{children}</div>;
}
