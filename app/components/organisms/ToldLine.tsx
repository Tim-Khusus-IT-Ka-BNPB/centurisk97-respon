import { useHydrated } from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useRef } from "react";

// What an answer says, brought into sight: it may stand above a long card pressed at its end. It takes the focus only
// when the pressed control went with the answer. An answer that came with the page itself leaves the page as it opened.
// In a notice that is not an error the line speaks for itself (role), as the kit's own does for an error alone.
export function ToldLine({
  answer,
  role,
  children,
}: {
  readonly answer: unknown;
  readonly role?: "alert" | undefined;
  readonly children: ReactNode;
}) {
  const line = useRef<HTMLParagraphElement>(null);
  const told = useRef<unknown>(useHydrated() ? undefined : answer);
  useEffect(() => {
    if (told.current === answer) return;
    told.current = answer;
    if (document.activeElement === document.body) line.current?.focus();
    else line.current?.scrollIntoView({ block: "nearest" });
  }, [answer]);
  return (
    // While the report's message box is written in, the page scrolls to its very foot, behind that box (app.css).
    <p ref={line} role={role} tabIndex={-1} className="in-[html:has(.dock_:focus)]:scroll-mb-[6rem]">
      {children}
    </p>
  );
}
