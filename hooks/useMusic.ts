import { useEffect } from 'react';
import * as Tone from 'tone';
import { getVolumeDb } from './useAudio';
import { HiddenMusic, useSettingsStore } from './useSettings';

/**
 * Each song has an extra half second on each side: its own end before it, its own start after it.
 * MP3 adds a little silence at both ends of a file, so the loop stays between them.
 * The loop has to be exactly as long as the song is without the extra.
 */
const LOOP_START = 0.5;
const songs = {
    lobby: {
        url: '/audio/lobby_music.mp3',
        length: 4884924 / 44100,
        /** Puts it at -17 LUFS at full volume, as loud as the biggest sound effects. */
        gain: -2.6,
    },
    battle: {
        url: '/audio/battle_music.mp3',
        length: 4101300 / 44100,
        gain: -5.1,
    },
};
export type Song = keyof typeof songs;

/** Seconds a volume change takes, so it doesn't click. */
const VOLUME_RAMP = 0.05;
/** Seconds the music takes to fade away when it stops. */
const FADE_OUT = 2;
const CROSSFADE = 0.5;
/** Seconds the highs take to go or come back. */
const SWEEP = 1;
/** Hz above which muffled music is cut. */
const MUFFLED_CUTOFF = 700;

interface Track {
    song: Song;
    player: Tone.Player;
    filter: Tone.Filter;
    fader: Tone.Gain;
}

let current: Track | null = null;
let loading: Track | null = null;
let wanted: Song | null = null;
let muffled = false;
/** Something open on top of the page, like the settings, muffles whatever it plays. */
let covered = false;
let stopTimer: ReturnType<typeof setTimeout> | undefined;

const isHidden = (setting: HiddenMusic) => document.hidden && useSettingsStore.getState().hiddenMusic === setting;

/** The highest frequency there is lets everything through. */
const getCutoff = () => covered || muffled || isHidden('quiet') ? MUFFLED_CUTOFF : Tone.getContext().sampleRate / 2;
const sweep = () => current?.filter.frequency.exponentialRampTo(getCutoff(), SWEEP);

const getDb = (song: Song) => isHidden('off') ? -Infinity : getVolumeDb('music', songs[song].gain);

function fade({ fader }: Track, to: number, seconds: number) {
    const now = Tone.now();
    const angle = Math.asin(Math.min(fader.gain.getValueAtTime(now), 1));
    const target = to * Math.PI / 2;
    const steps = Array.from({ length: 32 }, (_, i) => Math.sin(angle + (target - angle) * i / 31));
    fader.gain.cancelAndHoldAtTime(now);
    fader.gain.setValueCurveAtTime(steps, now, seconds);
}

function dispose(track: Track | null) {
    track?.player.dispose();
    track?.filter.dispose();
    track?.fader.dispose();
}

function load(song: Song): Track {
    const { url, length } = songs[song];
    const fader = new Tone.Gain(1).toDestination();
    const filter = new Tone.Filter({ type: 'lowpass', frequency: getCutoff(), rolloff: -24 }).connect(fader);
    const player = new Tone.Player({
        url,
        loop: true,
        loopStart: LOOP_START,
        loopEnd: LOOP_START + length,
        volume: getDb(song),
        // Before the first click the browser holds all sound back, and this starts with it
        onload: () => play(track),
        onerror: error => {
            console.error(error);
            if (loading !== track) return;
            loading = null;
            dispose(track);
        },
    }).connect(filter);
    const track: Track = { song, player, filter, fader };
    return track;
}

function play(track: Track) {
    if (loading !== track) return;
    loading = null;
    if (wanted !== track.song) return dispose(track);

    const previous = current;
    current = track;
    track.filter.frequency.value = getCutoff();
    if (previous) {
        track.fader.gain.value = 0;
        fade(track, 1, CROSSFADE);
        fade(previous, 0, CROSSFADE);
        setTimeout(() => dispose(previous), (CROSSFADE + 0.5) * 1000);
    }
    track.player.start();
}

function update() {
    if (!wanted) return;
    current?.player.volume.rampTo(getDb(current.song), VOLUME_RAMP);
    if (current?.song === wanted) sweep();
    if (loading?.song === wanted) {
        loading.player.volume.value = getDb(wanted);
        return;
    }
    dispose(loading);
    loading = null;
    // They're big files, so only load one once it can be heard
    if (current?.song !== wanted && getDb(wanted) !== -Infinity) loading = load(wanted);
}

function start(song: Song) {
    clearTimeout(stopTimer);
    wanted = song;
    if (current) fade(current, 1, VOLUME_RAMP);
    update();
}

function stop() {
    wanted = null;
    if (current) fade(current, 0, FADE_OUT);
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
        dispose(current);
        dispose(loading);
        current = loading = null;
    }, FADE_OUT * 1000);
}

interface MusicOptions {
    /** Cuts the highs, for the pages between battles. */
    muffled?: boolean;
    /** Stays on the song that's already playing, if there is one. */
    keep?: boolean;
}

/**
 * Loops a song at the music volume, or fades the music out when `song` is null. Going between two pages that play the same one doesn't
 * interrupt it, and a different one crossfades in once it has loaded.
 */
export function useMusic(song: Song | null, { muffled: cut = false, keep = false }: MusicOptions = {}) {
    useEffect(() => {
        const next = keep && current ? current.song : song;
        if (!next) return;
        muffled = cut;
        start(next);
        const unsubscribe = useSettingsStore.subscribe(update);
        document.addEventListener('visibilitychange', update);
        return () => {
            unsubscribe();
            document.removeEventListener('visibilitychange', update);
            stop();
        };
    }, [song, cut, keep]);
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
