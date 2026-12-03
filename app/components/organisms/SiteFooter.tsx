import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { KrisLogo } from "../atoms/KrisLogo";
import { BrandLockup } from "../molecules/BrandLockup";

const link = "inline-flex min-h-target-min items-center underline-offset-4 hover:underline";

export function SiteFooter({ width }: { readonly width: string }) {
  const t = useText();
  return (
    <footer className="bg-hero text-on-hero-muted [--focus:var(--on-hero)]">
      <div
        className={cn(
          "mx-auto flex flex-col gap-6 px-4 py-8 md:flex-row md:items-end md:justify-between md:px-6",
          width,
        )}
      >
        <div className="flex flex-col gap-4">
          <BrandLockup tone="hero" />
          <KrisLogo place="footer" />
        </div>
        <nav className="flex flex-wrap gap-x-5 text-meta">
          <Link to="/help" className={link}>
            {t("help.title")}
          </Link>
          <Link to="/about" className={link}>
            {t("nav.about")}
          </Link>
          <Link to="/privacy" className={link}>
            {t("nav.privacy")}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
