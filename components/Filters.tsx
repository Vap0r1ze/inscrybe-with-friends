import { useEffect, useRef } from 'react';
import { useFrameCallback } from '@/hooks/useFrames';
import { useReducedMotion, useScreenEffects } from '@/hooks/useSettings';

export default function Filters() {
    const wobbleRef = useRef<SVGFETurbulenceElement>(null);
    const grainRef = useRef<SVGFETurbulenceElement>(null);
    const reducedMotion = useReducedMotion();
    // New noise seeds 10 times a second, set on the elements directly so the svg never re-renders
    useFrameCallback(10, frame => {
        if (reducedMotion) return;
        wobbleRef.current?.setAttribute('seed', String(Math.floor(frame / 2) * 10));
        grainRef.current?.setAttribute('seed', String(frame * 10));
    });
    const screenEffects = useScreenEffects();

    // app.module.css and Client.module.css pick the screen filters from this attribute
    useEffect(() => {
        document.documentElement.dataset.screenEffects = screenEffects;
    }, [screenEffects]);

    // globals.css turns off CSS transitions from this attribute
    useEffect(() => {
        document.documentElement.toggleAttribute('data-reduced-motion', reducedMotion);
    }, [reducedMotion]);

    // The svg must stay rendered (not display: none) or Firefox drops the filters,
    // and every filter pins sRGB because Chrome falls back to it for display: none svgs.
    return <>
        <svg aria-hidden style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }}>
            <filter colorInterpolationFilters="sRGB" id="abberation">
                <feOffset
                    dx={-1}
                    dy={-1}
                    in="SourceGraphic"
                    result="cyan" />
                <feOffset
                    dx={0}
                    dy={0}
                    in="SourceGraphic"
                    result="magenta" />
                <feOffset
                    dx={2}
                    dy={2}
                    in="SourceGraphic"
                    result="yellow" />
                <feColorMatrix
                    in="cyan"
                    values="1 0 0 0 0
                            0 0 0 0 1
                            0 0 0 0 1
                            0 0 0 1 0"
                    result="cyan" />
                <feColorMatrix
                    in="magenta"
                    values="0 0 0 0 1
                            0 1 0 0 0
                            0 0 0 0 1
                            0 0 0 1 0"
                    result="magenta" />
                <feColorMatrix
                    in="yellow"
                    values="0 0 0 0 1
                            0 0 0 0 1
                            0 0 1 0 0
                            0 0 0 1 0"
                    result="yellow" />
                <feBlend
                    mode="multiply"
                    in="cyan"
                    in2="magenta"
                    result="preYellow" />
                <feBlend
                    mode="multiply"
                    in="yellow"
                    in2="preYellow"
                    result="final" />
                <feColorMatrix
                    in="final"
                    values="1 0 0 0 0
                            0 1 0 0 0
                            0 0 1 0 0
                            0 0 0 0.1 0"
                    result="final"
                />
                <feBlend
                    mode="color-dodge"
                    in="SourceGraphic"
                    in2="final" />
            </filter>

            {/* Light screen effects: a colour grade fitted to the abberation filter's average tint, at a fraction of its cost */}
            <filter colorInterpolationFilters="sRGB" id="grade">
                <feColorMatrix
                    values="1.022 -0.062 0.061 0 0.012
                            -0.029 1.132 -0.136 0 0.012
                            -0.078 0.106 0.984 0 0.012
                            0 0 0 1 0" />
            </filter>
            <filter colorInterpolationFilters="sRGB" id="bloom">
                <feGaussianBlur in="SourceGraphic" stdDeviation="40" />
                <feColorMatrix type="saturate" values="3"/>
                <feColorMatrix
                    values="1 0 0 0 0
                            0 1 0 0 0
                            0 0 1 0 0
                            0 0 0 0.4 0"
                />
                <feBlend mode="screen" in2="SourceGraphic" />
            </filter>
            <filter colorInterpolationFilters="sRGB" id="shadow">
                <feGaussianBlur in="SourceGraphic" stdDeviation="3" />
                <feColorMatrix
                    values="1 0 0 0 0
                            0 1 0 0 0
                            0 0 1 0 0
                            0 0 0 0.4 0"
                />
                <feBlend mode="multiply" in2="SourceGraphic" />
            </filter>

            <filter colorInterpolationFilters="sRGB" id="wobble">
                <feTurbulence
                    ref={wobbleRef}
                    type="fractalNoise"
                    baseFrequency={0.1}
                    numOctaves={1}
                    seed={0}
                    stitchTiles="stitch"
                    result="noise"
                />
                <feDisplacementMap
                    in2="noise"
                    in="SourceGraphic"
                    scale="3"
                    xChannelSelector="R"
                    yChannelSelector="G" />
                <feBlend mode="normal" in2="SourceGraphic" />
            </filter>
            <filter colorInterpolationFilters="sRGB" id="grain">
                <feTurbulence
                    ref={grainRef}
                    type="fractalNoise"
                    baseFrequency={0.4}
                    numOctaves={4}
                    seed={0}
                    stitchTiles="stitch"
                />
                <feColorMatrix
                    values="1 0 0 0 0
                            0 1 0 0 0
                            0 0 1 0 0
                            0 0 0 0.1 0"
                />
                <feBlend mode="overlay" in2="SourceGraphic" />
            </filter>
            <filter colorInterpolationFilters="sRGB" id="dynamicValue">
                <feColorMatrix
                    values="0 0 0 0.247 0
                            0 0 0 0.636 0
                            0 0 0 0.451 0
                            0 0 0 1 0"
                    in="SourceGraphic"
                />
            </filter>
            <filter colorInterpolationFilters="sRGB" id="haunted">
                <feColorMatrix
                    values="0 0 0 0 0.455
                            0 0 0 0 1
                            0 0 0 0 0.863
                            -0.2126 -0.7152 -0.0722 1 0"
                />
            </filter>
            {/* Sigils a card gained during the game: the ink turns mint and every other colour stays */}
            <filter colorInterpolationFilters="sRGB" id="addedSigil">
                <feColorMatrix
                    values="0 0 0 0 0
                            0 0 0 0 0
                            0 0 0 0 0
                            -3 -3 -3 1 0"
                    in="SourceGraphic"
                    result="ink"
                />
                <feComponentTransfer in="ink" result="ink">
                    <feFuncA type="discrete" tableValues="0 1" />
                </feComponentTransfer>
                <feFlood floodColor="#74ffdc" result="mint" />
                <feComposite in="mint" in2="ink" operator="in" result="mintInk" />
                <feMerge>
                    <feMergeNode in="SourceGraphic" />
                    <feMergeNode in="mintInk" />
                </feMerge>
            </filter>
            <filter colorInterpolationFilters="sRGB" id="warningValue">
                <feColorMatrix
                    values="0 0 0 0.68 0
                            0 0 0 0.24 0
                            0 0 0 0.18 0
                            0 0 0 0.9 0"
                    in="SourceGraphic"
                />
            </filter>
        </svg>
        <div style={{
            pointerEvents: 'none',
            position: 'absolute',
            inset: 0,
            backgroundImage: 'linear-gradient(to bottom, rgba(0, 0, 0, .1) 50%, transparent 50%)',
            backgroundSize: '100% 2em',
            zIndex: 100,
        }}/>
    </>;
}
