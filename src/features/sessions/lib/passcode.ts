/** Letters and digits that can't be mistaken for one another when read out. */
const PASSCODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function buildRandomPasscode(length = 6) {
  let result = "";
  for (let index = 0; index < length; index += 1) {
    result += PASSCODE_CHARS[Math.floor(Math.random() * PASSCODE_CHARS.length)];
  }
  return result;
}
