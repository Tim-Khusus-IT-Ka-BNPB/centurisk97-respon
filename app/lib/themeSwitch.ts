import { useFetcher, useLocation, useRouteLoaderData } from "react-router";
import { backHere } from "./help";
import { useText } from "./text";
import { drawnTheme, nextTheme, type Theme } from "./theme";

// What the kit's theme switch needs from this app: the theme a press brings and its spoken name, the page to
// come back to, and a form that posts without leaving the page. While the choice is on its way the switch already
// shows it. In the Lainnya sheet the switch is a row named Tema, with the theme in use under it.
export function useThemeSwitch(asRow = false) {
  const t = useText();
  const fetcher = useFetcher();
  const back = backHere(useLocation());
  const loaded = useRouteLoaderData("root") as { readonly theme?: Theme } | undefined;
  const current = (fetcher.formData?.get("theme") as Theme | undefined) ?? loaded?.theme ?? drawnTheme();
  const next = nextTheme(current);
  return {
    form: fetcher.Form,
    action: "/theme",
    back,
    next,
    label: t(`theme.${next}`),
    ...(asRow && { row: { title: t("nav.theme"), current: t(`theme.current.${current}`) } }),
  };
}
