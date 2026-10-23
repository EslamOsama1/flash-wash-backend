const dotenv = require('dotenv')
dotenv.config({ path: './config.env' })
const app = require('./app')
const mongoose = require('mongoose')
const startWhatsAppScheduler = require('./utils/whatsappScheduler');

const PORT = process.env.PORT || 4000
const DB = process.env.DB

mongoose.connect(DB)
    .then(() => {
        console.log('DB connection successfully')

        // Start WhatsApp scheduler after DB connection 
        startWhatsAppScheduler();
        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`)
        })
    })
    .catch(err => {
        console.log('Database connection failed:', err)
        process.exit(1)
    })