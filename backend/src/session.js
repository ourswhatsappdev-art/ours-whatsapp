const session = require('express-session')
const PgStore = require('connect-pg-simple')(session)

const isProd = process.env.NODE_ENV === 'production'
if (!process.env.SESSION_SECRET) {
  if (isProd) throw new Error('SESSION_SECRET is required in production')
  console.warn('SESSION_SECRET not set - using an insecure dev secret')
}

module.exports = session({
  store: new PgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: true,
  }),
  name: 'ours.sid',
  secret: process.env.SESSION_SECRET || 'dev-only-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 1000 * 60 * 60 * 24 * 30,
  },
})
