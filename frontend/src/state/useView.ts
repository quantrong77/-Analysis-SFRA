/** Screen shown, kept in the address so Back, Forward, reload and bookmarks work. */
import { useCallback, useEffect, useState } from "react";
import { hashOf, viewOfHash, type View } from "../navigation";

export function useView() {
  const [view, show] = useState<View>(() => viewOfHash(window.location.hash) ?? "overview");

  // Back, Forward, or an address typed by hand; one that is not ours leaves the screen as it is
  useEffect(() => {
    const follow = () => {
      const v = viewOfHash(window.location.hash);
      if (v) show(v);
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  const setView = useCallback((v: View) => {
    if (viewOfHash(window.location.hash) !== v) window.history.pushState(null, "", hashOf(v));
    show(v);
  }, []);

  /** Another screen instead of one that cannot be shown: Back does not return to it */
  const replaceView = useCallback((v: View) => {
    window.history.replaceState(null, "", hashOf(v));
    show(v);
  }, []);

  return { view, setView, replaceView };
}
