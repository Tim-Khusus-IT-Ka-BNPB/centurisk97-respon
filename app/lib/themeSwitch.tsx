import { type ComponentProps, useCallback, useEffect, useState } from "react";
import { useLocation, useRouteLoaderData } from "react-router";
import { backHere } from "./help";
import { pickTheme, readAnew, usePicked } from "./picked";
import { useText } from "./text";
import { drawnTheme, nextTheme, type Theme } from "./theme";

// The theme in use, a switch still on its way included, so the page changes at the press.
export function useTheme(): Theme {
  const { theme } = usePicked();
  const loaded = useRouteLoaderData("root") as { readonly theme?: Theme } | undefined;
  return theme ?? loaded?.theme ?? drawnTheme();
}

// The iPhone app's own tab bar reads its names and its theme from the page at a new address, and when the page says
// "toggle". A theme or a language picked in place changes no address, so once the page is in it, it says so.
export function useToldShell(theme: Theme, language: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of either is told.
  useEffect(() => void document.dispatchEvent(new Event("toggle")), [theme, language]);
}

// What the kit's theme switch needs from this app: the theme a press brings and its spoken name, the page to
// come back to, and a form that posts without leaving the page; and whether the last press could not be kept, for
// NotKept beside it. In the Lainnya sheet the switch is a row named Tema, with the theme in use under it.
export function useThemeSwitch(asRow = false) {
  const t = useText();
  const back = backHere(useLocation());
  const [failed, setFailed] = useState(false);
  const current = useTheme();
  const next = nextTheme(current);
  // One form piece for as long as the switch is drawn, so its button keeps the focus.
  const form = useCallback(
    (props: ComponentProps<"form">) => (
      <form
        {...props}
        onSubmit={async (event) => {
          event.preventDefault();
          const { value } = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
          setFailed(false);
          const kept = await pickTheme(value as Theme);
          setFailed(!kept);
          // Read anew, the page's kept copy is in this theme too. The page itself is already.
          if (kept) await readAnew(back);
        }}
      />
    ),
    [back],
  );
  return {
    form,
    action: "/theme",
    back,
    next,
    label: t(`theme.${next}`),
    failed,
    ...(asRow && { row: { title: t("nav.theme"), current: t(`theme.current.${current}`) } }),
  };
}
