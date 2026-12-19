const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { MessageFlags } = require('discord.js')
const { expireGames } = require('../maintenance')
const rootStorage = require('../storage')

const root = path.resolve(__dirname, '..')

function interaction(subcommand, values = {}) {
    return {
        options: {
            getSubcommand: () => subcommand,
            getString: name => values[name] ?? null,
            getNumber: name => values[name] ?? null,
            getFocused: () => values.focus ?? '',
        },
        user: { id: 'player-1', username: 'Player' },
        member: { nickname: null },
        channelId: 'channel-1',
        reply: async reply => { values.reply = reply },
        respond: async choices => { values.choices = choices },
    }
}

function makeTempProject(t) {
    // A temporary child of the project resolves the installed discord.js without
    // reading or changing the bot's real configuration or data.
    const directory = fs.mkdtempSync(path.join(root, 'node_modules', 'gamebot-test-'))
    const previousDirectory = process.cwd()
    fs.mkdirSync(path.join(directory, 'cmds'))
    fs.copyFileSync(path.join(root, 'cmds', 'game.js'), path.join(directory, 'cmds', 'game.js'))
    fs.copyFileSync(path.join(root, 'storage.js'), path.join(directory, 'storage.js'))
    fs.writeFileSync(path.join(directory, 'config.json'), JSON.stringify({ expiration: 4500000 }))
    const storage = require(path.join(directory, 'storage.js'))
    t.after(() => {
        storage.closeDatabase()
        rootStorage.closeDatabase()
        process.chdir(previousDirectory)
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    process.chdir(directory)
    storage.initializeStorage()
    return { directory, storage }
}

test('game command and storage lifecycle', async t => {
    const { directory, storage } = makeTempProject(t)
    const db = storage.getDb()

    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM games').get().count, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM roster').get().count, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM reserves').get().count, 0)

    db.prepare('INSERT INTO games (name) VALUES (?)').run('Test Game')
    storage.initializeStorage()
    assert.deepEqual(db.prepare('SELECT name FROM games').all().map(row => row.name), ['Test Game'])

    const command = require(path.join(directory, 'cmds', 'game.js'))
    const definition = command.data.toJSON()
    assert.equal(definition.name, 'game')
    assert.deepEqual(definition.options.map(option => option.name), ['roster', 'list'])

    const search = { focus: 'Test' }
    await command.autocomplete(interaction('', search))
    assert.deepEqual(search.choices, [{ name: 'Test Game', value: 'Test Game' }])

    const missing = { command: 'in', game: 'Unknown' }
    await command.execute(interaction('roster', missing))
    assert.equal(missing.reply.flags, MessageFlags.Ephemeral)

    const checkIn = { command: 'in', game: 'Test Game', minutes: 5 }
    await command.execute(interaction('roster', checkIn))
    assert.match(checkIn.reply.content, /now on the Test Game roster/)
    assert.equal(db.prepare('SELECT name FROM roster WHERE game = ? AND player_id = ?').get('Test Game', 'player-1').name, 'Player')
    assert.equal(checkIn.reply.embeds[0].toJSON().title, 'Test Game roster - 1')

    const checkOut = { command: 'out', game: 'Test Game' }
    await command.execute(interaction('roster', checkOut))
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM roster WHERE game = ?').get('Test Game').count, 0)

    const add = { command: 'add', game: 'Another Game' }
    await command.execute(interaction('list', add))
    assert.deepEqual(db.prepare('SELECT name FROM games ORDER BY name').all().map(row => row.name), ['Another Game', 'Test Game'])
    const remove = { command: 'remove', game: 'Another Game' }
    await command.execute(interaction('list', remove))
    assert.deepEqual(db.prepare('SELECT name FROM games ORDER BY name').all().map(row => row.name), ['Test Game'])

    const reserve = { command: 'reserve', game: 'Test Game', minutes: 5 }
    await command.execute(interaction('roster', reserve))
    const reservations = db.prepare('SELECT * FROM reserves').all()
    assert.equal(reservations.length, 1)
    assert.equal(reservations[0].game, 'Test Game')
    assert.equal(reservations[0].channel, 'channel-1')

    db.prepare('UPDATE reserves SET time = ?').run(Date.now() - 1000)
    db.prepare('DELETE FROM roster').run()
    db.prepare('INSERT INTO roster (game, player_id, name, expire) VALUES (?, ?, ?, ?)')
        .run('Test Game', 'expired', 'Expired', Date.now() - 1000)
    db.prepare('INSERT INTO roster (game, player_id, name, expire) VALUES (?, ?, ?, ?)')
        .run('Test Game', 'active', 'Active', Date.now() + 60000)

    const sent = []
    const bot = {
        channels: { fetch: async id => {
            assert.equal(id, 'channel-1')
            return { send: message => sent.push(message) }
        } },
        commands: new Map([['game', command]]),
    }
    await expireGames(bot, 4500000)
    const roster = db.prepare('SELECT player_id, name FROM roster WHERE game = ?').all('Test Game')
    assert.deepEqual(roster.map(row => row.player_id).sort(), ['active', 'player-1'])
    assert.equal(roster.find(row => row.player_id === 'active').name, 'Active')
    assert.equal(roster.find(row => row.player_id === 'player-1').name, 'Player')
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM reserves').get().count, 0)
    assert.match(sent[0].content, /<@player-1>/)
})

test('legacy JSON data is imported once', async t => {
    const directory = fs.mkdtempSync(path.join(root, 'node_modules', 'gamebot-test-'))
    const previousDirectory = process.cwd()
    fs.copyFileSync(path.join(root, 'storage.js'), path.join(directory, 'storage.js'))
    const storage = require(path.join(directory, 'storage.js'))
    t.after(() => {
        storage.closeDatabase()
        rootStorage.closeDatabase()
        process.chdir(previousDirectory)
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    fs.mkdirSync(path.join(directory, 'games'))
    fs.writeFileSync(path.join(directory, 'games.json'), JSON.stringify({ games: ['Old Game'] }))
    fs.writeFileSync(path.join(directory, 'games', 'Old Game.json'), JSON.stringify({
        'player-1': { name: 'Player', expire: 123456 },
    }))
    fs.writeFileSync(path.join(directory, 'games', 'reserves.json'), JSON.stringify({
        'res-1': { id: 'player-2', time: 999999, name: 'Other', channel: 'channel-9', game: 'Old Game' },
    }))
    process.chdir(directory)

    const db = storage.initializeStorage()
    assert.deepEqual(db.prepare('SELECT name FROM games').all().map(row => row.name), ['Old Game'])
    assert.equal(db.prepare('SELECT name FROM roster WHERE game = ? AND player_id = ?').get('Old Game', 'player-1').name, 'Player')
    assert.equal(db.prepare('SELECT game FROM reserves WHERE id = ?').get('res-1').game, 'Old Game')

    db.prepare('DELETE FROM games').run()
    db.prepare('INSERT INTO games (name) VALUES (?)').run('New Game')
    storage.initializeStorage()
    assert.deepEqual(db.prepare('SELECT name FROM games').all().map(row => row.name), ['New Game'])
})
