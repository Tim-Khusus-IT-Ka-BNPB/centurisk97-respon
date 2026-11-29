import { useText } from "../../lib/text";

// BNPB's KRIS mark (Kolaborasi, Responsif, Integratif, Sinkronisasi), as centuredu97 shows it. The
// plate is white in both themes so its navy reads on the footer's; a contrast theme would repaint
// the plate with its own background, so it opts out.
export function KrisLogo() {
  const t = useText();
  return (
    <span className="inline-flex shrink-0 self-start rounded-chip bg-logo-plate p-1.5 forced-color-adjust-none">
      <img
        src="/kris-logo.webp"
        width={400}
        height={93}
        alt={t("app.krisLogo")}
        loading="lazy"
        decoding="async"
        className="h-auto w-40 max-w-none sm:w-48"
      />
    </span>
  );
}
