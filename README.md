# BookJourney

**Live reading sessions for book clubs.**
Queue-based turns, real-time sync, no page refresh needed.

🌐 **[bookreading.space](https://bookreading.space)**

---

## What is it?

BookJourney lets reading groups hold structured, live sessions together. Anyone can join a session, get in the queue, and take their turn reading aloud — all synced in real time across every participant's screen.

---

## Features

- **Live session rooms** — real-time updates via Convex (no polling, no refresh)
- **Queue system** — join, skip, advance turns; host can manage the queue
- **Guest join** — no account needed; join or host sessions with a random identity
- **Discord login** — use a persistent profile with your Discord account
- **Private sessions** — hide sessions from the public listing
- **Word collection** — save interesting words/terms during a session; visible to the whole group
- **Book import** — paste a Goodreads, OpenLibrary, or Google Books link to auto-fill book info
- **Push notifications** — get notified when it's your turn, even in a background tab
- **Public session listing** — browse live sessions on the home page in real time
- **Host passcode** — optional passcode to protect host controls
- **PreMiD Rich Presence** - session activity support for Discord status (privacy-safe for private/passcode sessions)

---

## Tech Stack

| Layer | Tech |
|---|---|
| Framework | Next.js 15 (App Router) + React 19 |
| Language | TypeScript 5 |
| Styling | Tailwind CSS 4 + shadcn/ui |
| Backend / DB | [Convex](https://convex.dev) |
| Auth | Convex Auth (Discord OAuth + Anonymous) |
| Push Notifications | Web Push API + `web-push` |
| Analytics | Vercel Analytics |
| Deployment | Vercel |

---

## Getting Started

### Prerequisites

- Node.js 18+
- A [Convex](https://dashboard.convex.dev) account
- A Discord OAuth application (for login)

### Setup

```bash
# 1. Clone and install
git clone https://github.com/arthurwhitlock/book-journey.git
cd book-journey
npm install

# 2. Start Convex dev server (first run will prompt you to log in)
npx convex dev

# 3. Configure environment variables
# Fill in .env.local (see below)

# 4. Start Next.js
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables

**.env.local**
```env
NEXT_PUBLIC_CONVEX_URL=https://your-deployment.convex.cloud
NEXT_PUBLIC_VAPID_PUBLIC_KEY=your_vapid_public_key
```

**Convex environment (`npx convex env set KEY value`)**
```env
SITE_URL=https://bookreading.space   # where users land after Discord sign-in, no trailing slash (http://localhost:3000 in dev)
AUTH_DISCORD_ID=...
AUTH_DISCORD_SECRET=...
DISCORD_APPLICATION_PUBLIC_KEY=...
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:you@example.com
AURA_BOT_SECRET=...   # optional: same value as BOOKJOURNEY_BOT_SECRET on the Aura site
```

Generate VAPID keys:
```bash
npx web-push generate-vapid-keys
```

`JWT_PRIVATE_KEY` and `JWKS` must also be set on the deployment (`npx @convex-dev/auth` generates them).
Set every variable separately on the dev and the production deployment.

Discord OAuth redirect URI to add in the Discord Developer Portal (OAuth2 → Redirects):
```
https://<your-convex-site-domain>/api/auth/callback/discord
```
`<your-convex-site-domain>` is the deployment's **HTTP Actions URL** from the Convex dashboard
(Settings → URL & Deploy Key). It ends in `.convex.site` and can include the region,
e.g. `name-123.eu-west-1.convex.site`. It is **not** the website domain: Discord sends the
user back to Convex, and Convex then redirects to `SITE_URL`. The URI must match exactly.

Discord Event Webhook URL to add in the Discord Developer Portal:
```
https://<your-convex-site-domain>/webhooks/discord
```

### Voice channel queue (Aura bot)

When a host who signed in with Discord starts a session, BookJourney asks the
Aura Discord bot (aurafocus.life) who else is in the host's voice channel
(`convex/voiceRoom.ts`). The bot posts the live queue in the voice channel's
chat. Nobody is added to the queue automatically: people press **Join the
queue** under that message (no BookJourney account needed) or join on the
session page. Until they do, they are listed as not in the queue. The host can
ask again with **Check again** under the queue. Without `AURA_BOT_SECRET`
nothing is asked.

### Books in the Aura app

Someone who has Aura connected to their account can put their books on to-dos
in the Aura app. Aura's server asks `POST /aura/shelf` `{ auraUserId }` with
`AURA_BOT_SECRET` (`convex/auraShelf.ts`) and gets titles, authors, covers and
links, never files. `/connect/aura` is where the app sends people first: it
signs a newcomer in with Aura, and adds Aura to an account that signs in with
Discord, so its books come along (`convex/guestLink.ts`).

---

## Project Structure

```
src/
  app/                        # Next.js App Router pages
  features/
    sessions/ui/              # Session room, dashboard, create modals
    queue/ui/                 # Queue list, status bar, action buttons
  components/
    ui/                       # shadcn/ui components
    background/               # Animated background system
    landing/                  # Home page sections
convex/
  schema.ts                   # Database schema
  sessions.ts                 # Session lifecycle mutations/queries
  queue.ts                    # Queue mutations
  sessionWords.ts             # Word collection
  bookImport.ts               # Book info import (Node.js action)
  pushNotificationsAction.ts  # Web push sender (Node.js action)
  pushSubscriptions.ts        # Push subscription storage
  auth.ts                     # Auth config (Discord + Anonymous)
public/
  sw.js                       # Service Worker for push notifications
```

---

## License

MIT
