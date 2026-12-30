[Next.JS]: https://github.com/vercel/next.js
[tRPC]: https://github.com/trpc/trpc
[Zustand]: https://github.com/pmndrs/zustand
[Prisma]: https://github.com/prisma/prisma
[Motion]: https://motion.dev/
[Tone.js]: https://github.com/Tonejs/Tone.js

[Vercel]: https://vercel.com/
[Upstash]: https://upstash.com/
[Neon]: https://neon.tech/
[Pusher]: https://pusher.com/
[Axiom]: https://axiom.co/

[transient updates]: https://github.com/pmndrs/zustand#transient-updates-for-often-occurring-state-changes

# Contributing

If you're looking to contribute, first: thank you very much ^^! Read below to get a feel of the codebase, and look at some [issues](https://github.com/Vap0r1ze/inscrybe-with-friends/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc) for examples of things to help with.

## Getting Started
  1. Clone the repo and switch to the `dev` branch (`git switch dev`)
  2. Install dependencies with `pnpm i`
  3. Copy `.env.example` to `.env.local` and set `AUTH_SECRET` (the other values are only needed for hosted mode)
  4. Run the local dev server with `pnpm dev:local` (SQLite and in-memory services, no accounts needed)
  5. Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Sending Changes
Base your work on the `dev` branch, and open your pull request against `dev`, not `main`.

Before sending changes, run `pnpm lint`, `pnpm typecheck` and `pnpm test`.

If you changed cards, sigils or how bots think, also run `pnpm bots:train` and commit the new `lib/bot/card-ratings.json` and `lib/bot/fuel-ratings.json`. Bots use those ratings to draft their decks, and a test fails if a card is missing one. It plays thousands of games, so it takes several minutes per ruleset. It does every ruleset unless you name one, like `pnpm bots:train vanilla`. If only a card or two changed, name them to rate just those in a minute or so, like `pnpm bots:train blackGoat`.

## Technologies Used
  - **[Next.JS]** `both` &ndash; Backend framework built for react
  - **[tRPC]** `both` &ndash; Really nice way to make APIs with type-safety and Next.js SSR support
  - **[Zustand]** `frontend` &ndash; Really nice state management library for react (see: [transient updates])
  - **[Motion]** `frontend` &ndash; Used for animating elements
  - **[Tone.js]** `frontend` &ndash; Audio library, eventually will be used for music
  - **[Prisma]** `backend` &ndash; ORM for the postgres database

## Services Used
I use the free-tier of everthing listed here
  - **[Vercel]** &ndash; Pretty good serverless hosting with great Next.JS support
  - **[Upstash]** &ndash; Redis cache with a sufficient free-tier and low latency with Vercel
  - **[Neon]** &ndash; Really cool postgres host with an interesting git-like branch system for schemas
  - **[Pusher]** &ndash; Lets you push events to your clients fast without hosting your own WebSocket server, has a builtin authentication system
  - **[Axiom]** &ndash; Stores the server logs

## Codebase Structure
```
.
├─ app/api/ - API routes for sign-in, link preview images, and local mode
├─ components/
│  ├─ client/ - All the gameplay UI
│  │  └─ animations/ - All the animation code
│  ├─ inputs/ - Buttons, selects, etc
│  ├─ nav/ - The navbar and its menus
│  ├─ play/ - Deck picker, deck codes, and game lists
│  ├─ replay/ - Replay timeline
│  ├─ sandbox/ - Example fights for the animation sandbox page
│  ├─ sprites/ - Cards, costs, and anything else drawn from a spritesheet
│  └─ ui/ - Shared pieces like boxes, modals, text, and tooltips
├─ hooks/ - Mostly stores, but also utility hooks
│  ├─ useClientStore.ts - Where client data is stored
│  └─ useGameStore.ts - *Where game host data is stored and saved locally
├─ lib/ - Code for both frontend and backend
│  ├─ bot/ - How bots pick moves and draft decks
│  ├─ defs/ - Where the actual card/sigil data exists
│  ├─ engine/ - All the core game logic
│  ├─ online/ - Zod schemas for engine types
│  └─ spritesheets/ - Defines the locations of things in each spritesheet
├─ pages/ - Root components for each page
│  ├─ api/ - The tRPC endpoint, avatars, and the daily cron job
│  ├─ _app.tsx - Global wrapper component for all pages
│  ├─ _document.tsx - html <head> stuff
│  └─ 404.tsx - 404 page
├─ prisma/ - Database schema
├─ public/ - Assets
├─ scripts/ - The local dev server, screenshots, and bot tools
├─ server/ - Serverside code
│  ├─ auth/ - Sign-in with Discord and Google
│  ├─ redis/ - Redis scripts to do some operations in one request
│  ├─ trpc/ - API endpoints
│  ├─ bots.ts - Plays the bots' turns in online games
│  ├─ games.ts - Creates online games, runs their moves, and ends them
│  └─ kv.ts - Some reuseable cache methods
├─ styles/ - Global styles and cursors
└─ tests/ - Tests for the engine, sigils, bots, and more

* Client-side game hosting currently only exists in the playtest page
```

## Bot Commands
  - `pnpm bots <a> <b> [games] [seed]` &ndash; Plays two bot levels against each other and prints how often each one wins (`random`, `easy`, `normal`, `hard` or `master`)
  - `pnpm bots:train [ruleset] [cards]` &ndash; Rates every card for drafting bot decks, or only the ones you name, for all rulesets unless you name one
  - `pnpm bots:decks` &ndash; Checks how often drafted decks beat random ones
  - `pnpm bots:mixes [ruleset] [games]` &ndash; Ranks every mix of deck types at every bot level, for all rulesets unless you name one, and prints a code of the best 4 to paste into the bots page
  - `pnpm bots:add [name] [level]` &ndash; Adds a bot to the database in `DATABASE_URL`, or resets it if it's already there

## Codebase Terms

To make things *hopefully* easier for you, here's a breakdown of terms I use around the codebase.

- `Fight` - A battle, keeps track of basic rules (hammer limits, lives, etc), which cards are on field/in hand, player score, who's turn it is, etc.
- `Side` - At the moment, either `player` or `opposing`[^1]
- `Turn` / `Phase` - At any given moment of a `Fight` it is one of the `Side`'s turn
- `Event` - Represents any action that mutates a `Fight`
- `Effect` - Something that reacts to an `Event`, either by mutating/canceling it or creating new events
- **"settling" an event** - Calling all the effects of an event, and then taking the finalized event and applying it's mutations to a `Fight`
- `Action` - Any type of routine user-input from the `Side` of the current turn.
- `Request` + `Response` - An event may call for immediate user input of either `Side`, for example: the Sniper sigil asks its owner which space to strike, in which case all game logic is halted until it receives a `Response`.
- `FightPacket` - Represents a summary of fight progress resulting from an `Action` or `Response`. Eg: every `Event` after your `bellRing` action: starting with the `phase: [player, pre-attack]` event, and ending with `phase: [opponent, draw]` Event.

- `Host` - The `Host` is where the Fight logic is ran, usually server-side unless its a local game.
- `Client` - The client keeps track of it's own `Fight` instance, and updates it every `FightPacket`
- `Adapter` - In charge of retrieving anything that may be externally stored: the player's decks, their shuffle order, etc.
- `Tick` - A short-lived wrapper around a `Fight`, keeps track of which `Event`s are **settled** and which still need to be **settled**. When a `Request` is raised, this will also store a `backlog` of `Event`s that still need to be **settled** *after* the respective `Response` is received

[^1]: yes, server-side, one of the players is the canonically the antagonist
