/** Books a visitor can open a room with in one press. Gutenberg's numbers, so the files are the free ones. */
export type StarterBook = {
  gutenbergId: number;
  title: string;
  authorName: string;
  /** Which cloth cover it wears on the home page's shelf. */
  cloth: number;
};

export const STARTER_BOOKS: readonly StarterBook[] = [
  { gutenbergId: 11, title: "Alice’s Adventures in Wonderland", authorName: "Lewis Carroll", cloth: 1 },
  { gutenbergId: 1342, title: "Pride and Prejudice", authorName: "Jane Austen", cloth: 3 },
  { gutenbergId: 84, title: "Frankenstein", authorName: "Mary Shelley", cloth: 2 },
  { gutenbergId: 1661, title: "The Adventures of Sherlock Holmes", authorName: "Arthur Conan Doyle", cloth: 0 },
  { gutenbergId: 35, title: "The Time Machine", authorName: "H. G. Wells", cloth: 4 },
];

export type RoomAccess = "public" | "passcode" | "private";

export type RoomPlan = {
  /** One of the shelf's books, or the title of a book the host opens in the room. */
  book: StarterBook | { title: string };
  access: RoomAccess;
  passcode?: string;
};

/** What opening a room asks of the server. */
export type RoomServer<RoomId, SessionId> = {
  addFreeBook: (book: StarterBook) => Promise<{ bookId: string }>;
  listRooms: () => Promise<readonly { _id: RoomId; liveSessionId: unknown }[]>;
  createRoom: (name: string) => Promise<RoomId>;
  createSession: (session: {
    roomId: RoomId;
    bookTitle: string;
    authorName?: string;
    gutenbergId?: number;
    accessType: RoomAccess;
    sessionPasscode?: string;
  }) => Promise<SessionId>;
};

/**
 * Opens a room in one go: the book goes on the host's shelves, a room of theirs that
 * isn't in use is taken (or a new one made), and the session starts in it. The book
 * comes first, so a file that can't be fetched leaves no empty session behind.
 */
export async function openRoom<RoomId, SessionId>(plan: RoomPlan, server: RoomServer<RoomId, SessionId>) {
  const free = "gutenbergId" in plan.book ? plan.book : null;
  const bookId = free ? (await server.addFreeBook(free)).bookId : undefined;

  const rooms = await server.listRooms();
  const unused = rooms.find((room) => !room.liveSessionId);
  const roomId =
    unused?._id ?? (await server.createRoom(rooms.length === 0 ? "Reading room" : `Reading room ${rooms.length + 1}`));

  const sessionId = await server.createSession({
    roomId,
    bookTitle: plan.book.title.trim(),
    authorName: free?.authorName,
    gutenbergId: free?.gutenbergId,
    accessType: plan.access,
    sessionPasscode: plan.access === "passcode" ? plan.passcode : undefined,
  });
  return { sessionId, bookId };
}
