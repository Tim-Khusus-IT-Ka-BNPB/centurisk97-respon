import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, LngLatBoundsLike, Marker } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { ProvinceRing } from "../../../src/domain/provinceRings";
import { movesApart, namesBeside } from "../../lib/apart";
import { boundsOf, INDONESIA, iconElement, type MapMarker } from "../../lib/deskMap";
import { hazardIcon } from "../../lib/hazardIcons";
import { SEA_TILES, seaStyle, TAKEN, type Taken, takenBy } from "../../lib/seaMap";
import { useText } from "../../lib/text";

// A mark on the map: its width, its name's width (0 for none), and its province.
type Mark = {
  readonly pin: Marker;
  readonly size: number;
  readonly name: number;
  readonly province: string;
};
type Placed = MapMarker & { readonly centre: NonNullable<MapMarker["centre"]> };

// Zoomed out past this, a ring per province stands in for the points (upstream's map, row 27), and opens to them.
const RING_ZOOM = 6;
// Clear of the title above, and on a phone of the list docked below and of the sources, open over it at first.
// A map as low as on a phone on its side has no such room: there the country comes first.
const LOW = 220;
const fitIn = ({ clientHeight }: HTMLElement) => ({
  padding: { ...(clientHeight < LOW ? { top: 28, bottom: 40 } : { top: 52, bottom: 96 }), right: 64, left: 64 },
  maxZoom: 11,
});
const SOURCES_MS = 5000;
const ringSize = (total: number) => 44 + Math.min(total, 20);
// A mark's own width with a little air, so that marks near one another part and each can be read and pressed.
const POINT_SIZE = 40;
const RING_GAP = 4;
// The two zoom buttons in the map's corner, each with its air, under which no name lies.
const ZOOM_SIZE = 56;
const ZOOM_AT = [28, 72];

