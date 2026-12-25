import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

// Said beside a theme or a language pressed that could not be kept; the page stays as it was.
export function NotKept({ failed, className }: { readonly failed: boolean; readonly className: string }) {
  const t = useText();
  return (
    <p role="status" hidden={!failed} className={cn("text-meta", className)}>
      {failed ? t("info.warn.failed") : null}
    </p>
  );
}
