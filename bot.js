const { prefix, token, CSGO_PATH, CLIENT_ID, GUILD_ID, BOT_OWNER, expiration } = require('./config.json')
const { Client, Events, GatewayIntentBits, Collection, MessageFlags } = require('discord.js')
const fs = require('fs')
const { initializeStorage } = require('./storage')
const { expireGames } = require('./maintenance')
const bot = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.MessageContent,
    ],
    allowedMentions: { parse: ['users', 'roles'], repliedUser: true },
})

bot.commands = new Collection()
initializeStorage()
// const commandFiles = fs.readdirSync('./cmds').filter(file => file.endsWith('.js'))
const commandFiles = ['game.js']
for (const f of commandFiles) {
    const command = require(`./cmds/${f}`)
    if ('data' in command && 'execute' in command) {
        bot.commands.set(command.data.name, command)
    } else {
        console.error(`[WARNING] command ${f} is missing 'data' or 'execute' property`)
    }
}
bot.login(token);

bot.once(Events.ClientReady, readyClient => {
    console.log(`Logged in as ${readyClient.user.tag}`)
    setInterval(async () => {
        await expireGames(bot, expiration)
    }, 60_000)
    // }, 5000) //? for debug only
})

bot.on(Events.InteractionCreate, async interaction => {
    if (interaction.isChatInputCommand()) {
        const command = interaction.client.commands.get(interaction.commandName)
        if (!command) return

        try {
            await command.execute(interaction)
        } catch (error) {
            console.error(error)
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content: 'Error executing command', flags: MessageFlags.Ephemeral })
            } else {
                await interaction.reply({ content: 'Error executing command', flags: MessageFlags.Ephemeral })
            }
        }
    } else if (interaction.isAutocomplete()) {
        const command = interaction.client.commands.get(interaction.commandName)
        if (!command) return

        try {
            await command.autocomplete(interaction)
        } catch (error) {
            console.error(error)
        }
    }
})

bot.on(Events.MessageCreate, async message => {
    if (!message.author.bot && message.content.startsWith(prefix)) {
        command = message.content.substring(1).split(/ +/)[0]
        if (!bot.commands.get(command)) return
        message.channel.send(`Prefix commands (!) are deprecated. Please use the slash (/) commands.`)
    }
})
