const express = require('express')
const argon2 = require('argon2')
const { z } = require('zod')
const rateLimit = require('express-rate-limit')
const prisma = require('../db')
const { requireAuth, validate } = require('../middleware')

const router = express.Router()

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts, try again later' },
})

const publicFields = { id: true, name: true, username: true, email: true, avatarUrl: true, publicKey: true }

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,20}$/, 'Username must be 3-20 letters, numbers or underscores')
    .transform((s) => s.toLowerCase()),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
})

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or email'),
  password: z.string().min(1, 'Enter your password'),
})

function startSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err)
      req.session.userId = userId
      req.session.save((err2) => (err2 ? reject(err2) : resolve()))
    })
  })
}

router.post('/register', limiter, validate(registerSchema), async (req, res) => {
  const { name, username, email, password } = req.body
  const passwordHash = await argon2.hash(password)
  try {
    const user = await prisma.user.create({
      data: { name, username, email, passwordHash },
      select: publicFields,
    })
    await startSession(req, user.id)
    res.status(201).json({ user })
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Username or email is already taken' })
    }
    throw err
  }
})

router.post('/login', limiter, validate(loginSchema), async (req, res) => {
  const identifier = req.body.identifier.replace(/^@/, '').toLowerCase()
  const found = await prisma.user.findFirst({
    where: { OR: [{ username: identifier }, { email: identifier }] },
  })
  const ok = found && (await argon2.verify(found.passwordHash, req.body.password))
  if (!ok) return res.status(401).json({ error: 'Wrong username/email or password' })
  await startSession(req, found.id)
  const { passwordHash, ...user } = found
  res.json({ user })
})

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('ours.sid')
    res.json({ ok: true })
  })
})

router.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.session.userId }, select: publicFields })
  if (!user) return res.status(401).json({ error: 'Not logged in' })
  res.json({ user })
})

module.exports = router
