import { Event, translateEvent } from '@/lib/engine/Events';
import { Fight, translateFight } from '@/lib/engine/Fight';
import { clone } from '@/lib/utils';
import { scenario, Scenario, ScenarioOpts } from '@/tests/harness';

/** A board and the events that play out on it, as the player's client receives them. */
export interface Reel {
    id: string;
    name: string;
    /** Where it came from, shown under the event list. */
    source: string;
    start: Fight<'player'>;
    events: Event[];
}

/** A hand-written board plus the moves to make on it. The engine works out the events. */
export interface ScenarioDef {
    id: string;
    name: string;
    board: ScenarioOpts;
    /** What to do once the board is set up, described for the event list. */
    action: string;
    run: (s: Scenario) => Promise<unknown>;
}

export async function reelFromScenario(def: ScenarioDef): Promise<Reel> {
    const s = scenario(def.board);
    // Cards get their uids on the first settle, like a real game's opening.
    await s.run();
    const start = clone(translateFight(clone(s.fight), 'player'));
    s.events = [];
    await def.run(s);
    const events = s.events.map(event => translateEvent(event, 'player')).filter(event => event != null);
    return { id: def.id, name: def.name, source: def.action, start, events };
}
