import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  ...authTables,

  profiles: defineTable({
    authUserId: v.id("users"),
    tokenIdentifier: v.string(),
    provider: v.optional(v.string()),
    name: v.string(),
    displayName: v.optional(v.string()),
    displayImage: v.optional(v.string()),
    bio: v.optional(v.string()),
    image: v.optional(v.string()),
    isGuest: v.optional(v.boolean()),
    /**
     * Made when someone pressed "Join the queue" in Discord without a
     * BookJourney account. Cleared the first time they sign in with that
     * Discord account, which signs them in to this same profile.
     */
    discordGuest: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_authUserId", ["authUserId"])
    .index("by_tokenIdentifier", ["tokenIdentifier"])
    .index("by_updatedAt", ["updatedAt"])
    .index("by_isGuest_updatedAt", ["isGuest", "updatedAt"])
    .index("by_discordGuest_updatedAt", ["discordGuest", "updatedAt"]),

  sessions: defineTable({
    bookTitle: v.string(),
    authorName: v.optional(v.string()),
    bookCoverUrl: v.optional(v.string()),
    title: v.optional(v.string()),
    synopsis: v.optional(v.string()),
    hostPasscode: v.optional(v.string()),
    accessType: v.optional(
      v.union(v.literal("public"), v.literal("passcode"), v.literal("private")),
    ),
    isRepeatEnabled: v.optional(v.boolean()),
    isPrivate: v.optional(v.boolean()),
    createdBy: v.id("profiles"),
    createdAt: v.number(),
    status: v.union(v.literal("active"), v.literal("ended")),
    endedAt: v.optional(v.number()),
    /** Nobody ended it: it was left open with nobody in it (sessions.closeLeftOpenSessions). */
    endedByItself: v.optional(v.literal(true)),
    /** The reading room this session runs in. Older sessions have none. */
    roomId: v.optional(v.id("rooms")),
    /** The Discord event this session was opened for; its interested people are mentioned in the first queue message. */
    discordEvent: v.optional(v.object({ guildId: v.string(), eventId: v.string(), name: v.string() })),
    /** They were: a queue message posted again later doesn't mention them again. */
    discordEventCalled: v.optional(v.boolean()),
    /** A Plus host's look for this session: the room everyone sees and the Discord message's color. */
    look: v.optional(v.object({ themeId: v.string() })),
    /**
     * Which book the room reads. Its file stays on the host's device. The room gets it in
     * small pieces (`roomBookId`), and each person only the ones around the part being
     * read. A Free book is in the public domain, so the room opens the stored copy of it
     * (`freeBookId`). `storageId` is from before that: a whole file, no longer handed out.
     */
    sharedBook: v.optional(
      v.object({
        name: v.string(),
        size: v.number(),
        format: v.union(v.literal("pdf"), v.literal("epub")),
        roomBookId: v.optional(v.id("roomBooks")),
        freeBookId: v.optional(v.id("freeBookFiles")),
        storageId: v.optional(v.id("_storage")),
      }),
    ),
    /**
     * The part being read now. EPUB: spine section and paragraph indexes in it
     * (0-based). PDF: section 0 and page numbers (1-based). Readers' devices
     * normalize a part that runs past the end of a section. A long paragraph can be
     * shared by several turns: `startWord` words of the first one come before the part,
     * and the part takes `endWord` words of the last one.
     */
    passage: v.optional(
      v.object({
        section: v.number(),
        start: v.number(),
        end: v.number(),
        startWord: v.optional(v.number()),
        endWord: v.optional(v.number()),
        /**
         * Where the turn began, once the reader has moved their own part. They can only
         * move it around there, so a turn can't be used to leaf through the whole book.
         */
        turnFrom: v.optional(
          v.object({ section: v.number(), start: v.number(), startWord: v.optional(v.number()) }),
        ),
        updatedAt: v.number(),
      }),
    ),
    /** Pages in one reader's turn (PDF). Older EPUB sessions kept paragraphs here. */
    passageSize: v.optional(v.number()),
    /** About how many words one reader's turn has (EPUB). */
    passageWords: v.optional(v.number()),
    /** Blur everything except the current part. On unless the host turns it off. */
    focusBlur: v.optional(v.boolean()),
    /**
     * Show the part being read full screen for everyone in the room, not only
     * for the reader whose turn it is. Off unless the host turns it on.
     */
    showEveryonePartFullScreen: v.optional(v.boolean()),
    /**
     * Whether the part being read may open full screen in this session at all.
     * On unless the host turns it off; each person can also turn it off for themselves.
     */
    allowPartFullScreen: v.optional(v.boolean()),
    /**
     * The least time a reader spends on their part before "Done reading" works,
     * as a reading pace: min 240, medium 180, max 150 words a minute, or off.
     */
    readingPace: v.optional(
      v.union(v.literal("off"), v.literal("min"), v.literal("medium"), v.literal("max")),
    ),
    /**
     * The last time the Aura bot was asked for the host's Discord voice
     * channel, and what came of it. Only for hosts who signed in with Discord.
     */
    voiceRoom: v.optional(
      v.object({
        status: v.union(
          v.literal("looking"),
          v.literal("added"),
          v.literal("not_in_voice"),
          v.literal("unavailable"),
        ),
        // Always 0 since people join the queue themselves; pages from before that still read it.
        added: v.number(),
        notOnBookJourney: v.number(),
        at: v.number(),
        // Ties the repeating voice check to the latest fill, so only one check runs.
        syncToken: v.optional(v.string()),
      }),
    ),
  })
    .index("by_createdBy_createdAt", ["createdBy", "createdAt"])
    .index("by_roomId_status", ["roomId", "status"]),

  /**
   * When each running session last had people in it, so one that was left open ends by
   * itself (see lib/sessionActivity.ts). Deleted when the session ends.
   */
  sessionActivity: defineTable({
    sessionId: v.id("sessions"),
    lastActiveAt: v.number(),
  })
    .index("by_sessionId", ["sessionId"])
    .index("by_lastActiveAt", ["lastActiveAt"]),

  /**
   * A person's own library ("My Books"). The book file itself never leaves their
   * device; only the details are kept here. `hidden` rows take a book that came from
   * a past session off the shelves.
   */
  books: defineTable({
    ownerId: v.id("profiles"),
    /** Lowercase "title|author", one row per book and owner. */
    key: v.string(),
    title: v.string(),
    authorName: v.optional(v.string()),
    coverUrl: v.optional(v.string()),
    synopsis: v.optional(v.string()),
    /** Set when a file was added on some device: its name, size and format. */
    file: v.optional(
      v.object({ name: v.string(), size: v.number(), format: v.union(v.literal("epub"), v.literal("pdf")) }),
    ),
    /**
     * The book's file kept on the server, so it opens on any device. Only books put
     * on the shelf from Free books have one: a shared copy of a public-domain file.
     */
    fileStorageId: v.optional(v.id("_storage")),
    hidden: v.optional(v.boolean()),
    /** Keys it had before it was renamed, so its past sessions still find it. */
    aka: v.optional(v.array(v.string())),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_ownerId_updatedAt", ["ownerId", "updatedAt"])
    .index("by_ownerId_key", ["ownerId", "key"]),

  /**
   * How many pages of a book were read on a day, for the to-do in Aura the book is on.
   * Only for people who connected Aura; deleted after a week. See readingDays.ts.
   */
  readingDays: defineTable({
    ownerId: v.id("profiles"),
    bookId: v.id("books"),
    /** The reader's own date, such as "2027-01-02". */
    day: v.string(),
    pages: v.number(),
  })
    .index("by_bookId_day", ["bookId", "day"])
    .index("by_ownerId_day", ["ownerId", "day"])
    .index("by_day", ["day"]),

  /**
   * One stored copy of each Project Gutenberg EPUB that someone put on a shelf from
   * Free books. Every reader who adds the same book shares it, so it is kept once.
   */
  freeBookFiles: defineTable({
    gutenbergId: v.number(),
    storageId: v.id("_storage"),
    size: v.number(),
    createdAt: v.number(),
  })
    .index("by_gutenbergId", ["gutenbergId"])
    .index("by_storageId", ["storageId"]),

  /**
   * The book a session reads, cut up by the host's device (lib/roomBook.ts). All of it is
   * deleted when the book changes or the session ends. Nobody gets this list: what someone
   * in the room may see is in `roomBookWindows`.
   */
  roomBooks: defineTable({
    sessionId: v.id("sessions"),
    name: v.string(),
    size: v.number(),
    format: v.union(v.literal("pdf"), v.literal("epub")),
    /** False until every piece of an EPUB is here. */
    ready: v.boolean(),
    /** PDF: how many pages it has. */
    pageCount: v.optional(v.number()),
    /** EPUB: how many paragraphs each of its files has, in reading order. */
    sections: v.optional(v.array(v.number())),
    /** EPUB: how many pictures it has. */
    pictureCount: v.optional(v.number()),
    /** The pages (PDF) or pictures (EPUB) that are here; the host's device sends the others. */
    sent: v.array(v.number()),
    createdAt: v.number(),
  }).index("by_sessionId", ["sessionId"]),

  /** EPUB: what every piece of the book needs to look right. Holds no text of the book. */
  roomBookLooks: defineTable({
    roomBookId: v.id("roomBooks"),
    css: v.array(v.string()),
    /** Which of those stylesheets each file uses. */
    sheets: v.array(v.array(v.number())),
    /** Its contents; `block` is the first paragraph after the spot an entry opens. */
    toc: v.array(
      v.object({ label: v.string(), section: v.number(), block: v.number(), anchor: v.optional(v.string()) }),
    ),
    language: v.optional(v.string()),
  }).index("by_roomBookId", ["roomBookId"]),

  /** EPUB: a few paragraphs of the book. `block` and `word` say where it begins in its file. */
  roomBookPieces: defineTable({
    roomBookId: v.id("roomBooks"),
    index: v.number(),
    section: v.number(),
    block: v.number(),
    word: v.number(),
    html: v.string(),
    /** Its paragraphs as `findPartEnd` reads them, to work out where a part ends. */
    blocks: v.array(
      v.object({
        text: v.string(),
        heading: v.optional(v.boolean()),
        pre: v.optional(v.boolean()),
        group: v.optional(v.number()),
      }),
    ),
    pictures: v.array(v.number()),
  })
    .index("by_roomBookId_index", ["roomBookId", "index"])
    .index("by_roomBookId_section_block_word", ["roomBookId", "section", "block", "word"]),

  /** PDF: a page as a picture with its text. EPUB: a picture in it, by its number. */
  roomBookImages: defineTable({
    roomBookId: v.id("roomBooks"),
    number: v.number(),
    storageId: v.id("_storage"),
    /** PDF: the size of the page. */
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    text: v.optional(v.string()),
  }).index("by_roomBookId_number", ["roomBookId", "number"]),

  /**
   * The pieces (EPUB) or pages (PDF) the people in the room can see now: the ones around
   * the part being read. It is on its own because it changes far less often than the
   * session, which every open page reads.
   */
  roomBookWindows: defineTable({
    sessionId: v.id("sessions"),
    roomBookId: v.id("roomBooks"),
    format: v.union(v.literal("pdf"), v.literal("epub")),
    from: v.number(),
    to: v.number(),
  }).index("by_sessionId", ["sessionId"]),

  /** A host's lasting reading room. Sessions are started in a room. */
  rooms: defineTable({
    ownerId: v.id("profiles"),
    name: v.string(),
    description: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_ownerId", ["ownerId"]),

  participants: defineTable({
    sessionId: v.id("sessions"),
    userId: v.id("profiles"),
    role: v.union(v.literal("host"), v.literal("moderator"), v.literal("reader")),
    joinedAt: v.number(),
  })
    .index("by_sessionId", ["sessionId"])
    .index("by_sessionId_userId", ["sessionId", "userId"])
    .index("by_userId", ["userId"]),

  queueItems: defineTable({
    sessionId: v.id("sessions"),
    userId: v.id("profiles"),
    position: v.number(),
    status: v.union(v.literal("waiting"), v.literal("reading"), v.literal("done")),
    isSkipped: v.optional(v.boolean()),
    skipReason: v.optional(v.string()),
    joinedAt: v.number(),
    // Last time the host's Discord voice channel showed this reader (voice-linked sessions).
    inVoiceAt: v.optional(v.number()),
    // Set while a reader who was in the voice channel has left it. They keep their place
    // and what they read, but are hidden from the queue and skipped until they come back.
    awaySince: v.optional(v.number()),
    // Set when the reader pressed Leave the queue in Discord. Like awaySince, but the
    // voice channel doesn't bring them back; only joining again does.
    leftAt: v.optional(v.number()),
    // Where they joined from. The Discord queue message shows "(from website)" for the site.
    // "voice" is only on entries from when the bot added people by itself.
    joinedVia: v.optional(v.union(v.literal("website"), v.literal("discord"), v.literal("voice"))),
    // Last time this reader's session page said it was open. Only set by pages that send it;
    // in a Discord voice session, a reader who isn't in voice and whose page has gone quiet
    // is passed over like a reader who left voice, and keeps their place.
    pageSeenAt: v.optional(v.number()),
    // What they read in this session: finished turns, and paragraphs (EPUB) or pages (PDF)
    // in them. The session receipt in Discord shows these as points.
    turnsRead: v.optional(v.number()),
    paragraphsRead: v.optional(v.number()),
  })
    .index("by_sessionId_position", ["sessionId", "position"])
    .index("by_sessionId_userId", ["sessionId", "userId"])
    .index("by_userId", ["userId"]),

  /**
   * Everyone but the host in the host's Discord voice channel, as the Aura bot
   * reported them. They may join the session with that Discord account; until
   * they do, they are listed as not in the queue. Deleted when they leave the
   * channel and when the session ends.
   */
  sessionVoiceGuests: defineTable({
    sessionId: v.id("sessions"),
    discordUserId: v.string(),
    name: v.string(),
    avatarUrl: v.optional(v.string()),
    addedAt: v.number(),
  })
    .index("by_sessionId", ["sessionId"])
    .index("by_sessionId_discordUserId", ["sessionId", "discordUserId"]),

  /**
   * Upcoming Discord events about reading, found by the Aura bot in the servers
   * it is in (see discordEvents.ts). Each is shown only to its creator, to open
   * a session for it.
   */
  discordEvents: defineTable({
    guildId: v.string(),
    guildName: v.string(),
    eventId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    startsAt: v.number(),
    endsAt: v.optional(v.number()),
    creatorDiscordId: v.string(),
    interested: v.number(),
    /** Last scan that still found it upcoming. */
    seenAt: v.number(),
    /** When the creator was sent the one direct message about it (or it was decided not to). */
    offeredAt: v.optional(v.number()),
    /** The session opened for it. */
    sessionId: v.optional(v.id("sessions")),
    /** The creator hid it from their list. */
    dismissedAt: v.optional(v.number()),
  })
    .index("by_eventId", ["eventId"])
    .index("by_creatorDiscordId", ["creatorDiscordId"])
    .index("by_guildId", ["guildId"]),

  /**
   * The live queue message the Aura bot keeps in the host's Discord voice channel
   * chat, one per session. lastBoard is what the message shows, so unchanged
   * queues aren't sent again.
   */
  discordQueueBoards: defineTable({
    sessionId: v.id("sessions"),
    channelId: v.optional(v.string()),
    messageId: v.optional(v.string()),
    lastBoard: v.optional(v.string()),
    // Last time a post was tried, and why it failed, so page visits don't retry too often.
    triedAt: v.number(),
    error: v.optional(v.string()),
    // After the session ended: when the receipt went to the server's log channel.
    receiptAt: v.optional(v.number()),
    // While one update of the message runs, others wait, so a move to the bottom never leaves two messages.
    pushToken: v.optional(v.string()),
    pushingUntil: v.optional(v.number()),
  }).index("by_sessionId", ["sessionId"]),

  /**
   * Reading streaks (see lib/streaks.ts): per person and reading group, how
   * many of the group's sessions in a row they read in. lastSeq is the group's
   * session number they last read in.
   */
  readingStreaks: defineTable({
    userId: v.id("profiles"),
    group: v.string(),
    count: v.number(),
    best: v.number(),
    // Streak protection: each one covers one missed session (lib/streaks.ts).
    shields: v.optional(v.number()),
    lastSeq: v.number(),
    // What the last session they read in did to the streak, for the note shown when it ends.
    last: v.optional(
      v.object({
        sessionId: v.id("sessions"),
        shieldsUsed: v.number(),
        shieldEarned: v.boolean(),
        newBest: v.boolean(),
        // The streak that ended because more sessions were missed than shields held; 0 when none did.
        lost: v.number(),
      }),
    ),
    updatedAt: v.number(),
  }).index("by_userId_group", ["userId", "group"]),

  /** How many sessions a reading group has had where someone read, and the last one counted. */
  streakGroups: defineTable({
    group: v.string(),
    seq: v.number(),
    lastSessionId: v.id("sessions"),
    updatedAt: v.number(),
  }).index("by_group", ["group"]),

  /**
   * Book Journey Plus, the optional subscription. RevenueCat holds the truth;
   * this row is its last known answer for one profile (convex/plus.ts).
   */
  plusMemberships: defineTable({
    userId: v.id("profiles"),
    active: v.boolean(),
    // When the current period ends; missing for a membership with no end.
    expiresAt: v.optional(v.number()),
    productId: v.optional(v.string()),
    store: v.optional(v.string()),
    sandbox: v.optional(v.boolean()),
    // Last time RevenueCat was asked, so a refresh button can't flood it.
    checkedAt: v.number(),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  /** Book Journey Plus, read aloud: how much of a book someone has read aloud on their own. */
  readAloudProgress: defineTable({
    userId: v.id("profiles"),
    bookKey: v.string(),
    title: v.string(),
    words: v.number(),
    pages: v.number(),
    seconds: v.number(),
    finishedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_userId_bookKey", ["userId", "bookKey"]),

  sessionPasscodeGrants: defineTable({
    sessionId: v.id("sessions"),
    userId: v.id("profiles"),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_sessionId_userId", ["sessionId", "userId"])
    .index("by_userId", ["userId"]),

  sessionJoinRequests: defineTable({
    sessionId: v.id("sessions"),
    requesterUserId: v.id("profiles"),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
    ),
    requestedAt: v.number(),
    respondedAt: v.optional(v.number()),
    respondedBy: v.optional(v.id("profiles")),
  })
    .index("by_sessionId_requesterUserId", ["sessionId", "requesterUserId"])
    .index("by_sessionId_status_requestedAt", ["sessionId", "status", "requestedAt"])
    .index("by_requesterUserId", ["requesterUserId"]),

  pushSubscriptions: defineTable({
    userId: v.id("profiles"),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
  }).index("by_userId", ["userId"]),

  sessionWords: defineTable({
    sessionId: v.id("sessions"),
    userId: v.id("profiles"),
    word: v.string(),
    context: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_sessionId_createdAt", ["sessionId", "createdAt"])
    .index("by_sessionId_userId", ["sessionId", "userId"])
    .index("by_userId", ["userId"]),

  guestLinkRequests: defineTable({
    guestUserId: v.id("users"),
    /** The sign-in being connected; Discord when missing. */
    provider: v.optional(v.union(v.literal("discord"), v.literal("aura"))),
    tokenHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_guestUserId", ["guestUserId"]),

  feedback: defineTable({
    message: v.string(),
    name: v.optional(v.string()),
    createdAt: v.number(),
  }),
});
