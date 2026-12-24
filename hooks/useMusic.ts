import { useEffect } from 'react';
import * as Tone from 'tone';
import { getVolumeDb } from './useAudio';
import { useSettingsStore } from './useSettings';

/**
 * The song with an extra half second on each side: its own end before it, its own start after it.
 * MP3 adds a little silence at both ends of a file, so the loop stays between them.
 * The loop has to be exactly as long as the song is without the extra.
 */
const song = {
    url: '/audio/fight_music.mp3',
    loopStart: 0.5,
    loopEnd: 0.5 + 4884924 / 44100,
    /** Puts it at -17 LUFS at full volume, as loud as the biggest sound effects. */
    gain: -2.6,
};

/** Seconds a volume change takes, so it doesn't click. */
const VOLUME_RAMP = 0.05;
/** Seconds the music takes to fade away when it stops. */
const FADE_OUT = 2;
/** Seconds the highs take to go or come back. */
const SWEEP = 1;
/** Hz above which muffled music is cut. */
const MUFFLED_CUTOFF = 700;

/** muffled: the same song with its highs cut, for the pages between fights. */
export type MusicMode = 'full' | 'muffled';

let player: Tone.Player | null = null;
let filter: Tone.Filter | null = null;
let wanted: MusicMode | null = null;
/** Something open on top of the page, like the settings, muffles whatever it plays. */
let covered = false;
let stopTimer: ReturnType<typeof setTimeout> | undefined;

/** The highest frequency there is lets everything through. */
const getCutoff = () => covered || wanted === 'muffled' ? MUFFLED_CUTOFF : Tone.getContext().sampleRate / 2;
const sweep = () => filter?.frequency.exponentialRampTo(getCutoff(), SWEEP);

function update() {
    // Nobody is playing in a hidden tab, and phones would go on playing with the app closed
    const db = document.hidden ? -Infinity : getVolumeDb('music', song.gain);

    if (!player) {
        // It's a big file, so only load it once it can be heard
        if (!wanted || db === -Infinity) return;
        const { url, loopStart, loopEnd } = song;
        filter = new Tone.Filter({ type: 'lowpass', frequency: getCutoff(), rolloff: -24 }).toDestination();
        const created = new Tone.Player({
            url,
            loop: true,
            loopStart,
            loopEnd,
            volume: db,
            // Before the first click the browser holds all sound back, and this starts with it
            onload: () => { if (player === created) created.start(); },
            onerror: error => {
                console.error(error);
                if (player === created) dispose();
            },
        }).connect(filter);
        player = created;
        return;
    }
    if (wanted) player.volume.rampTo(db, VOLUME_RAMP);
}

function dispose() {
    player?.dispose();
    filter?.dispose();
    player = null;
    filter = null;
}

function start(mode: MusicMode) {
    clearTimeout(stopTimer);
    wanted = mode;
    sweep();
    update();
}

function stop() {
    wanted = null;
    if (!player) return;
    player.volume.linearRampTo(-Infinity, FADE_OUT);
    clearTimeout(stopTimer);
    stopTimer = setTimeout(dispose, FADE_OUT * 1000);
}

/**
 * Loops the song at the music volume, or fades it out when `mode` is null. Going between two pages that play it doesn't interrupt it.
 * TODO: a song for the menus, separate from the one for fights
 */
export function useMusic(mode: MusicMode | null) {
    useEffect(() => {
        if (!mode) return;
        start(mode);
        const unsubscribe = useSettingsStore.subscribe(update);
        document.addEventListener('visibilitychange', update);
        return () => {
            unsubscribe();
            document.removeEventListener('visibilitychange', update);
            stop();
        };
    }, [mode]);
}

/** Cuts the highs of the page's music while `open`. Pages without music stay silent. */
export function useMuffledMusic(open: boolean) {
    useEffect(() => {
        if (!open) return;
        covered = true;
        sweep();
        return () => {
            covered = false;
            // On the way out of a page the next one sets it, and the music may be fading away
            if (wanted) sweep();
        };
    }, [open]);
}
