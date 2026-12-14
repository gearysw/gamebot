const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const discord = require('discord.js')

const root = path.resolve(__dirname, '..')

test('deploy registers the enabled command for the configured guild', async () => {
    let initialized = false
    let request
    class REST {
        setToken(token) {
            assert.equal(token, 'token')
            return this
        }
        async put(route, options) {
            request = { route, body: options.body }
            return options.body
        }
    }
    const source = fs.readFileSync(path.join(root, 'deploy.js'), 'utf8')
    await vm.runInNewContext(source, {
        __dirname: root,
        console: { log() {}, warn() {}, error(error) { throw error } },
        require(name) {
            if (name === './config.json') return { token: 'token', CLIENT_ID: 'client', GUILD_ID: 'guild' }
            if (name === 'discord.js') return { REST, Routes: discord.Routes }
            if (name === './storage') return { initializeStorage() { initialized = true } }
            if (name.endsWith(path.join('cmds', 'game.js'))) {
                assert.equal(initialized, true)
                return { data: { toJSON: () => ({ name: 'game' }) }, execute() {} }
            }
            return require(name)
        },
    })
    assert.equal(request.route, discord.Routes.applicationGuildCommands('client', 'guild'))
    assert.equal(request.body.length, 1)
    assert.equal(request.body[0].name, 'game')
})

test('bot replies ephemerally when a command fails', async () => {
    let client
    let initialized = false
    class Client {
        constructor() {
            client = this
            this.handlers = new Map()
        }
        once(event, callback) { this.handlers.set(event, callback) }
        on(event, callback) { this.handlers.set(event, callback) }
        login() {}
    }
    const source = fs.readFileSync(path.join(root, 'bot.js'), 'utf8')
    vm.runInNewContext(source, {
        console: { log() {}, error() {} },
        setInterval() {},
        require(name) {
            if (name === './config.json') return { token: 'token', prefix: '!' }
            if (name === 'discord.js') return { ...discord, Client }
            if (name === './storage') return { initializeStorage() { initialized = true } }
            if (name === './maintenance') return { expireGames() {} }
            if (name === './cmds/game.js') {
                assert.equal(initialized, true)
                return { data: { name: 'game' }, async execute() { throw new Error('failed') } }
            }
            return require(name)
        },
    })
    let reply
    await client.handlers.get(discord.Events.InteractionCreate)({
        isChatInputCommand: () => true,
        commandName: 'game',
        client,
        reply: async value => { reply = value },
    })
    assert.equal(reply.content, 'Error executing command')
    assert.equal(reply.flags, discord.MessageFlags.Ephemeral)
})
