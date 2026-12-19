# Inscrybe With Friends

[Discord Server](https://discord.gg/me2Me5ztMz)

[Play the Game](https://inscrybe.vap.dev/play)

How to play:
1. Create a deck!
2. Click **`Create Lobby`** and then click on your newly created lobby
3. Share the url with a friend and have them join
4. Select the players & each of your decks, PLAY!

<div style="text-align:center">
  <img
    alt="Preview of the game"
    src="https://github.com/user-attachments/assets/13be506e-c41d-4dec-a3e2-4ed8ebeb75e4"
  >
</div>

---

This is a multiplayer version of the 2nd act in the game [Inscryption](https://www.inscryption.com/). The orignal game made by [Daniel Mullins](https://twitter.com/dmullinsgames).

It's fully open-source and runs in the web browser, so you can play it with your friends without having to download anything. Currently the only way to log in is with Discord because it was easy to do without worrying about abuse, but I want to add more options in the future.

If you want to contribute to the project or are just curious what services I use, check out [CONTRIBUTING.md](./CONTRIBUTING.md).

## Local development

Run the complete local stack with:

```bash
pnpm dev:local
```

This uses SQLite, in-memory cache/session storage, and local server-sent events. It does not require Redis, Postgres, Discord credentials, or Pusher credentials. The command creates `prisma/dev.db` automatically.

Open `/auth/signin` and choose Alice, Bob, Charlie, or Dana. To test multiplayer, use separate browser profiles or private windows so each page keeps a different login cookie. You can then create a lobby in one profile, open its URL in another, and join as the second user.
