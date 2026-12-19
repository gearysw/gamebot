const fs = require('fs')
const path = require('path')
const { DatabaseSync } = require('node:sqlite')

let db = null
let dbPath = null

const SCHEMA = `
CREATE TABLE IF NOT EXISTS games (
    name TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS roster (
    game TEXT NOT NULL,
    player_id TEXT NOT NULL,
    name TEXT NOT NULL,
    expire INTEGER NOT NULL,
    PRIMARY KEY (game, player_id)
);
CREATE INDEX IF NOT EXISTS roster_expire ON roster (expire);
CREATE TABLE IF NOT EXISTS reserves (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    name TEXT NOT NULL,
    channel TEXT NOT NULL,
    game TEXT NOT NULL,
    time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reserves_time ON reserves (time);
CREATE INDEX IF NOT EXISTS reserves_player ON reserves (player_id);
`

function initializeStorage() {
    const file = path.resolve('./gamebot.db')
    if (db && dbPath === file) return db
    if (db) db.close()

    db = new DatabaseSync(file)
    dbPath = file
    db.exec(SCHEMA)
    importLegacyJson(db)
    return db
}

function getDb() {
    if (!db || dbPath !== path.resolve('./gamebot.db')) initializeStorage()
    return db
}

function closeDatabase() {
    if (db) db.close()
    db = null
    dbPath = null
}

function readJson(file, fallback) {
    if (!fs.existsSync(file)) return fallback
    return JSON.parse(fs.readFileSync(file, 'utf-8'))
}

function importLegacyJson(database) {
    const gameCount = database.prepare('SELECT COUNT(*) AS count FROM games').get().count
    if (gameCount > 0) return

    try {
        const games = readJson('./games.json', { games: [] }).games || []
        const reserves = readJson('./games/reserves.json', {})
        if (!games.length && !Object.keys(reserves).length) return

        database.exec('BEGIN')
        try {
            const insertGame = database.prepare('INSERT OR IGNORE INTO games (name) VALUES (?)')
            const insertPlayer = database.prepare(
                'INSERT OR REPLACE INTO roster (game, player_id, name, expire) VALUES (?, ?, ?, ?)'
            )
            const insertReserve = database.prepare(
                'INSERT OR REPLACE INTO reserves (id, player_id, name, channel, game, time) VALUES (?, ?, ?, ?, ?, ?)'
            )

            for (const game of games) {
                insertGame.run(game)
                const roster = readJson(`./games/${game}.json`, {})
                for (const playerId of Object.keys(roster)) {
                    const player = roster[playerId]
                    insertPlayer.run(game, playerId, player.name, player.expire)
                }
            }

            for (const id of Object.keys(reserves)) {
                const entry = reserves[id]
                const gameName = String(entry.game)
                insertGame.run(gameName)
                insertReserve.run(id, entry.id, entry.name, entry.channel, gameName, entry.time)
            }
            database.exec('COMMIT')
        } catch (error) {
            database.exec('ROLLBACK')
            throw error
        }
    } catch (error) {
        console.warn(`[WARNING] could not import legacy JSON data: ${error.message}`)
    }
}

module.exports = { initializeStorage, getDb, closeDatabase }
