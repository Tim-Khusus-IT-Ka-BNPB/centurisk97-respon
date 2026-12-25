import { useEffect, useRef } from "react";
import { useNavigation } from "react-router";
import { leavesPage, linkOf, startsAgain, useAway } from "../../lib/away";

// A thin line at the top while the next page is on its way, by the router or by the browser itself: the phone's app
// shows no loading sign of its own. It waits a moment first, so a quick page shows nothing. As long as the browser is on
// its way, a press that would only make it start again is held back.
export function NavProgress() {
  const { state } = useNavigation();
  const [away, leave] = useAway();
  const coming = useRef<string | null>(null);
  useEffect(() => {
    // On the window, after the page's own handlers and the router's have taken what is theirs.
    const follow = (event: Event) => {
      if (!leavesPage(event, location.href)) return;
      coming.current = linkOf(event);
      leave();
    };
    window.addEventListener("click", follow);
    window.addEventListener("submit", follow);
    return () => {
      window.removeEventListener("click", follow);
      window.removeEventListener("submit", follow);
    };
  }, [leave]);
  useEffect(() => {
    if (!away) return;
    // Before the router, which leaves a prevented press alone; the page's own handlers still take theirs.
    const hold = (event: Event) => {
      if (startsAgain(event, location.href, coming.current)) event.preventDefault();
    };
    window.addEventListener("click", hold, true);
    window.addEventListener("submit", hold, true);
    return () => {
      window.removeEventListener("click", hold, true);
      window.removeEventListener("submit", hold, true);
    };
  }, [away]);
  return state === "idle" && !away ? null : <span aria-hidden="true" className="nav-progress" />;
}