// The feed on a map, drawn in the browser only, on the navy of its stage: the list beside it works with no
// script, and until it is drawn the nation's quiet map lies under it. Each marker stands at its village's centre
// and leads to its entry, named where the map has room for it, and the entry pointed at stands out; zoomed out, a
// ring for each province of more than one.
export function FeedMap({
  markers,
  rings = [],
  pointed = null,
}: {
  readonly markers: readonly MapMarker[];
  readonly rings?: readonly ProvinceRing[];
  // The anchor of the entry the reader points at.
  readonly pointed?: string | null;
}) {
  const t = useText();
  const container = useRef<HTMLElement>(null);
  const latest = useRef({ markers, rings, t });
  latest.current = { markers, rings, t };
  // A browser with no WebGL2 cannot draw it, nor one that cannot fetch its code: the list beside it still
  // holds every entry.
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let closed = false;
    let remove = () => {};
    const drawn = import("maplibre-gl").then((maplibre) => {
      if (closed) return;
      maplibre.setWorkerUrl(workerUrl);
      const element = container.current as HTMLElement;
      let map: InstanceType<typeof maplibre.Map>;
      try {
        const { t: text } = latest.current;
        map = new maplibre.Map({
          container: element,
          ...INDONESIA,
          attributionControl: { compact: true },
          // The names of its parts, which it says in English by itself.
          locale: {
            "Map.Title": text("feed.map.label"),
            "NavigationControl.ZoomIn": text("feed.map.zoomIn"),
            "NavigationControl.ZoomOut": text("feed.map.zoomOut"),
            "AttributionControl.ToggleAttribution": text("help.education.sources"),
          },
        });
      } catch {
        setFailed(true);
        return;
      }
      let taken: Taken[] = [];
      const paint = () => map.setStyle(SEA_TILES, { transformStyle: (_previous, next) => seaStyle(next, taken) });
      paint();
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      const theme = new MutationObserver(paint);
      theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      map.once("idle", () => {
        element.dataset.ready = "true";
        // The map's sources, open at first, fold into their button once they have been read, or at a press on the map.
        const fold = () =>
          element.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
        window.setTimeout(fold, SOURCES_MS);
        element.addEventListener("pointerdown", ({ target }) => {
          if (!(target as Element).closest(".maplibregl-ctrl-attrib")) fold();
        });
      });
      map.once("load", () => {
        map.resize();
        const { markers: all, rings: provinces, t: text } = latest.current;
        const placed = all.filter((marker): marker is Placed => marker.centre !== null);
        // The provinces whose events a ring still stands for: pressed, it gives way to them at any zoom.
        const ringed = new Set(provinces.map((ring) => ring.provinceName));
        const circles: Mark[] = [];
        const points: Mark[] = [];
        for (const ring of provinces) {
          const circle = document.createElement("button");
          circle.type = "button";
          circle.className = "feed-ring";
          circle.setAttribute(
            "aria-label",
            text("feed.map.ring", {
              province: ring.provinceName,
              total: ring.total,
              parts: ring.slices
                .map((one) => `${one.count} ${text(hazardKey(one.hazardType)).toLowerCase()}`)
                .join(", "),
            }),
          );
          circle.style.width = circle.style.height = `${ringSize(ring.total)}px`;
          circle.textContent = String(ring.total);
          circle.addEventListener("click", () => {
            ringed.delete(ring.provinceName);
            show();
            const own = placed.filter((marker) => marker.province === ring.provinceName);
            map.fitBounds(boundsOf(own.map((marker) => marker.centre)) as LngLatBoundsLike, fitIn(element));
            // The ring that was pressed is gone, and the keyboard goes on from its first event.
            points
              .find((point) => point.province === ring.provinceName)
              ?.pin.getElement()
              .focus({ preventScroll: true });
          });
          circles.push({
            pin: new maplibre.Marker({ element: circle }).setLngLat([ring.point.lon, ring.point.lat]).addTo(map),
            size: ringSize(ring.total) + RING_GAP,
            name: 0,
            province: ring.provinceName,
          });
        }
        for (const marker of placed) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "feed-mark";
          button.dataset.anchor = marker.anchor;
          button.setAttribute("aria-label", marker.label);
          const disc = document.createElement("span");
          disc.className = `feed-disc feed-disc-${marker.group}`;
          disc.appendChild(iconElement(hazardIcon(marker.hazardType)));
          button.appendChild(disc);
          // The button's own words say the village already.
          const name = document.createElement("span");
          name.className = "feed-name";
          name.ariaHidden = "true";
          name.textContent = marker.village;
          button.appendChild(name);
          button.addEventListener("click", () => {
            const card = document.getElementById(marker.anchor);
            card?.scrollIntoView({ behavior: "smooth", block: "center" });
            // It stands out from those beside it until the reader goes on.
            card?.setAttribute("data-found", "");
            card?.addEventListener("blur", () => card.removeAttribute("data-found"), { once: true });
            card?.focus({ preventScroll: true });
          });
          const pin = new maplibre.Marker({ element: button })
            .setLngLat([marker.centre.lon, marker.centre.lat])
            .addTo(map);
          // Two events of one village are named once.
          const { lat, lon } = marker.centre;
          const named = placed.find(({ centre }) => centre.lat === lat && centre.lon === lon) === marker;
          points.push({
            pin,
            size: POINT_SIZE,
            name: named ? name.offsetWidth : 0,
            province: marker.province,
          });
        }
        const bounds = boundsOf(placed.map((marker) => marker.centre));
        if (bounds !== null) map.fitBounds(bounds, { ...fitIn(element), duration: 0 });
        // Far out the rings and the events alone in their province, near in every event.
        const show = () => {
          const far = map.getZoom() < RING_ZOOM;
          const stands = ({ province }: Mark) => far && ringed.has(province);
          for (const circle of circles) circle.pin.getElement().style.display = stands(circle) ? "" : "none";
          for (const point of points) point.pin.getElement().style.display = stands(point) ? "none" : "";
          const shown = [...circles.filter(stands), ...points.filter((point) => !stands(point))];
          const at = shown.map(({ pin, size }) => {
            const { x, y } = map.project(pin.getLngLat());
            return { x, y, size };
          });
          const stand = movesApart(at).map((move, index) => {
            const { pin } = shown[index] as Mark;
            const { x, y, size } = at[index] as (typeof at)[number];
            pin.setOffset([move.x, move.y]);
            return { x: x + move.x, y: y + move.y, size };
          });
          const room = element.clientWidth;
          const zooms = ZOOM_AT.map((y) => ({ x: room - ZOOM_SIZE / 2, y, size: ZOOM_SIZE }));
          const sides = namesBeside(
            [...stand, ...zooms],
            [...shown.map((one) => one.name), ...zooms.map(() => 0)],
            room,
          );
          for (const [index, { pin }] of shown.entries()) pin.getElement().dataset.name = sides[index] ?? "none";
        };
        // The map's own names keep clear of the marks as they stand once the map is still.
        const clear = () => {
          taken = points
            .concat(circles)
            .map(({ pin }) => pin)
            .filter((pin) => pin.getElement().style.display !== "none")
            .map((pin) => {
              const { textContent, dataset } = pin.getElement();
              const { lng, lat } = pin.getLngLat();
              return { lng, lat, offset: pin.getOffset(), name: textContent, side: dataset.name };
            });
          map.getSource<GeoJSONSource>(TAKEN)?.setData(takenBy(taken));
        };
        map.on("zoom", show);
        map.on("moveend", clear);
        show();
        clear();
      });
      remove = () => {
        theme.disconnect();
        map.remove();
      };
    });
    drawn.catch(() => setFailed(true));
    return () => {
      closed = true;
      remove();
    };
  }, []);
  useEffect(() => {
    const element = container.current as HTMLElement;
    for (const mark of element.querySelectorAll<HTMLElement>("[data-anchor]"))
      mark.toggleAttribute("data-pointed", mark.dataset.anchor === pointed);
  }, [pointed]);
  return (
    <div className="feed-map absolute inset-0">
      <section
        ref={container}
        aria-label={t("feed.map.label")}
        // Until it is drawn there is nothing on it to press, by finger, by key or by voice.
        className="invisible size-full opacity-0 transition-opacity duration-500 data-ready:visible data-ready:opacity-100 motion-reduce:transition-none"
      />
      {failed ? (
        <p className="absolute inset-x-0 bottom-0 p-4 pb-8 text-center text-meta text-map-text">
          {t("feed.map.failed")}
        </p>
      ) : null}
    </div>
  );
}
