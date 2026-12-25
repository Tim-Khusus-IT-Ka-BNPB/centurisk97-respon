import { useEffect, useRef, useState } from "react";

// The page's one polite announcement: what stands there as the page opens is not read out, and what comes after once it
// has settled. Each line is told as it comes, though its words be those of the one before, and never again: not when
// the page is drawn anew, nor when it goes back to an earlier line.
export function ToldOnce({ line, words }: { readonly line: string; readonly words: string }) {
  const told = useRef(new Set([line]));
  const [said, say] = useState({ line, words });
  useEffect(() => {
    if (told.current.has(line)) return;
    const timer = setTimeout(() => {
      told.current.add(line);
      say({ line, words });
    }, 300);
    return () => clearTimeout(timer);
  }, [line, words]);
  return (
    <div role="status" className="sr-only">
      {said.line === line && said.words === words ? <p key={line}>{words}</p> : null}
    </div>
  );
}
