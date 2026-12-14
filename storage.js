const fs = require('fs')

function initializeStorage() {
    fs.mkdirSync('./games', { recursive: true })
    for (const [file, initial] of [
        ['./games/reserves.json', {}],
        ['./games.json', { games: [] }],
    ]) {
        try {
            fs.writeFileSync(file, JSON.stringify(initial), { flag: 'wx' })
        } catch (error) {
            if (error.code !== 'EEXIST') throw error
        }
    }
}

module.exports = { initializeStorage }
