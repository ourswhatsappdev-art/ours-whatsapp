const express = require('express')
const multer = require('multer')
const prisma = require('../db')
const { requireAuth } = require('../middleware')
const { messageInclude, findMember } = require('../lib/shape')
const { notifyMessage } = require('../lib/push')

const router = express.Router()
const MAX_BYTES = 8 * 1024 * 1024
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } })
const SAFE_INLINE = /^image\/(png|jpe?g|gif|webp)$/

// Upload a file or image into a chat (stored in Postgres, 8 MB limit)
router.post('/chats/:id/files', requireAuth, upload.single('file'), async (req, res) => {
  const me = req.session.userId
  if (!req.file) return res.status(400).json({ error: 'No file received' })
  if (!(await findMember(req.params.id, me))) return res.status(404).json({ error: 'Chat not found' })

  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 200)
  const message = await prisma.message.create({
    data: {
      chatId: req.params.id,
      senderId: me,
      body: String(req.body.caption || '').slice(0, 1000),
      attachment: {
        create: {
          data: req.file.buffer,
          mime: String(req.file.mimetype).slice(0, 100),
          name,
          size: req.file.size,
          uploaderId: me,
        },
      },
    },
    include: messageInclude,
  })
  const io = req.app.get('io')
  io.to(`chat:${req.params.id}`).emit('message:new', message)
  notifyMessage(io, message).catch((e) => console.error(e))
  res.status(201).json({ message })
})

// Download: only members of the chat the file was sent in
router.get('/files/:id', requireAuth, async (req, res) => {
  const att = await prisma.attachment.findFirst({
    where: { id: req.params.id, message: { chat: { members: { some: { userId: req.session.userId } } } } },
  })
  if (!att) return res.status(404).json({ error: 'File not found' })
  const inline = SAFE_INLINE.test(att.mime)
  res.set({
    'Content-Type': inline ? att.mime : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(att.name)}`,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  })
  res.send(Buffer.from(att.data))
})

module.exports = router
