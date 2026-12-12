const prisma = require('../db')

const publicUser = { id: true, name: true, username: true, avatarUrl: true, publicKey: true }
// Never select Attachment.data here: file bytes are only sent by /api/files/:id
const messageInclude = {
  sender: { select: publicUser },
  attachment: { select: { id: true, name: true, mime: true, size: true } },
}
const chatInclude = {
  members: { include: { user: { select: publicUser } } },
  messages: { orderBy: { createdAt: 'desc' }, take: 1, include: messageInclude },
}

function formatChat(chat, meId) {
  const users = chat.members.map((m) => m.user)
  return {
    id: chat.id,
    isGroup: chat.isGroup,
    name: chat.name,
    peer: chat.isGroup ? null : users.find((u) => u.id !== meId) || null,
    members: chat.isGroup ? users : undefined,
    lastMessage: chat.messages?.[0] || null,
    createdAt: chat.createdAt,
  }
}

const findMember = (chatId, userId) =>
  prisma.chatMember.findUnique({ where: { chatId_userId: { chatId, userId } } })

module.exports = { publicUser, messageInclude, chatInclude, formatChat, findMember }
