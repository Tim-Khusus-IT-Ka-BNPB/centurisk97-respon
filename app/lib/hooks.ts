import { errorIdOf } from "@centurisk97/platform/kit";
import {
  type ChangeEvent,
  type FormEvent,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type SubmitOptions, useNavigation, useSubmit } from "react-router";
import { INTENT } from "./turnForm";
import { withFilesInMemory } from "./uploads";

// True while the form sent by the button with this name and value is on its way.
export function useBusy(value: string, name = INTENT): boolean {
  const navigation = useNavigation();
  return navigation.state !== "idle" && navigation.formData?.getAll(name).includes(value) === true;
}

// A search's one field and its button, which says it is looking only for as long as the field holds the word asked
// for: one put right meanwhile is asked for at once. A word that history brings back shows in the field, unless another
// is being typed there.
export function useSearchField(id: string, query: string) {
  const [typed, setTyped] = useState<string | null>(null);
  const { formMethod, location } = useNavigation();
  const asked = formMethod === "GET" ? new URLSearchParams(location.search).get("q") : null;
  const last = useRef(query);
  useEffect(() => {
    const box = document.getElementById(id) as HTMLInputElement;
    if (last.current !== query && document.activeElement !== box) box.value = query;
    last.current = query;
  }, [id, query]);
  return {
    looking: asked !== null && (typed ?? asked) === asked,
    onTyped: (event: ChangeEvent<HTMLInputElement>) => setTyped(event.target.value),
  };
}

// What is wrong with a field is read out as the focus comes to it. Where the focus is there already it is told by itself,
// each time anew: the same words may stand there from the try before.
export function tellError(id: string): void {
  const error = document.getElementById(errorIdOf(id));
  error?.removeAttribute("role");
  setTimeout(() => error?.setAttribute("role", "alert"), 100);
}

// Focuses a field with what is wrong with it, which stands under it, and its name, over it, in sight too; in too little
// room, the name and the field.
function focusWithError(id: string): void {
  const element = document.getElementById(id) as HTMLInputElement | null;
  const error = document.getElementById(errorIdOf(id));
  if (document.activeElement === element) tellError(id);
  element?.focus({ preventScroll: error !== null });
  if (error !== null)
    for (const one of [error, element, element?.labels?.[0]])
      one?.scrollIntoView({ block: "nearest", behavior: "instant" });
}

// A part of the page just opened comes into sight whole, and the field in it takes the focus.
export function openInSight({ currentTarget }: SyntheticEvent<HTMLDetailsElement>, fieldId?: string): void {
  if (!currentTarget.open) return;
  if (fieldId) document.getElementById(fieldId)?.focus({ preventScroll: true });
  currentTarget.scrollIntoView({ block: "nearest" });
}

// Moves focus to an element when the trigger changes after the first render. The first render
// needs nothing: the server marked the same element with autofocus.
export function useFocusOnChange(id: string | null, trigger: unknown): void {
  const last = useRef(trigger);
  useEffect(() => {
    if (last.current === trigger) return;
    last.current = trigger;
    if (id !== null) focusWithError(id);
  }, [trigger, id]);
}

// True until the given instant, then false: sending waits for a limit's retry time.
export function useWaitingUntil(untilMs: number | null): boolean {
  const [waiting, setWaiting] = useState(untilMs !== null && untilMs > Date.now());
  useEffect(() => {
    const left = untilMs === null ? 0 : untilMs - Date.now();
    setWaiting(left > 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setWaiting(false), left);
    return () => clearTimeout(timer);
  }, [untilMs]);
  return waiting;
}

const onSignalChange = (changed: () => void) => {
  addEventListener("online", changed);
  addEventListener("offline", changed);
  return () => {
    removeEventListener("online", changed);
    removeEventListener("offline", changed);
  };
};
// Whether the phone has signal; the server render and a page with no script take it that it has.
export const useOnline = () =>
  useSyncExternalStore(
    onSignalChange,
    () => navigator.onLine,
    () => true,
  );

const onResize = (changed: () => void) => {
  addEventListener("resize", changed);
  return () => removeEventListener("resize", changed);
};
// Whether the screen is as wide as Tailwind's lg, for what a narrow one never draws; the server render and a page with
// no script take it that it is not.
export const useWide = () =>
  useSyncExternalStore(
    onResize,
    () => typeof matchMedia === "function" && matchMedia("(min-width: 64rem)").matches,
    () => false,
  );

// Whether this phone keeps the one-tap page that makes a report with no signal (LR-03).
export const keepsEmergency = async (): Promise<boolean> =>
  "caches" in window && (await caches.match("/emergency").catch(() => undefined)) !== undefined;

// With no signal, true where the phone keeps the one-tap page to open instead of a page it cannot
// load; checked again each time the signal goes or comes back.
export function useOfflineEmergency(): boolean {
  const [kept, setKept] = useState(false);
  useEffect(() => {
    const check = () => void (navigator.onLine ? Promise.resolve(false) : keepsEmergency()).then(setKept);
    check();
    addEventListener("online", check);
    addEventListener("offline", check);
    return () => {
      removeEventListener("online", check);
      removeEventListener("offline", check);
    };
  }, []);
  return kept;
}

// The submit of a form with a file input: the files go as copies in memory (see uploads.ts). Pressed again while it
// is on its way, it does nothing. With no script the browser posts the form itself.
export function useSubmitInMemory(
  options: SubmitOptions = {},
  // The last hand on the copy before it goes.
  ready: (copy: FormData) => FormData | Promise<FormData> = (copy) => copy,
): (event: FormEvent<HTMLFormElement>) => void {
  const submit = useSubmit();
  const sending = useRef(false);
  return (event) => {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    const form = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    void withFilesInMemory(form)
      .catch(() => {
        // A photo the phone can no longer read goes as a broken one, and is refused on its field.
        for (const [name, value] of [...form])
          if (typeof value !== "string") form.set(name, new File(["?"], value.name, { type: value.type }));
        return form;
      })
      .then(ready)
      .then((copy) => submit(copy, { method: "post", encType: "multipart/form-data", ...options }))
      .finally(() => {
        sending.current = false;
      });
  };
}
