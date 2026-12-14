# Gamebot

A Discord bot for game rosters and reservations.

## Setup

Node.js 18.17.0 or newer is required by the installed dependency tree. Use a supported LTS release, such as Node.js 26.

1. Run `npm install`.
2. Copy `config.json.example` to `config.json` and set the bot token, application ID (`CLIENT_ID`), and server ID (`GUILD_ID`).
3. Enable the Message Content intent in the Discord developer portal for the prefix-command deprecation notice.
4. Run `node deploy.js` to register `/game` for the configured server, then `node bot.js` to start the bot.

Command registration replaces the application's guild command list for that server. The bot creates missing game data files on startup; existing files are preserved. Back up `games.json` and the `games/` directory before deploying or rolling back.

Run the offline tests with `npm test`. A live Discord smoke test requires a configured bot and test server.
