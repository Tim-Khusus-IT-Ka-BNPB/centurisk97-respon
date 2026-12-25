import { Button, buttonStyles, FieldError, Icon, useHydrated } from "@centurisk97/platform/kit";
import { useEffect, useRef, useState } from "react";
import { Form, useRevalidator, useSubmit } from "react-router";
import type { Card } from "../../../../src/contract/card";
import { clockTime } from "../../../../src/copy/time";
import { cn } from "../../../lib/cn";
import { isRecentFile, type Position, photoFix, preparePhoto } from "../../../lib/device";
import type { FieldProblem } from "../../../lib/envelope";
import { problemOf, problemText } from "../../../lib/envelope";
import { tellError, useBusy } from "../../../lib/hooks";
import { useKeptFocus } from "../../../lib/keptFocus";
import { useText } from "../../../lib/text";
import { CardShell, TurnForm, useDraftView, useFocusField } from "./CardShell";
import { VIDEO_SENDING, VideoUpload } from "./VideoUpload";

type PhotosCard = Extract<Card, { kind: "photos" }>;
type Photo = PhotosCard["photos"][number];

const API_BASE = "/api";
// A reading older than this is read again before a photo goes, so the server still takes it.
const FIX_FRESH_MS = 9 * 60_000;

// A photo sent by mistake is taken back here; the one who took it still has it.
function RemovePhoto({ photo, n }: { readonly photo: Photo; readonly n: number }) {
  const t = useText();
  const { draft, turnKey } = useDraftView();
  const busy = useBusy(photo.photoId, "photoId");
  return (
    <Form method="post" replace preventScrollReset className="mt-auto flex">
      <input type="hidden" name="action" value="removePhoto" />
      <input type="hidden" name="photoId" value={photo.photoId} />
      <input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="turnKey" value={turnKey} />
      <Button
        variant="quietDanger"
        size="min"
        className="-ms-2 px-2 py-1"
        aria-label={t("card.photos.removeOf", { n })}
        busyLabel={busy ? t("card.photos.removing") : null}
      >
        {t("card.photos.remove")}
      </Button>
    </Form>
  );
}

function PhotoItem({ photo, n, draftId }: { readonly photo: Photo; readonly n: number; readonly draftId: string }) {
  const t = useText();
  const badge = photo.badge === "none" ? "circleDashed" : "mapPin";
  return (
    <li id={`photo-${n}`} tabIndex={-1} className="flex min-w-0 flex-col gap-2 rounded-control border border-line p-2">
      <img
        src={`${API_BASE}/drafts/${encodeURIComponent(draftId)}/photos/${photo.photoId}`}
        alt={t("card.photos.item", { n })}
        width={320}
        height={240}
        loading="lazy"
        className="aspect-[4/3] h-auto w-full rounded-control bg-sunken object-cover"
      />
      <p className="flex flex-wrap gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-chip border border-control px-1.5 text-meta">
          <Icon name={badge} className="size-4" />
          {t(`card.photos.badge.${photo.badge}`)}
        </span>
        {photo.far ? (
          <span className="inline-flex items-center gap-1 rounded-chip border border-control bg-warn-tint px-1.5 text-meta">
            <Icon name="triangleAlert" className="size-4 text-warn-icon" />
            {t("card.photos.badge.far")}
          </span>
        ) : null}
      </p>
      <p className="text-meta tabular-nums">
        {t("card.photos.taken", {
          time: clockTime(photo.takenAt),
          zone: photo.takenAt.zone,
          source: t(`card.photos.timeSource.${photo.timeSource}`),
        })}
      </p>
      {photo.point ? (
        <p className="text-meta text-muted tabular-nums">
          {t("card.photos.point", { lat: photo.point.lat.toFixed(5), lon: photo.point.lon.toFixed(5) })}
        </p>
      ) : null}
      <RemovePhoto photo={photo} n={n} />
    </li>
  );
}

