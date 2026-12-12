# OUR WHATSAPP

Installable (PWA) chat app. React + Vite + Tailwind frontend, Express + Socket.IO backend, PostgreSQL (Neon) via Prisma.

## Features
- Accounts (username/email + password), 1-to-1 chats, group chats (up to 50 members, add people, leave)
- Real-time messages, typing indicator, offline send queue
- Photo and file sharing (8 MB max, stored in Postgres)
- Voice and video calls (1-to-1, WebRTC)
- End-to-end encrypted 1-to-1 text messages (ECDH P-256 + AES-GCM)
- Push notifications when the app is closed
- Offline reading: chats and messages are cached on the device (IndexedDB)
- Installable PWA with automatic updates

## Setup
1. `cd backend && cp .env.example .env`, then fill in:
   - both Neon connection strings (pooled `DATABASE_URL`, direct `DATABASE_URL_UNPOOLED`)
   - `SESSION_SECRET`
   - push keys: `npx web-push generate-vapid-keys` -> `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
   - optional `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` (see Calls below)
2. `npm install && npx prisma migrate dev --name init`
3. `npm run dev` (API on http://localhost:5000)
4. `cd ../frontend && npm install && npm run dev` (open http://localhost:5173)

Push notifications only work with the built app (the service worker is registered in production builds only), see Production.

## Production (single origin)
`cd frontend && npm run build`, then `cd ../backend && NODE_ENV=production npm start`. The backend serves the built app, so cookies, WebSockets, push and the PWA share one origin and must be served over HTTPS. Run `npx prisma migrate deploy` on each deploy.

## Things to know
- **Calls** use peer-to-peer WebRTC with Google's public STUN server. Many mobile networks need a TURN relay; set the `TURN_*` variables (coturn or a hosted TURN service). Calls are 1-to-1 only and ring only while the app is open.
- **Encryption** covers 1-to-1 text messages only. Groups, files and photos are not end-to-end encrypted. The private key lives in this browser/device; a new device or cleared site data gets a new key and cannot read older encrypted messages. There is no key verification (safety number) screen yet.
- **Files** are stored in Postgres to keep setup simple. For heavy use, move them to object storage (S3, Cloudflare R2).
- **Logging out** removes cached chats and the push subscription from the device; encryption keys are kept so history stays readable after you log in again.

## Structure
- `backend/src/server.js` app, Socket.IO, call signaling, static hosting
- `backend/src/routes/` auth, chats and groups, files, push/ICE/keys
- `backend/src/lib/` shared query shapes, push sender
- `backend/prisma/schema.prisma` User, Chat, ChatMember, Message, Attachment, PushSubscription
- `frontend/src/pages/` Login, Register, Chat
- `frontend/src/lib/` offline cache (idb), encryption (e2ee), push, helpers
- `frontend/src/hooks/useCall.js`, `components/` call screen, message bubbles, group picker
- `frontend/public/` manifest, `sw.js` (offline shell, auto-update, push), icons
