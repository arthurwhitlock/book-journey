/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auraShelf from "../auraShelf.js";
import type * as auth from "../auth.js";
import type * as bookImport from "../bookImport.js";
import type * as books from "../books.js";
import type * as crons from "../crons.js";
import type * as discordBoard from "../discordBoard.js";
import type * as discordEvents from "../discordEvents.js";
import type * as discordHost from "../discordHost.js";
import type * as discordQueue from "../discordQueue.js";
import type * as discordWebhook from "../discordWebhook.js";
import type * as feedback from "../feedback.js";
import type * as freeBookFiles from "../freeBookFiles.js";
import type * as freeBooksAction from "../freeBooksAction.js";
import type * as guestLink from "../guestLink.js";
import type * as http from "../http.js";
import type * as lib_auraBot from "../lib/auraBot.js";
import type * as lib_authProfile from "../lib/authProfile.js";
import type * as lib_idleTime from "../lib/idleTime.js";
import type * as lib_passage from "../lib/passage.js";
import type * as lib_passcodeAccess from "../lib/passcodeAccess.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_plus from "../lib/plus.js";
import type * as lib_queueBoard from "../lib/queueBoard.js";
import type * as lib_readingParts from "../lib/readingParts.js";
import type * as lib_roomBook from "../lib/roomBook.js";
import type * as lib_sessionActivity from "../lib/sessionActivity.js";
import type * as lib_sessionInvite from "../lib/sessionInvite.js";
import type * as lib_sessionLook from "../lib/sessionLook.js";
import type * as lib_sharedBook from "../lib/sharedBook.js";
import type * as lib_streaks from "../lib/streaks.js";
import type * as lib_turnOrder from "../lib/turnOrder.js";
import type * as lib_turns from "../lib/turns.js";
import type * as lib_voiceGuests from "../lib/voiceGuests.js";
import type * as plus from "../plus.js";
import type * as pushNotificationsAction from "../pushNotificationsAction.js";
import type * as pushSubscriptions from "../pushSubscriptions.js";
import type * as queue from "../queue.js";
import type * as readAloud from "../readAloud.js";
import type * as reading from "../reading.js";
import type * as readingDays from "../readingDays.js";
import type * as roomBook from "../roomBook.js";
import type * as rooms from "../rooms.js";
import type * as sessionWords from "../sessionWords.js";
import type * as sessions from "../sessions.js";
import type * as streaks from "../streaks.js";
import type * as users from "../users.js";
import type * as voiceRoom from "../voiceRoom.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auraShelf: typeof auraShelf;
  auth: typeof auth;
  bookImport: typeof bookImport;
  books: typeof books;
  crons: typeof crons;
  discordBoard: typeof discordBoard;
  discordEvents: typeof discordEvents;
  discordHost: typeof discordHost;
  discordQueue: typeof discordQueue;
  discordWebhook: typeof discordWebhook;
  feedback: typeof feedback;
  freeBookFiles: typeof freeBookFiles;
  freeBooksAction: typeof freeBooksAction;
  guestLink: typeof guestLink;
  http: typeof http;
  "lib/auraBot": typeof lib_auraBot;
  "lib/authProfile": typeof lib_authProfile;
  "lib/idleTime": typeof lib_idleTime;
  "lib/passage": typeof lib_passage;
  "lib/passcodeAccess": typeof lib_passcodeAccess;
  "lib/permissions": typeof lib_permissions;
  "lib/plus": typeof lib_plus;
  "lib/queueBoard": typeof lib_queueBoard;
  "lib/readingParts": typeof lib_readingParts;
  "lib/roomBook": typeof lib_roomBook;
  "lib/sessionActivity": typeof lib_sessionActivity;
  "lib/sessionInvite": typeof lib_sessionInvite;
  "lib/sessionLook": typeof lib_sessionLook;
  "lib/sharedBook": typeof lib_sharedBook;
  "lib/streaks": typeof lib_streaks;
  "lib/turnOrder": typeof lib_turnOrder;
  "lib/turns": typeof lib_turns;
  "lib/voiceGuests": typeof lib_voiceGuests;
  plus: typeof plus;
  pushNotificationsAction: typeof pushNotificationsAction;
  pushSubscriptions: typeof pushSubscriptions;
  queue: typeof queue;
  readAloud: typeof readAloud;
  reading: typeof reading;
  readingDays: typeof readingDays;
  roomBook: typeof roomBook;
  rooms: typeof rooms;
  sessionWords: typeof sessionWords;
  sessions: typeof sessions;
  streaks: typeof streaks;
  users: typeof users;
  voiceRoom: typeof voiceRoom;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
