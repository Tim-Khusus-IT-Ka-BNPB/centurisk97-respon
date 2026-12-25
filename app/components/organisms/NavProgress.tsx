import { useEffect } from "react";
import { useNavigation } from "react-router";
import { leavesPage, useAway } from "../../lib/away";

// A thin line at the top while the next page is on its way, by the router or by the browser itself: the phone's app
// shows no loading sign of its own. It waits a moment first, so a quick page shows nothing.
export function NavProgress() {
  const { state } = useNavigation();
  const [away, leave] = useAway();
  useEffect(() => {
    // On the window, after the page's own handlers and the router's have taken what is theirs.
    const follow = (event: Event) => {
      if (leavesPage(event, location.href)) leave();
    };
    window.addEventListener("click", follow);
    window.addEventListener("submit", follow);
    return () => {
      window.removeEventListener("click", follow);
      window.removeEventListener("submit", follow);
    };
  }, [leave]);
  return state === "idle" && !away ? null : <span aria-hidden="true" className="nav-progress" />;
}
