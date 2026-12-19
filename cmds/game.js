const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { v4: uuidv4 } = require('uuid')
const { expiration } = require('../config.json')
const { getDb } = require('../storage')

module.exports = {
    data: new SlashCommandBuilder()
        .setName('game')
        .setDescription('Add yourself to the list of people looking to join a game')
        .addSubcommand(subcommand =>
            subcommand
                .setName('roster')
                .setDescription('View current game roster or add yourself to the list')
                .addStringOption(option =>
                    option.setName('command')
                        .setDescription('Command to execute')
                        .setRequired(true)
                        .addChoices(
                            { name: 'Show roster', value: 'show' },
                            { name: 'Check in', value: 'in' },
                            { name: 'Check out', value: 'out' },
                            { name: 'Reserve place', value: 'reserve' }
                        ))
                .addStringOption(option =>
                    option.setName('game')
                        .setDescription('Game roster to perform command on')
                        .setRequired(true)
                        .setAutocomplete(true))
                .addNumberOption(option =>
                    option.setName('minutes')
                        .setDescription('How long (minutes) to check in for or reserve your spot. Default 75 for check in and 30 for reserve')
                ))
        .addSubcommand(subcommand =>
            subcommand.setName('list')
                .setDescription('Game list commands')
                .addStringOption(option =>
                    option.setName('command')
                        .setDescription('Command to perform')
                        .setRequired(true)
                        .addChoices(
                            { name: 'Add game to list of games', value: 'add' },
                            { name: 'Remove game from list of games', value: 'remove' },
                            { name: 'Show list of games', value: 'show' },
                        ))
                .addStringOption(option =>
                    option.setName('game')
                        .setDescription('Game to add to or remove from the list')
                )
        ),
    async execute(interaction) {
        switch (interaction.options.getSubcommand()) {
            case 'roster': {
                const rosterCommand = interaction.options.getString('command')
                const rosterGame = interaction.options.getString('game')
                const minutes = interaction.options.getNumber('minutes') || 75
                const userId = interaction.user.id
                const userName = (!interaction.member.nickname) ? interaction.user.username : interaction.member.nickname

                if (!gameExists(rosterGame)) return interaction.reply({ content: "This game doesn't exist in the list. Add the game first.", flags: MessageFlags.Ephemeral })
                if (rosterCommand === 'show') {
                    const reply = await showCurrentRoster(rosterGame)
                    interaction.reply({ embeds: [reply] })
                }
                if (rosterCommand === 'in') {
                    let reply
                    if (minutes) reply = await gameIn(rosterGame, userName, interaction.user.id, minutes * 60_000)
                    else reply = await gameIn(rosterGame, userName, userId)
                    interaction.reply(reply)
                }
                if (rosterCommand === 'out') {
                    const reply = await gameOut(rosterGame, userId)
                    interaction.reply(reply)
                }
                if (rosterCommand === 'reserve') {
                    let reply
                    if (minutes) reply = await gameReserve(rosterGame, userId, userName, interaction.channelId, minutes * 60_000)
                    else reply = await gameReserve(rosterGame, userId, userName, interaction.channelId)
                    interaction.reply(reply)
                }
                break
            }

            case 'list': {
                const listCommand = interaction.options.getString('command')
                const listGame = interaction.options.getString('game')

                if (listCommand === 'show') return interaction.reply(listGames().join(', '));
                if (listCommand === 'add') {
                    if (!listGame) return await interaction.reply({ content: 'Please include a game to add to the list.', flags: MessageFlags.Ephemeral })
                    const reply = await addGame(listGame)
                    interaction.reply(reply)
                }
                if (listCommand === 'remove') {
                    if (!listGame) return await interaction.reply({ content: 'Please include a game to add to the list.', flags: MessageFlags.Ephemeral })
                    const reply = await removeGame(listGame)
                    interaction.reply(reply)
                }
                break
            }

            default:
                return await interaction.reply({
                    content: 'invalid command provided',
                    flags: MessageFlags.Ephemeral
                })
        }
    },
    async autocomplete(interaction) {
        const focusVal = interaction.options.getFocused()
        const filtered = listGames().filter(item => item.includes(focusVal))
        const searchResults = filtered.slice(0, 25)
        await interaction.respond(
            searchResults.map(choice => ({ name: choice, value: choice }))
        )
    },
    async reservationHandler(game, name, playerId, expiration) {
        const reply = await gameIn(game, name, playerId, expiration)
        reply['content'] = `<@${playerId}>, you're now on the ${game} roster.`
        return reply
    }
}

function listGames() {
    return getDb().prepare('SELECT name FROM games ORDER BY name').all().map(row => row.name)
}

