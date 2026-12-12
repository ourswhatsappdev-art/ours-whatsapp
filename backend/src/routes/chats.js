const express = require('express')
const { z } = require('zod')
const prisma = require('../db')
const { requireAuth, validate } = require('../middleware')
const { publicUser, messageInclude, chatInclude, formatChat, findMember } = require('../lib/shape')
const { notifyMessage } = require('../lib/push')

const router = express.Router()
router.use(requireAuth)

const joinAndAnnounce = (io, chat, userIds) => {
  for (const uid of userIds) {
    io.in(`user:${uid}`).socketsJoin(`chat:${chat.id}`)
    io.to(`user:${uid}`).emit('chat:new', formatChat(chat, uid))
  }
}
const loadChat = (id) => prisma.chat.findUnique({ where: { id }, include: chatInclude })

// Search people to chat with
router.get('/users/search', async (req, res) => {
  const q = String(req.query.q || '').trim().replace(/^@/, '')
  if (q.length < 2) return res.json({ users: [] })
  const users = await prisma.user.findMany({
    where: {
      id: { not: req.session.userId },
      OR: [{ username: { startsWith: q.toLowerCase() } }, { name: { contains: q, mode: 'insensitive' } }],
    },
    select: publicUser,
    take: 10,
  })
  res.json({ users })
})

// My chats, newest activity first
router.get('/chats', async (req, res) => {
  const me = req.session.userId
  const chats = await prisma.chat.findMany({ where: { members: { some: { userId: me } } }, include: chatInclude })
  const list = chats
    .map((c) => formatChat(c, me))
    .sort((a, b) => new Date(b.lastMessage?.createdAt || b.createdAt) - new Date(a.lastMessage?.createdAt || a.createdAt))
  res.json({ chats: list })
})

// Get or create a 1-to-1 chat
router.post('/chats', validate(z.object({ userId: z.uuid() })), async (req, res) => {
  const me = req.session.userId
  const other = req.body.userId
  if (other === me) return res.status(400).json({ error: 'You cannot chat with yourself' })
  if (!(await prisma.user.findUnique({ where: { id: other }, select: { id: true } }))) {
    return res.status(404).json({ error: 'User not found' })
  }
  let chat = await prisma.chat.findFirst({
    where: { isGroup: false, AND: [{ members: { some: { userId: me } } }, { members: { some: { userId: other } } }] },
    include: chatInclude,
  })
  const created = !chat
  if (!chat) {
    chat = await prisma.chat.create({ data: { members: { create: [{ userId: me }, { userId: other }] } }, include: chatInclude })
    joinAndAnnounce(req.app.get('io'), chat, [me, other])
  }
  res.status(created ? 201 : 200).json({ chat: formatChat(chat, me) })
})

// ---- Groups ----
const groupSchema = z.object({
  name: z.string().trim().min(1, 'Group name is required').max(60),
  userIds: z.array(z.uuid()).min(1, 'Pick at least one person').max(49),
})
router.post('/chats/group', validate(groupSchema), async (req, res) => {
  const me = req.session.userId
  const ids = [...new Set(req.body.userIds)].filter((id) => id !== me)
  if (!ids.length) return res.status(400).json({ error: 'Pick at least one other person' })
  const found = await prisma.user.count({ where: { id: { in: ids } } })
  if (found !== ids.length) return res.status(404).json({ error: 'Some users were not found' })
  const chat = await prisma.chat.create({
    data: { isGroup: true, name: req.body.name, members: { create: [me, ...ids].map((userId) => ({ userId })) } },
    include: chatInclude,
  })
  joinAndAnnounce(req.app.get('io'), chat, [me, ...ids])
  res.status(201).json({ chat: formatChat(chat, me) })
})

router.post('/chats/:id/members', validate(z.object({ userIds: z.array(z.uuid()).min(1).max(49) })), async (req, res) => {
  const me = req.session.userId
  const chat = await prisma.chat.findUnique({ where: { id: req.params.id }, select: { isGroup: true } })
  if (!chat?.isGroup || !(await findMember(req.params.id, me))) return res.status(404).json({ error: 'Group not found' })
  const existing = await prisma.chatMember.findMany({ where: { chatId: req.params.id }, select: { userId: true } })
  const have = new Set(existing.map((m) => m.userId))
  const ids = [...new Set(req.body.userIds)].filter((id) => !have.has(id))
  if (have.size + ids.length > 50) return res.status(400).json({ error: 'Groups can have up to 50 members' })
  const found = await prisma.user.count({ where: { id: { in: ids } } })
  if (found !== ids.length) return res.status(404).json({ error: 'Some users were not found' })
  await prisma.chatMember.createMany({ data: ids.map((userId) => ({ chatId: req.params.id, userId })), skipDuplicates: true })
  const full = await loadChat(req.params.id)
  const io = req.app.get('io')
  joinAndAnnounce(io, full, ids)
  io.to(`chat:${req.params.id}`).emit('chat:update', formatChat(full, me))
  res.json({ chat: formatChat(full, me) })
})

router.delete('/chats/:id/members/me', async (req, res) => {
  const me = req.session.userId
  const chat = await prisma.chat.findUnique({ where: { id: req.params.id }, select: { isGroup: true } })
  if (!chat?.isGroup || !(await findMember(req.params.id, me))) return res.status(404).json({ error: 'Group not found' })
  await prisma.chatMember.delete({ where: { chatId_userId: { chatId: req.params.id, userId: me } } })
  const io = req.app.get('io')
  io.in(`user:${me}`).socketsLeave(`chat:${req.params.id}`)
  const left = await prisma.chatMember.count({ where: { chatId: req.params.id } })
  if (left === 0) await prisma.chat.delete({ where: { id: req.params.id } })
  else io.to(`chat:${req.params.id}`).emit('chat:update', formatChat(await loadChat(req.params.id), me))
  res.json({ ok: true })
})

// ---- Messages ----
router.get('/chats/:id/messages', async (req, res) => {
  if (!(await findMember(req.params.id, req.session.userId))) return res.status(404).json({ error: 'Chat not found' })
  const before = req.query.before ? new Date(String(req.query.before)) : null
  const messages = await prisma.message.findMany({
    where: { chatId: req.params.id, ...(before && !isNaN(before) ? { createdAt: { lt: before } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: messageInclude,
  })
  res.json({ messages: messages.reverse() })
})

const messageSchema = z
  .object({
    body: z.string().trim().min(1).max(12000),
    encrypted: z.boolean().default(false),
    iv: z.string().max(64).optional(),
  })
  .refine((d) => (d.encrypted ? Boolean(d.iv) : d.body.length <= 4000), 'Invalid message')

router.post('/chats/:id/messages', validate(messageSchema), async (req, res) => {
  const me = req.session.userId
  if (!(await findMember(req.params.id, me))) return res.status(404).json({ error: 'Chat not found' })
  const chat = await prisma.chat.findUnique({ where: { id: req.params.id }, select: { isGroup: true } })
  if (req.body.encrypted && chat.isGroup) return res.status(400).json({ error: 'Group chats are not end-to-end encrypted' })
  const message = await prisma.message.create({
    data: { chatId: req.params.id, senderId: me, body: req.body.body, encrypted: req.body.encrypted, iv: req.body.iv },
    include: messageInclude,
  })
  const io = req.app.get('io')
  io.to(`chat:${req.params.id}`).emit('message:new', message)
  notifyMessage(io, message).catch((e) => console.error(e))
  res.status(201).json({ message })
})

module.exports = router
