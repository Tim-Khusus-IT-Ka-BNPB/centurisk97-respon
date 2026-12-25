import { createRoute, z } from "@hono/zod-openapi";
import { photoIdSchema } from "../../contract/common";
import { draftBodySchema } from "../../contract/draft";
import { addPhoto, readPhoto, removePhoto } from "../../services/photos";
import { refuse } from "../envelope";
import { type Api, addRoute, jsonBody, jsonResponse, refusal } from "../route";
import { answered, deviceFix, isSet, jpegFile, jpegSent, optionalBox, photoForm, requestHash } from "./shared";

const params = z.object({ draftId: z.string().max(64) });

const photoParams = params.extend({ photoId: photoIdSchema });

const removeBody = z.object({ revision: z.number().int().nonnegative(), turnKey: z.uuid() });

const uploadBody = photoForm.extend({
  revision: z.coerce.number().int().nonnegative(),
  turnKey: z.uuid(),
  offset: optionalBox(z.coerce.number().int().min(-840).max(840)),
  // The phone's own time zone, as its browser names it ("Asia/Jakarta").
  zone: optionalBox(z.string().max(60)),
});

export function addPhotoRoutes(api: Api): void {
  addRoute(
    api,
    "reporter",
    createRoute({
      method: "post",
      path: "/drafts/{draftId}/photos",
      request: {
        params,
        body: { content: { "multipart/form-data": { schema: uploadBody } }, required: true },
      },
      responses: {
        200: jsonResponse("The photo is kept; the draft with it", draftBodySchema),
        409: refusal(
          "The draft changed, or the turn key was used for another photo; the envelope holds the current draft",
        ),
        410: refusal("Expired, to its owner"),
        422: refusal("The photo is refused, on field photo"),
        429: refusal("A limit is reached"),
      },
    }),
    async (c) => {
      const form = c.req.valid("form");
      const bytes = new Uint8Array(await form.photo.arrayBuffer());
      const { photo: _file, ...rest } = form;
      // The file's own fingerprint stands in for it, so a retry of the same photo replays.
      const fingerprint = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].join(",");
      const answer = await addPhoto(
        c.env,
        c.var.principal,
        c.var.address,
        c.req.valid("param").draftId,
        {
          revision: form.revision,
          turnKey: form.turnKey,
          bytes,
          device: deviceFix(form),
          offsetMinutes: isSet(form.offset) ? form.offset : null,
          phoneZone: isSet(form.zone) ? form.zone : null,
          // The edge's reading of the network's country; absent where no edge stands in front.
          country: c.req.header("x-client-country") ?? null,
        },
        await requestHash({ ...rest, fingerprint }),
      );
      return answered(c, answer);
    },
  );

  addRoute(
    api,
    "reporter",
    createRoute({
      method: "delete",
      path: "/drafts/{draftId}/photos/{photoId}",
      request: { params: photoParams, body: jsonBody(removeBody) },
      responses: {
        200: jsonResponse("The photo is gone; the draft without it", draftBodySchema),
        404: refusal("No such photo for this reporter"),
        409: refusal(
          "The draft changed, or the turn key was used for something else; the envelope holds the current draft",
        ),
        410: refusal("Expired, to its owner"),
        422: refusal("Not in the photo step"),
        429: refusal("A limit is reached"),
      },
    }),
    async (c) => {
      const { draftId, photoId } = c.req.valid("param");
      const body = c.req.valid("json");
      const hash = await requestHash({ ...body, removed: photoId });
      return answered(c, await removePhoto(c.env, c.var.principal, c.var.address, draftId, photoId, body, hash));
    },
  );

  // Public, so a file that is not the caller's answers 404 whoever asks, signed out included (AC-09);
  // the service checks the owner.
  addRoute(
    api,
    "public",
    createRoute({
      method: "get",
      path: "/drafts/{draftId}/photos/{photoId}",
      request: { params: photoParams },
      responses: {
        200: jpegFile("The photo, metadata stripped"),
        404: refusal("No such photo for this reporter"),
      },
    }),
    async (c) => {
      const { draftId, photoId } = c.req.valid("param");
      const file = await readPhoto(c.env, c.var.principal, draftId, photoId);
      if (file.kind === "notFound") return refuse(c, 404, "draft.notFound");
      return jpegSent(c, file.bytes);
    },
  );
}
