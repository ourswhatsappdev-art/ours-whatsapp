const webpush = require('web-push')
const prisma = require('../db')

const enabled = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
if (enabled) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  )
}

// Push a notification to chat members who have no open connection right now.
async function notifyMessage(io, message) {
  if (!enabled) return
  const chat = await prisma.chat.findUnique({ where: { id: message.chatId }, select: { isGroup: true, name: true } })
  const members = await prisma.chatMember.findMany({
    where: { chatId: message.chatId, userId: { not: message.senderId } },
    select: { userId: true },
  })
  const offline = []
  for (const { userId } of members) {
    const sockets = await io.in(`user:${userId}`).fetchSockets()
    if (sockets.length === 0) offline.push(userId)
  }
  if (!offline.length) return

  const who = message.sender.name
  const text = message.encrypted
    ? 'New message'
    : message.attachment
      ? `Sent ${message.attachment.name}`
      : message.body.slice(0, 120)
  const payload = JSON.stringify({
    title: chat.isGroup ? chat.name : who,
    body: chat.isGroup ? `${who}: ${text}` : text,
    chatId: message.chatId,
  })

  const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: offline } } })
  await Promise.all(
    subs.map((s) =>
      webpush
        .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)
        .catch(async (err) => {
          if (err.statusCode === 404 || err.statusCode === 410) {
            await prisma.pushSubscription.deleteMany({ where: { id: s.id } })
          } else console.error('push failed', err.statusCode || err.message)
        }),
    ),
  )
}

module.exports = { enabled, notifyMessage }
