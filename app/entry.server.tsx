import { renderToReadableStream } from "react-dom/server";
import type { AppLoadContext, EntryContext } from "react-router";
import { ServerRouter } from "react-router";

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  { nonce }: AppLoadContext,
) {
  let failed: { readonly error: unknown } | null = null;
  const body = await renderToReadableStream(<ServerRouter context={routerContext} url={request.url} nonce={nonce} />, {
    nonce,
    signal: request.signal,
    onError(error: unknown) {
      // Kept, and given to React Router once the page is whole.
      if (!(error instanceof Error && error.name === "AbortError")) failed ??= { error };
    },
  });
  // Wait for the whole document: a phone with no script must get the complete first question.
  await body.allReady;
  if (failed) throw (failed as { readonly error: unknown }).error;
  responseHeaders.set("Content-Type", "text/html; charset=utf-8");
  return new Response(body, { headers: responseHeaders, status: responseStatusCode });
}
