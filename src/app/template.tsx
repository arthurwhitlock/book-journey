/**
 * Wraps every page, and is made anew on each move between pages, so the new
 * page fades in. The fade is opacity only, and it ends with no style left on
 * the wrapper, so fixed panels and full-screen views inside sit as before.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="bj-route-in">{children}</div>;
}
