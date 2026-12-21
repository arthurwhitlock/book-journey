# BookJourney

**Live reading sessions for book clubs.**
Queue-based turns, real-time sync, no page refresh needed.

🌐 **[bookreading.space](https://bookreading.space)**

---

## What is it?

BookJourney lets reading groups hold structured, live sessions together. A host opens a
session for a book, people join and take turns reading aloud from a shared queue, and
everything stays in sync across every screen in real time. It works on its own in the
browser and alongside a Discord voice channel through the Aura bot.

---

## Features

**Reading together**
- **Live sessions** with real-time updates through Convex (no polling, no refresh)
- **Turn queue**: join, leave, skip, move back, reading time before "Done reading"; hosts manage the queue
- **Shared book**: the host shares a PDF or EPUB for the session only; one-page or two-page spread, page-turn animation, full-screen parts and a screen-share view for Discord
- **Passages that end on whole sentences**, with blank and licence pages skipped and a start picker
- **Session access**: public, passcode, or private; invite links with short codes
- **Word collection**: save words during a session, with a word card that can say a word aloud (recorded accents, slow mode, read the meaning)
- **Turn alerts** with Web Push, even in a background tab

**Your own reading**
- **3D reading room dashboard**: your sessions and books as books on shelves (three.js), with a sessions notebook and past books
- **My Books**: add books by Goodreads, Open Library or Google Books link, edit or delete them
- **Solo reader** at `/read`: open your own PDF or EPUB; the file stays on your device

**Accounts**
- **Sign in with Discord or Aura** (aurafocus.life), or join as a guest with no account
- **Settings**: see how an account signs in and connect Discord to an Aura account

**Discord**
- **Voice channel queue** through the Aura bot: people in the host's voice channel join the queue, a live queue board stays at the bottom of the channel, and buttons let people join or leave
- **Host controls from Discord**, auto-leave when someone leaves voice, points per reader and a thank-you receipt
- **PreMiD Rich Presence** for Discord status (`integrations/premid`); private and passcode sessions stay hidden

---

## Tech Stack

| Layer | Tech |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 |
| Language | TypeScript 5 |
| Styling | Tailwind CSS 4 + shadcn/ui, Framer Motion |
| 3D | three.js + React Three Fiber |
| Reading | epub.js, PDF.js |
| Backend / DB | [Convex](https://convex.dev) (queries, mutations, file storage, crons, HTTP actions) |
| Auth | Convex Auth: Discord OAuth, Aura OAuth, anonymous guests |
| Push Notifications | Web Push API + `web-push` |
| Analytics | Vercel Analytics |
| Deployment | Vercel (site) + Convex (backend) |

---

## Getting Started

### Prerequisites

- Node.js 20.9+ (required by Next.js 16)
- A [Convex](https://dashboard.convex.dev) account
- A Discord OAuth application (for Discord sign-in)

### Setup

```bash
# 1. Clone and install
git clone https://github.com/arthurwhitlock/book-journey.git
cd book-journey
npm install

# 2. Start Convex dev server (first run will prompt you to log in)
npx convex dev

# 3. Configure environment variables
# Fill in .env.local (see below and .env.example)

# 4. Start Next.js
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Other scripts: `npm run build`, `npm run start`, `npm run lint`. There is no automated
test suite yet.

### Environment Variables

**.env.local**
```env
NEXT_PUBLIC_CONVEX_URL=https://your-deployment.convex.cloud
NEXT_PUBLIC_VAPID_PUBLIC_KEY=your_vapid_public_key
# Optional: the Convex HTTP Actions URL (…convex.site). When left out it is
# worked out from NEXT_PUBLIC_CONVEX_URL.
NEXT_PUBLIC_CONVEX_SITE_URL=https://your-deployment.convex.site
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
AURA_BOT_URL=...      # optional: defaults to https://aurafocus.life
```

Sign in with Aura needs no keys: Aura lists BookJourney as a public client with this
deployment's callback URLs.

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
(`convex/voiceRoom.ts`). People who signed in to BookJourney with that Discord
account join the session and the queue; the others are listed for the host and
join the queue once they sign in with Discord and open the session. The bot
then posts who was added in the voice channel's chat, signed "Provided by
BookJourney". The host can ask again with **Add from voice** under the queue.
Without `AURA_BOT_SECRET` nothing is asked.

---

## Project Structure

```
src/
  app/                        # Next.js App Router pages
    page.tsx                  # Landing page with live public sessions
    dashboard/                # 3D reading room dashboard
    s/[id]/                   # Session room
    read/                     # Solo PDF/EPUB reader
    invite/[code]/            # Invite links
    settings/                 # Account and connections
    privacy/                  # Privacy policy
    api/cover/                # Book cover proxy for the 3D shelf
  features/
    sessions/                 # Session room, dashboard sections, create modal, words
    queue/                    # Queue list, status bar, action buttons
    reader/                   # Shared and solo reader (epub.js, PDF.js), word card
    dashboard/                # 3D shelves, sessions notebook, add book dialog
    auth/ participants/ presence/
  components/
    ui/                       # shadcn/ui components
    background/               # Reading room background
    landing/                  # Home page sections and feedback form
convex/
  schema.ts                   # Database schema
  auth.ts, auth.config.ts     # Discord, Aura and guest sign-in
  sessions.ts, rooms.ts       # Session lifecycle and reading rooms
  queue.ts, reading.ts        # Turns and reading progress
  books.ts, bookImport.ts     # My Books and link import
  sessionWords.ts             # Word collection
  users.ts, guestLink.ts      # Profiles, guest to account linking
  voiceRoom.ts, discord*.ts   # Aura bot voice queue and Discord webhooks
  http.ts                     # HTTP routes for Discord and the Aura bot
  pushSubscriptions.ts, pushNotificationsAction.ts  # Web Push
  feedback.ts                 # Landing page feedback
  crons.ts                    # Daily cleanup jobs
integrations/premid/          # PreMiD Rich Presence activity
public/
  sw.js                       # Service Worker for push notifications
  sounds/                     # Room and reader sounds
```

### Data retention

Daily cron jobs in `convex/crons.ts` delete ended sessions after 7 days and accounts that
have been inactive for 14 days, along with their data. A shared book file is deleted when
the book changes or the session ends. The privacy page (`/privacy`) describes the same rules.

---

## License

MIT