// A photo taken back leaves the focus to the one that moves into its place, or to the count.
function PhotoList({ photos, draftId }: { readonly photos: readonly Photo[]; readonly draftId: string }) {
  const keepFocus = useKeptFocus(
    (gone) =>
      document.getElementById((gone.closest("li") as HTMLLIElement).id) ?? document.getElementById("photo-count"),
  );
  if (photos.length === 0) return null;
  return (
    <ul onFocus={keepFocus} className="grid gap-3 @tiles:grid-cols-2">
      {photos.map((photo, index) => (
        <PhotoItem key={photo.photoId} photo={photo} n={index + 1} draftId={draftId} />
      ))}
    </ul>
  );
}

type Preparing = { readonly kind: "idle" | "preparing" } | { readonly kind: "refused"; readonly copyKey: string };

// The photo form. With no script it is a camera input and "Kirim foto"; with script the photo
// goes as soon as it is taken, shrunk, with the phone's reading and zone.
function PhotoForm({
  card,
  preparing,
  setPreparing,
}: {
  readonly card: PhotosCard;
  readonly preparing: Preparing;
  readonly setPreparing: (next: Preparing) => void;
}) {
  const t = useText();
  const hydrated = useHydrated();
  const submit = useSubmit();
  const { draft, turnKey, envelope } = useDraftView();
  const sending = useBusy("photo", "action");
  const part = useRef<HTMLFormElement>(null);
  const kept = useRef(card.photos.length);
  const fix = useRef<Position | null>(null);
  const full = card.photos.length >= card.max;
  useEffect(() => {
    if (!hydrated || full) return;
    photoFix().then((read) => {
      fix.current = read;
    });
  }, [hydrated, full]);
  const serverProblem = problemOf(envelope, "photo");
  const problem: FieldProblem | null =
    preparing.kind === "refused" ? { copyKey: preparing.copyKey, params: {} } : serverProblem;
  const refused = problem?.copyKey ?? null;
  // Each photo is drawn over the count and pushes it down: the new one, its count and the camera stay in sight, and so
  // does what is wrong with one. "Kirim lagi" is gone once its photo is in, and the count takes the focus from it.
  useEffect(() => {
    const more = card.photos.length > kept.current;
    kept.current = card.photos.length;
    if (more || refused) part.current?.scrollIntoView({ block: "nearest" });
    if (more && document.activeElement === document.body)
      document.getElementById("photo-count")?.focus({ preventScroll: true });
  }, [card.photos.length, refused]);
  // One this phone refuses itself is told without the focus, which may be in the message box by then.
  useEffect(() => {
    if (preparing.kind === "refused") tellError("photo");
  }, [preparing]);

  const send = async (file: File) => {
    if (!isRecentFile(file, Date.now())) {
      setPreparing({ kind: "refused", copyKey: "fieldError.photo.notRecent" });
      return;
    }
    setPreparing({ kind: "preparing" });
    const bytes = await preparePhoto(file);
    if (bytes === null) {
      setPreparing({ kind: "refused", copyKey: "fieldError.photo.unreadable" });
      return;
    }
    if (fix.current === null || Date.now() - fix.current.readAt > FIX_FRESH_MS) fix.current = await photoFix();
    const form = new FormData();
    form.set("action", "photo");
    form.set("revision", String(draft.revision));
    form.set("turnKey", turnKey);
    form.set("photo", new File([new Uint8Array(bytes)], "foto.jpg", { type: "image/jpeg" }));
    const reading = fix.current;
    for (const [name, value] of Object.entries({
      lat: reading?.lat,
      lon: reading?.lon,
      accuracy: reading?.accuracy,
      readAt: reading?.readAt,
      offset: -new Date().getTimezoneOffset(),
      // The phone's own zone: a fake location app moves the point, not the clock (D11).
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }))
      form.set(name, value === undefined ? "" : String(value));
    setPreparing({ kind: "idle" });
    submit(form, { method: "post", encType: "multipart/form-data", replace: true, preventScrollReset: true });
  };

  const busy = preparing.kind === "preparing" || sending;
  return (
    <Form
      ref={part}
      method="post"
      encType="multipart/form-data"
      replace
      preventScrollReset
      className="group flex min-w-0 flex-col gap-2"
    >
      <input type="hidden" name="action" value="photo" />
      <input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="turnKey" value={turnKey} />
      <p id="photo-count" tabIndex={-1} aria-live="polite" className="font-semibold tabular-nums">
        {t("card.photos.count", { count: card.photos.length, max: card.max })}
      </p>
      {full ? (
        <p className="text-meta">{t("card.photos.full", { max: card.max })}</p>
      ) : (
        <>
          <label
            htmlFor="photo"
            aria-disabled={busy ? true : undefined}
            className={buttonStyles({
              variant: "accent",
              size: "main",
              // The field itself is out of sight once the page runs script, so its button wears the ring.
              className:
                "cursor-pointer @actions:self-start @actions:px-6 group-has-[#photo:focus-visible]:outline-2 group-has-[#photo:focus-visible]:outline-offset-2 group-has-[#photo:focus-visible]:outline-focus",
            })}
          >
            <Icon name="camera" />
            {busy ? t("card.photos.sending") : t("card.photos.take")}
          </label>
          <input
            id="photo"
            name="photo"
            type="file"
            accept="image/jpeg"
            capture="environment"
            required
            // With no script the page comes anew, and opens at what is wrong with its photo.
            autoFocus={serverProblem !== null}
            aria-disabled={busy ? true : undefined}
            onClick={(event) => busy && event.preventDefault()}
            onFocus={() => part.current?.scrollIntoView({ block: "nearest" })}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "photo-error" : undefined}
            className={hydrated ? "sr-only" : "text-body"}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (hydrated && file) void send(file);
            }}
          />
          {hydrated ? null : (
            <Button variant="secondary" className="@actions:self-start">
              {t("card.photos.submit")}
            </Button>
          )}
        </>
      )}
      <FieldError id="photo" error={problemText(t, problem)} />
    </Form>
  );
}

