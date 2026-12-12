require('dotenv').config()
const path = require('path')
const http = require('http')
const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const { Server } = require('socket.io')
const prisma = require('./db')
const sessionMiddleware = require('./session')

const app = express()
const server = http.createServer(app)
const PORT = process.env.PORT || 5000
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173'
const isProd = process.env.NODE_ENV === 'production'

app.set('trust proxy', 1)
app.use(helmet())
app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }))
app.use(express.json({ limit: '100kb' }))
app.use(sessionMiddleware)

// ---- Real-time (Socket.IO shares the login session) ----
const io = new Server(server, { cors: { origin: CLIENT_ORIGIN, credentials: true } })
app.set('io', io)
io.engine.use(sessionMiddleware)
io.use((socket, next) => {
  const userId = socket.request.session?.userId
  if (!userId) return next(new Error('unauthorized'))
  socket.userId = userId
  next()
})

io.on('connection', async (socket) => {
  socket.join(`user:${socket.userId}`)
  const memberships = await prisma.chatMember.findMany({ where: { userId: socket.userId }, select: { chatId: true } })
  socket.join(memberships.map((m) => `chat:${m.chatId}`))

  const inRoom = (chatId) => typeof chatId === 'string' && socket.rooms.has(`chat:${chatId}`)

  socket.on('typing', ({ chatId } = {}) => {
    if (inRoom(chatId)) socket.to(`chat:${chatId}`).emit('typing', { chatId, userId: socket.userId })
  })

  // ---- Voice/video call signaling (1-to-1 chats only; media goes peer-to-peer) ----
  socket.on('call:offer', async ({ chatId, sdp, video } = {}) => {
    if (!inRoom(chatId) || !sdp) return
    const chat = await prisma.chat.findUnique({ where: { id: chatId }, select: { isGroup: true } })
    if (!chat || chat.isGroup) return
    socket.to(`chat:${chatId}`).emit('call:offer', { chatId, sdp, video: Boolean(video), from: socket.userId })
  })
  for (const ev of ['call:answer', 'call:ice', 'call:end', 'call:reject']) {
    socket.on(ev, (payload = {}) => {
      if (!inRoom(payload.chatId)) return
      socket.to(`chat:${payload.chatId}`).emit(ev, { ...payload, from: socket.userId })
    })
  }
})

// ---- API ----
app.get('/api/health', (req, res) => res.json({ status: 'healthy' }))
app.use('/api/auth', require('./routes/auth'))
app.use('/api', require('./routes/misc'))
app.use('/api', require('./routes/files'))
app.use('/api', require('./routes/chats'))
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }))

// ---- Serve the built frontend in production (single origin) ----
if (isProd) {
  const dist = path.join(__dirname, '../../frontend/dist')
  app.use(express.static(dist))
  app.get(/^\/(?!api|socket\.io).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large (8 MB max)' })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong' })
})

server.listen(PORT, () => console.log(`OURS backend running at http://localhost:${PORT}`))
