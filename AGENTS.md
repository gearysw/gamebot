# AGENTS.md

## Project summary

Gamebot is a Discord bot for game rosters and reservations. It is a small Node.js CommonJS project that uses `discord.js` v14 and stores its data in a local SQLite database (`gamebot.db`) with the built-in `node:sqlite` module. There is no build step.

## How to run

- `npm install` installs dependencies.
- Copy `config.json.example` to `config.json` and fill in `token`, `CLIENT_ID`, `GUILD_ID`, and other values.
- `node deploy.js` registers the `/game` command for the configured guild.
- `node bot.js` starts the bot.
- `npm test` runs the offline tests with `node --test`.
- `ecosystem.config.js` is a PM2 config that runs `./bot.js` and watches `./bot.js` and `./cmds`.

Node.js >= 22.5.0 is required because of `node:sqlite`. Node prints an ExperimentalWarning for SQLite.

## Entry points

- `bot.js`: creates the Discord client with the guild, message, reaction, and message-content intents. It calls `initializeStorage()`, loads commands, logs in, and sets up handlers:
  - `InteractionCreate`: runs slash commands from `bot.commands`, and calls `autocomplete` for autocomplete interactions. Errors are logged; the user gets an ephemeral "Error executing command" reply.
  - `MessageCreate`: if a non-bot message starts with `prefix` and matches a loaded command, it sends a deprecation notice telling users to use slash commands. Prefix commands are not executed.
  - `ClientReady`: starts a 60-second interval that calls `expireGames(bot, expiration)`.
- `deploy.js`: calls `initializeStorage()`, loads command modules, and PUTs their `data.toJSON()` to `Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)`. This replaces the guild command list.
- `maintenance.js`: `expireGames(bot, expiration)` deletes expired roster rows and turns due reservations into check-ins, then posts a message in the original channel. It uses `getDb()` from `storage.js`.

## Active vs legacy commands

Both `bot.js` and `deploy.js` hard-code the loaded command list: `const commandFiles = ['game.js']`. The directory scan is commented out. Only `cmds/game.js` is active.

Files in `cmds/`:

- `game.js`: the active slash command. Subcommands:
  - `roster` with `command` (`show`, `in`, `out`, `reserve`), `game` (autocomplete), and optional `minutes`. Default is 75 minutes for check in, 30 minutes for reserve (handled in `gameReserve`).
  - `list` with `command` (`add`, `remove`, `show`) and optional `game`.
  - Exports `execute`, `autocomplete`, and `reservationHandler` (used by `maintenance.js`). Uses `getDb()` from `storage.js`; game names are SQL values, not file paths.
- `help.js`, `roll.js`, `steamid.js`: legacy modules that use old `MessageEmbed`/prefix-command style APIs. Not loaded by `bot.js` or `deploy.js`. `steamid.js` also expects `./games/steamid.json`.
- `scrim.js`: disabled. It imports `../games/maps.json`, which may not exist. Not loaded.
- `instants.js`: entirely commented out.
- `game.js.old`: old version, not loaded.
- `commands.json`: a static snapshot of older registered commands (game, help, roll). Not read by code.

## Data files

All data is stored in `gamebot.db` in the current working directory, so run the bot from the project root. `gamebot.db` is in `.gitignore`.

- `storage.js`: owns the database connection via `node:sqlite` (`DatabaseSync`). Exports `initializeStorage()`, `getDb()`, and `closeDatabase()`. `getDb()` opens the database lazily if needed. `initializeStorage()` opens `./gamebot.db`, creates the schema, and imports the old JSON files (`games.json`, `games/<name>.json`, `games/reserves.json`) once if the `games` table is empty. Import errors are logged as a warning and do not stop startup.
- `games` table: `name TEXT PRIMARY KEY`. The list of known games.
- `roster` table: `game`, `player_id`, `name`, `expire` (epoch milliseconds), primary key `(game, player_id)`, index on `expire`.
- `reserves` table: `id` (uuid, primary key), `player_id`, `name`, `channel`, `game`, `time` (epoch milliseconds), indexes on `time` and `player_id`.
- `config.json`: not committed (in `.gitignore`). Contains `prefix`, `token`, `CLIENT_ID`, `GUILD_ID`, `CSGO_PATH`, `connect`, `expiration` (milliseconds). Tests do not read the real config.

The old JSON files are no longer written. Back up `gamebot.db` before deploying or rolling back.

## Reservations and expiration

- A check-in (`roster in`) removes any existing reservation for that player, then adds or refreshes the player in the game roster with `expire = Date.now() + minutes * 60000` (or the `expiration` config default if no minutes). Default minutes in the command is 75, so the `expiration` fallback is rarely used in practice.
- `roster out` deletes the player from the game roster.
- `roster reserve` stores a reservation for `minutes * 60000` (default 30 minutes) with the channel id. The reservation logic reuses the player's existing key if present, otherwise creates a uuid.
- Every 60 seconds, `expireGames`:
  1. Deletes roster rows whose `expire < Date.now()`.
  2. For each reservation whose `time < Date.now()`, fetches the channel, calls `game.reservationHandler(game, name, id, expiration)` (which checks the player in), deletes the reservation, and sends the message to the channel.

## Roster display

`showCurrentRoster(game)` builds an `EmbedBuilder` titled `<game> roster - <count>`, color `0xFF5555`, with the roster names and minutes left, plus a `reserves` field with names and minutes left. It creates the game roster file if missing. `show`, `in`, and `out` return this embed.

## Input handling notes

- Game names are stored as SQL values, so path characters no longer cause file-path issues.
- `gameIn` runs inside a transaction: it removes the player's reservations, then inserts or updates the roster row.
- `list remove` deletes the game from `games` but leaves any roster and reserve rows for that game in the database.
- Tests create a temporary working directory, copy `cmds/game.js` and `storage.js` there, and use a temporary `gamebot.db`.

## Tests

- `test/game.test.js`: tests storage init preservation, the `/game` command data shape, autocomplete, missing game, check in/out, list add/remove, reserve, `expireGames` handling of expired roster entries and reservations, and the one-time import of legacy JSON data. It runs in temp directories under `node_modules/` to resolve `discord.js` without touching real data.
- `test/entrypoints.test.js`: evaluates `deploy.js` and `bot.js` in `vm` contexts with mocked `discord.js`, config, and storage. Checks that deploy initializes storage before loading commands and registers the guild command, and that a failing command replies ephemerally.
- Tests are run with `npm test` (`node --test`).

## Conventions and gotchas

- CommonJS (`require`/`module.exports`), 4-space indentation, single quotes mostly, CRLF line endings in most files.
- Command modules export `{ data, execute }`; `game.js` also exports `autocomplete` and `reservationHandler`. Together with `deploy.js`/`bot.js` hard-coded command lists, adding a new command requires editing both entry points.
- There is no error recovery for malformed JSON data files or missing channels during expiration.
- LICENSE is MIT.