export function PhotosCardView({ card }: { readonly card: PhotosCard }) {
  const t = useText();
  const { draft, hold } = useDraftView();
  const hydrated = useHydrated();
  const [preparing, setPreparing] = useState<Preparing>({ kind: "idle" });
  const [filming, setFilming] = useState(false);
  const { revalidate } = useRevalidator();
  const busy = preparing.kind === "preparing";
  const held = busy || filming;
  useEffect(() => {
    if (!held || !hold) return;
    hold(true);
    return () => hold(false);
  }, [held, hold]);
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={card.promptKey && t(card.promptKey, card.params)}
      focusId={useFocusField(["photo"])}
      // Gone on before the phone has given its place, the photo would come too late for its card.
      busy={busy}
    >
      <PhotoList photos={card.photos} draftId={draft.draftId} />
      <PhotoForm card={card} preparing={preparing} setPreparing={setPreparing} />
      {hydrated ? (
        <VideoUpload
          base={`/drafts/${encodeURIComponent(draft.draftId)}/videos`}
          resumeKey={draft.draftId}
          onSending={setFilming}
          // The way on is "Lanjut" once one is in, as with a photo.
          onChange={() => void revalidate()}
        />
      ) : null}
      {/* A video is taken at this step alone: gone on without it, it would be lost. The press shows what it waits for. */}
      <TurnForm
        className="flex flex-col"
        onSubmit={(event) => {
          if (!filming) return;
          event.preventDefault();
          document.getElementById(VIDEO_SENDING)?.focus();
        }}
      >
        {card.options.map((option) => (
          <Button
            key={option.id}
            name="optionIds"
            value={option.id}
            size="main"
            variant={option.id === "continue" ? "accent" : "secondary"}
            aria-disabled={filming ? true : undefined}
            className={cn(filming && "opacity-60")}
          >
            {t(option.labelKey)}
          </Button>
        ))}
      </TurnForm>
    </CardShell>
  );
}
