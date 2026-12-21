import { Action, ActionRes } from '@/lib/engine/Actions';
import { Card, getCardPower, initCardFromPrint } from '@/lib/engine/Card';
import { DeckCards } from '@/lib/engine/Deck';
import { Event } from '@/lib/engine/Events';
import { FIGHT_SIDES, Fight, FightFeatures, FightSide, Phase, createFight } from '@/lib/engine/Fight';
import { FightHost, createFightHost, createTick } from '@/lib/engine/Host';
import { FightTick, handleAction, handleEvents, handleResponse } from '@/lib/engine/Tick';
import { defaultFightOptions } from '@/lib/online/z';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { Sigil } from '@/lib/defs/sigils';
import { clone } from '@/lib/utils';

type Lanes = (string | null)[];

export interface ScenarioOpts {
    ruleset?: RulesetId;
    lanes?: number;
    /** Print ids per lane; `null` for an empty lane. */
    field?: Partial<Record<FightSide, Lanes>>;
    /** Print ids in each side's hand. */
    hands?: Partial<Record<FightSide, string[]>>;
    /** Deck contents. Cards are drawn from the end of each list. */
    decks?: Partial<Record<FightSide, Partial<DeckCards>>>;
    turn?: FightSide;
    phase?: Phase;
    bones?: Partial<Record<FightSide, number>>;
    energy?: Partial<Record<FightSide, number>>;
    /** Off by default, since scenario decks start empty and would hand out Starvation every turn. */
    features?: FightFeatures[];
}

/**
 * A fight set up directly in the middle of a turn, skipping the opening draw.
 * Every settled event is collected in `events` so tests can assert on what happened.
 */
export class Scenario {
    host: FightHost;
    tick: FightTick;
    events: Event[] = [];

    constructor(opts: ScenarioOpts = {}) {
        const fightOpts = { ...defaultFightOptions(opts.ruleset), lanes: opts.lanes ?? 4, features: opts.features ?? [] };
        const decks = Object.fromEntries(FIGHT_SIDES.map(side => [side, {
            main: opts.decks?.[side]?.main ?? [],
            side: opts.decks?.[side]?.side ?? [],
        }])) as Record<FightSide, DeckCards>;
        const fight = createFight(fightOpts, FIGHT_SIDES, decks);
        fight.turn = { side: opts.turn ?? 'player', phase: opts.phase ?? 'play' };

        for (const side of FIGHT_SIDES) {
            const lanes = opts.field?.[side] ?? [];
            for (let lane = 0; lane < fightOpts.lanes; lane++) {
                const printId = lanes[lane];
                fight.field[side][lane] = printId ? this.card(printId, fightOpts.ruleset) : null;
            }
            fight.hands[side] = (opts.hands?.[side] ?? []).map(id => this.card(id, fightOpts.ruleset));
            const player = fight.players[side];
            player.handSize = fight.hands[side].length;
            player.bones = opts.bones?.[side] ?? 0;
            const energy = opts.energy?.[side] ?? 0;
            player.energy = [energy, energy];
            player.deckSizes = { main: decks[side].main.length, side: decks[side].side.length };
        }

        this.host = createFightHost(fight);
        for (const side of FIGHT_SIDES) {
            this.host.decks[side] = {
                main: decks[side].main.map((_, i) => i),
                side: decks[side].side.map((_, i) => i),
            };
        }
        this.tick = createTick(this.host, {
            adapter: {
                async initDeck(side, deckType) {
                    return this.fight.decks[side][deckType].map((_, i) => i);
                },
            },
        });
    }

    private card(printId: string, ruleset: RulesetId): Card {
        const { prints } = rulesets[ruleset];
        if (!prints[printId]) throw new Error(`Unknown print ${printId}`);
        return initCardFromPrint(prints, printId);
    }

    get fight(): Fight<FightSide> {
        return this.tick.fight;
    }

    at(side: FightSide, lane: number) {
        return this.fight.field[side][lane];
    }

    printAt(side: FightSide, lane: number) {
        return this.at(side, lane)?.print ?? null;
    }

    powerAt(side: FightSide, lane: number) {
        return getCardPower(rulesets[this.fight.opts.ruleset].prints, this.fight, [side, lane]);
    }

    /** Adds extra sigils to a card already on the field, for sigils no card print has. */
    addSigils(side: FightSide, lane: number, ...sigils: Sigil[]) {
        this.at(side, lane)!.state.sigils.push(...sigils);
    }

    hand(side: FightSide) {
        return this.fight.hands[side].map(card => card.print);
    }

    /** Settled events since the last call to `act`, `respond` or `run`. */
    private record(settled: Event[]) {
        const copy = clone(settled);
        this.events.push(...copy);
        return copy;
    }

    async act(side: FightSide, action: Action) {
        return this.record((await handleAction(this.tick, side, action)).settled);
    }

    async respond(side: FightSide, res: ActionRes) {
        return this.record((await handleResponse(this.tick, side, res)).settled);
    }

    async run(...events: Event[]) {
        return this.record((await handleEvents(this.tick, events)).settled);
    }

    eventsOfType<T extends Event['type']>(type: T) {
        return this.events.filter((e): e is Event<T> => e.type === type);
    }
}

export function scenario(opts?: ScenarioOpts) {
    return new Scenario(opts);
}
