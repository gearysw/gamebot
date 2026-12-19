const { getDb } = require('./storage')

async function expireGames(bot, expiration) {
    const db = getDb()
    db.prepare('DELETE FROM roster WHERE expire < ?').run(Date.now())

    const due = db.prepare('SELECT id, player_id, name, channel, game FROM reserves WHERE time < ?').all(Date.now())
    for (const entry of due) {
        const channel = await bot.channels.fetch(entry.channel)
        const command = bot.commands.get('game')
        const message = await command.reservationHandler(entry.game, entry.name, entry.player_id, expiration)

        db.prepare('DELETE FROM reserves WHERE id = ?').run(entry.id)
        channel.send(message)
    }
}

module.exports = { expireGames }
