const fs = require('fs')

async function expireGames(bot, expiration) {
    const games = JSON.parse(fs.readFileSync('./games.json', 'utf-8')).games
    const reserves = JSON.parse(fs.readFileSync('./games/reserves.json', 'utf-8'))

    for (const game of games) {
        if (!fs.existsSync(`./games/${game}.json`)) continue
        const roster = JSON.parse(fs.readFileSync(`./games/${game}.json`, 'utf-8'))
        for (const player in roster) {
            if (roster[player].expire < Date.now()) delete roster[player]
        }
        fs.writeFileSync(`./games/${game}.json`, JSON.stringify(roster, null, '\t'))
    }

    for (const reservation in reserves) {
        if (reserves[reservation].time < Date.now()) {
            const entry = reserves[reservation]
            const channel = await bot.channels.fetch(entry.channel)
            const command = bot.commands.get('game')
            const message = await command.reservationHandler(entry.game, entry.name, entry.id, expiration)

            delete reserves[reservation]
            channel.send(message)
        }
    }
    fs.writeFileSync('./games/reserves.json', JSON.stringify(reserves, null, '\t'))
}

module.exports = { expireGames }
