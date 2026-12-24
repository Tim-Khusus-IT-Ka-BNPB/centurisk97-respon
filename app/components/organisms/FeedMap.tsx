import "maplibre-gl/dist/maplibre-gl.css";
import type { Marker } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { ProvinceRing } from "../../../src/domain/provinceRings";
import { movesApart, namesBeside } from "../../lib/apart";
import { boundsOf, INDONESIA, iconElement, type MapMarker } from "../../lib/deskMap";
import { hazardIcon } from "../../lib/hazardIcons";
import { SEA_TILES, seaStyle } from "../../lib/seaMap";
import { useText } from "../../lib/text";

type Spot = { readonly x: number; readonly y: number };
// A mark on the map: its width, its name's width (0 for none), and whether it is alone in its province.
type Mark = {
  readonly pin: Marker;
  readonly size: number;
  readonly name: number;
  readonly alone: boolean;
};
type Placed = MapMarker & { readonly centre: NonNullable<MapMarker["centre"]> };

// Zoomed out past this, a ring per province stands in for the points (upstream's map, row 27), and leads to them.
const RING_ZOOM = 6;
const SOURCES_MS = 5000;
const ringSize = (total: number) => 44 + Math.min(total, 20);
// A mark's own width with a little air, so that marks near one another part and each can be read and pressed.
const POINT_SIZE = 40;
const RING_GAP = 4;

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
        map = new maplibre.Map({ container: element, ...INDONESIA, attributionControl: { compact: true } });
      } catch {
        setFailed(true);
        return;
      }
      const paint = () => map.setStyle(SEA_TILES, { transformStyle: (_previous, next) => seaStyle(next) });
      paint();
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      const theme = new MutationObserver(paint);
      theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      map.once("idle", () => {
        element.dataset.ready = "true";
        // The map's sources, open at first, fold into their button once they have been read.
        window.setTimeout(() => {
          element.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
        }, SOURCES_MS);
      });
      map.once("load", () => {
        map.resize();
        const { markers: all, rings: provinces, t: text } = latest.current;
        const placed = all.filter((marker): marker is Placed => marker.centre !== null);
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
          circle.addEventListener("click", () =>
            map.easeTo({ center: [ring.point.lon, ring.point.lat], zoom: RING_ZOOM + 1.5 }),
          );
          circles.push({
            pin: new maplibre.Marker({ element: circle }).setLngLat([ring.point.lon, ring.point.lat]).addTo(map),
            size: ringSize(ring.total) + RING_GAP,
            name: 0,
            alone: false,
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
            alone: !ringed.has(marker.province),
          });
        }
        const bounds = boundsOf(placed.map((marker) => marker.centre));
        // Clear of the title's edge above, and of the list docked below on a phone.
        if (bounds !== null)
          map.fitBounds(bounds, { padding: { top: 64, right: 64, bottom: 80, left: 64 }, maxZoom: 11, duration: 0 });
        // Far out the rings and the events alone in their province, near in every event.
        const show = () => {
          const far = circles.length > 0 && map.getZoom() < RING_ZOOM;
          for (const { pin } of circles) pin.getElement().style.display = far ? "" : "none";
          for (const { pin, alone } of points) pin.getElement().style.display = far && !alone ? "none" : "";
          const shown = far ? [...circles, ...points.filter((point) => point.alone)] : points;
          const at = shown.map(({ pin }) => map.project(pin.getLngLat()));
          const size = (index: number) => (shown[index] as Mark).size;
          const moves = movesApart(at, (one, other) => (size(one) + size(other)) / 2);
          const stand = shown.map(({ pin, size: wide }, index) => {
            const [from, move] = [at[index], moves[index]] as [Spot, Spot];
            pin.setOffset([move.x, move.y]);
            return { x: from.x + move.x, y: from.y + move.y, size: wide };
          });
          const sides = namesBeside(
            stand,
            shown.map((one) => one.name),
            element.clientWidth,
          );
          for (const [index, { pin }] of shown.entries()) pin.getElement().dataset.name = sides[index] ?? "none";
        };
        map.on("zoom", show);
        show();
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
        className="size-full opacity-0 transition-opacity duration-500 data-ready:opacity-100 motion-reduce:transition-none"
      />
      {failed ? (
        <p className="absolute inset-x-0 bottom-0 p-4 pb-8 text-center text-meta text-map-text">
          {t("feed.map.failed")}
        </p>
      ) : null}
    </div>
  );
}
