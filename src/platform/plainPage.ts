import { colors } from "@centurisk97/platform/colors";

type PlainPage = {
  readonly language: string;
  readonly title: string;
  readonly body: string;
  readonly way: { readonly href: string; readonly text: string };
  // Seconds until the browser asks for the page again by itself.
  readonly refresh?: number;
};

// A page that needs nothing but itself, for when the site cannot draw one: its words in the kit's colours, a call to
// 112, and one way on.
export function plainPage({ language, title, body, way, refresh }: PlainPage): string {
  const { hero, "on-hero": onHero, signal, "on-signal": onSignal } = colors;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">${refresh === undefined ? "" : `\n<meta http-equiv="refresh" content="${refresh}">`}
<title>${title}</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 24px; padding: 32px;
    box-sizing: border-box; background: ${hero.light}; color: ${onHero.light}; font: 18px/1.5 system-ui, sans-serif; }
  h1 { margin: 0; font-size: 28px; }
  p { margin: 0; }
  a { display: block; min-height: 44px; padding: 12px 20px; border-radius: 12px; text-align: center;
    font-weight: 700; text-decoration: none; box-sizing: border-box; }
  .call { background: ${signal.light}; color: ${onSignal.light}; }
  .home { border: 2px solid ${onHero.light}; color: ${onHero.light}; }
</style>
</head>
<body>
<h1>${title}</h1>
<p>${body}</p>
<a class="call" href="tel:112">112</a>
<a class="home" href="${way.href}">${way.text}</a>
</body>
</html>
`;
}