function gameExists(game) {
    return !!getDb().prepare('SELECT 1 FROM games WHERE name = ?').get(game)
}

/**
 * @param {string} game name of game
 * @returns embed object of roster
 */
async function showCurrentRoster(game) {
    const db = getDb()
    const gamers = db.prepare('SELECT name, expire FROM roster WHERE game = ? ORDER BY expire').all(game)
    const reservedPlayers = db.prepare('SELECT name, time FROM reserves WHERE game = ? ORDER BY time').all(game)

    const rosterLines = gamers.map(player =>
        `${player.name} - expires in ${Math.ceil(Math.trunc((player.expire - Date.now()) / 60_000))} minute(s)`
    )
    const reserveLines = reservedPlayers.map(player =>
        `${player.name} in ${Math.ceil((player.time - Date.now()) / 60_000)} minute(s)`
    )

    const embed = new EmbedBuilder()
        .setTitle(`${game} roster - ${rosterLines.length}`)
        .setColor(0xFF5555)
        .setDescription(rosterLines.join('\n') || 'none')
        .addFields(
            { name: 'reserves', value: reserveLines.join('\n') || 'none' }
        )

    return embed
}

/**
 * @param {string} game name of game
 * @param {string} playerName server nickname or username of player
 * @param {string} playerId Discord ID of player
 * @param {number} expirationLength length in milliseconds to stay checked in
 * @returns reply object
 */
async function gameIn(game, playerName, playerId, expirationLength = expiration) {
    const db = getDb()
    db.exec('BEGIN')
    try {
        db.prepare('DELETE FROM reserves WHERE player_id = ?').run(playerId)
        const existing = db.prepare('SELECT 1 FROM roster WHERE game = ? AND player_id = ?').get(game, playerId)
        const expire = Date.now() + parseInt(expirationLength)
        if (existing) {
            db.prepare('UPDATE roster SET expire = ? WHERE game = ? AND player_id = ?').run(expire, game, playerId)
        } else {
            db.prepare('INSERT INTO roster (game, player_id, name, expire) VALUES (?, ?, ?, ?)')
                .run(game, playerId, playerName, expire)
        }
        db.exec('COMMIT')
        const embed = await showCurrentRoster(game)
        return {
            content: existing ? `You've updated your check in.` : `You're now on the ${game} roster.`,
            embeds: [embed]
        }
    } catch (error) {
        db.exec('ROLLBACK')
        throw error
    }
}

/**
 * @param {string} game name of game
 * @param {string} playerId Discord ID of the player
 * @returns reply object
 */
async function gameOut(game, playerId) {
    const result = getDb().prepare('DELETE FROM roster WHERE game = ? AND player_id = ?').run(game, playerId)
    if (result.changes === 0) return { content: `You're not even on the roster. Why would you abandon something you haven't started?` }

    const embed = await showCurrentRoster(game)
    return { content: `You've abandoned your friends.`, embeds: [embed] }
}

/**
 *
 * @param {string} game name of game
 * @param {string} playerId Discord ID of player
 * @param {string} playerName Server nickname or username of user
 * @param {string} channel channel ID where player reserved spot
 * @param {number} time time until check in in milliseconds
 * @returns reply object
 */
async function gameReserve(game, playerId, playerName, channel, time = 1_800_000) {
    if (time === undefined) return { content: 'When do you want to check in?' }

    const db = getDb()
    const reservesAt = Date.now() + time
    const existing = db.prepare('SELECT id FROM reserves WHERE player_id = ?').get(playerId)
    if (existing) {
        db.prepare('UPDATE reserves SET time = ?, name = ?, channel = ?, game = ? WHERE id = ?')
            .run(reservesAt, playerName, channel, game, existing.id)
    } else {
        db.prepare('INSERT INTO reserves (id, player_id, name, channel, game, time) VALUES (?, ?, ?, ?, ?, ?)')
            .run(uuidv4(), playerId, playerName, channel, game, reservesAt)
    }

    return { content: `You've reserved your spot on ${game} in ${Math.ceil(time / 60_000)} minute(s).` }
}

/**
 *
 * @param {string} game name of game
 * @returns reply object
 */
async function addGame(game) {
    if (gameExists(game)) return { content: `${game} is already on the list.`, flags: MessageFlags.Ephemeral }
    getDb().prepare('INSERT INTO games (name) VALUES (?)').run(game)
    return { content: `${game} added to the list` }
}

/**
 *
 * @param {string} game name of game
 * @returns reply object
 */
async function removeGame(game) {
    if (!gameExists(game)) return { content: `${game} is not even on the list.`, flags: MessageFlags.Ephemeral }

    getDb().prepare('DELETE FROM games WHERE name = ?').run(game)
    return { content: `${game} removed from the list` }
}
