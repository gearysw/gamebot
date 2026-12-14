const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { MessageFlags } = require('discord.js')
const { initializeStorage } = require('../storage')
const { expireGames } = require('../maintenance')

const root = path.resolve(__dirname, '..')

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
}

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

test('game command and storage lifecycle', async t => {
    // A temporary child of the project resolves the installed discord.js without
    // reading or changing the bot's real configuration or data.
    const directory = fs.mkdtempSync(path.join(root, 'node_modules', 'gamebot-test-'))
    const previousDirectory = process.cwd()
    t.after(() => {
        process.chdir(previousDirectory)
        fs.rmSync(directory, { recursive: true, force: true })
    })
    fs.mkdirSync(path.join(directory, 'cmds'))
    fs.copyFileSync(path.join(root, 'cmds', 'game.js'), path.join(directory, 'cmds', 'game.js'))
    fs.writeFileSync(path.join(directory, 'config.json'), JSON.stringify({ expiration: 4500000 }))
    process.chdir(directory)

    initializeStorage()
    assert.deepEqual(readJson('games.json'), { games: [] })
    assert.deepEqual(readJson('games/reserves.json'), {})
    fs.writeFileSync('games.json', JSON.stringify({ games: ['Test Game'] }))
    initializeStorage()
    assert.deepEqual(readJson('games.json'), { games: ['Test Game'] })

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
    assert.equal(readJson('games/Test Game.json')['player-1'].name, 'Player')
    assert.equal(checkIn.reply.embeds[0].toJSON().title, 'Test Game roster - 1')

    const checkOut = { command: 'out', game: 'Test Game' }
    await command.execute(interaction('roster', checkOut))
    assert.deepEqual(readJson('games/Test Game.json'), {})

    const add = { command: 'add', game: 'Another Game' }
    await command.execute(interaction('list', add))
    assert.deepEqual(readJson('games.json').games, ['Test Game', 'Another Game'])
    const remove = { command: 'remove', game: 'Another Game' }
    await command.execute(interaction('list', remove))
    assert.deepEqual(readJson('games.json').games, ['Test Game'])

    const reserve = { command: 'reserve', game: 'Test Game', minutes: 5 }
    await command.execute(interaction('roster', reserve))
    const reservations = readJson('games/reserves.json')
    const reservation = Object.keys(reservations)[0]
    reservations[reservation].time = Date.now() - 1000
    fs.writeFileSync('games/reserves.json', JSON.stringify(reservations))
    fs.writeFileSync('games/Test Game.json', JSON.stringify({
        expired: { name: 'Expired', expire: Date.now() - 1000 },
        active: { name: 'Active', expire: Date.now() + 60000 },
    }))

    const sent = []
    const bot = {
        channels: { fetch: async id => {
            assert.equal(id, 'channel-1')
            return { send: message => sent.push(message) }
        } },
        commands: new Map([['game', command]]),
    }
    await expireGames(bot, 4500000)
    const roster = readJson('games/Test Game.json')
    assert.equal(roster.expired, undefined)
    assert.equal(roster.active.name, 'Active')
    assert.equal(roster['player-1'].name, 'Player')
    assert.deepEqual(readJson('games/reserves.json'), {})
    assert.match(sent[0].content, /<@player-1>/)
})
