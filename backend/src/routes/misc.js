const express = require('express')
const { z } = require('zod')
const prisma = require('../db')
const { requireAuth, validate } = require('../middleware')
const { enabled } = require('../lib/push')

const router = express.Router()

// ---- Push notifications ----
router.get('/push/key', requireAuth, (req, res) => {
  if (!enabled) return res.status(503).json({ error: 'Push is not configured' })
  res.json({ key: process.env.VAPID_PUBLIC_KEY })
})

const subSchema = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
})
router.post('/push/subscribe', requireAuth, validate(subSchema), async (req, res) => {
  const { endpoint, keys } = req.body
  const userId = req.session.userId
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth },
  })
  res.json({ ok: true })
})
router.post('/push/unsubscribe', requireAuth, validate(z.object({ endpoint: z.url() })), async (req, res) => {
  await prisma.pushSubscription.deleteMany({ where: { endpoint: req.body.endpoint, userId: req.session.userId } })
  res.json({ ok: true })
})

// ---- WebRTC ICE servers (STUN, plus TURN if configured) ----
router.get('/ice', requireAuth, (req, res) => {
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(',').map((s) => s.trim()),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    })
  }
  res.json({ iceServers })
})

// ---- End-to-end encryption: publish this device's public key ----
const keySchema = z.object({
  publicKey: z.string().max(1000).refine((s) => {
    try {
      const k = JSON.parse(s)
      return k.kty === 'EC' && k.crv === 'P-256' && typeof k.x === 'string' && typeof k.y === 'string'
    } catch {
      return false
    }
  }, 'Invalid public key'),
})
router.put('/keys', requireAuth, validate(keySchema), async (req, res) => {
  await prisma.user.update({ where: { id: req.session.userId }, data: { publicKey: req.body.publicKey } })
  res.json({ ok: true })
})

module.exports = router
