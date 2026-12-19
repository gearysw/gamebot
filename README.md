# Gamebot

A Discord bot for game rosters and reservations.

## Setup

Node.js 22.5.0 or newer is required because the bot stores its data with the built-in `node:sqlite` module. Node.js prints a warning that SQLite is experimental.

1. Run `npm install`.
2. Copy `config.json.example` to `config.json` and set the bot token, application ID (`CLIENT_ID`), and server ID (`GUILD_ID`).
3. Enable the Message Content intent in the Discord developer portal for the prefix-command deprecation notice.
4. Run `node deploy.js` to register `/game` for the configured server, then `node bot.js` to start the bot.

Command registration replaces the application's guild command list for that server. The bot stores games, rosters, and reservations in `gamebot.db` and creates it on startup if it is missing. If `gamebot.db` is new and the old JSON files (`games.json`, `games/`) exist, their data is imported once. Back up `gamebot.db` before deploying or rolling back.

Run the offline tests with `npm test`. A live Discord smoke test requires a configured bot and test server.
