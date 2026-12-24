import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { hazardKey } from "../../../src/copy/hazardKey";
import type { ProvinceRing } from "../../../src/domain/provinceRings";
import { movesApart } from "../../lib/apart";
import { boundsOf, INDONESIA, iconElement, type MapMarker } from "../../lib/deskMap";
import { hazardIcon } from "../../lib/hazardIcons";
import { SEA_TILES, seaStyle } from "../../lib/seaMap";
import { useText } from "../../lib/text";

type Placed = MapMarker & { readonly centre: NonNullable<MapMarker["centre"]> };

// Zoomed out past this, a ring per province stands in for the points (upstream's map, row 27), and leads to them.
const RING_ZOOM = 6;
const SOURCES_MS = 5000;
// Marks near one another part so that each can be read and pressed: rings clear of each other, points so that each
// shows its picture.
const RING_GAP = 4;
const POINT_SPACE = 26;
const ringSize = (total: number) => 44 + Math.min(total, 20);

// The feed on a map, drawn in the browser only, on the navy of its stage: the list beside it works with no
// script, and until it is drawn the nation's quiet map lies under it. Each marker stands at its village's centre
// and leads to its entry, and the entry pointed at stands out; zoomed out, a ring per province.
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
        const points: InstanceType<typeof maplibre.Marker>[] = [];
        const circles: InstanceType<typeof maplibre.Marker>[] = [];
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
          circles.push(new maplibre.Marker({ element: circle }).setLngLat([ring.point.lon, ring.point.lat]).addTo(map));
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
          button.addEventListener("click", () => {
            const card = document.getElementById(marker.anchor);
            card?.scrollIntoView({ behavior: "smooth", block: "center" });
            card?.focus({ preventScroll: true });
          });
          points.push(
            new maplibre.Marker({ element: button }).setLngLat([marker.centre.lon, marker.centre.lat]).addTo(map),
          );
        }
        const bounds = boundsOf(placed.map((marker) => marker.centre));
        if (bounds !== null) map.fitBounds(bounds, { padding: 56, maxZoom: 11, duration: 0 });
        const part = (marks: typeof points, space: (one: number, other: number) => number) => {
          const moves = movesApart(
            marks.map((mark) => map.project(mark.getLngLat())),
            space,
          );
          for (const [index, { x, y }] of moves.entries()) marks[index]?.setOffset([x, y]);
        };
        const width = (index: number) => ringSize((provinces[index] as ProvinceRing).total);
        // Far out the rings, near in the points; with no rings the points always.
        const show = () => {
          const far = circles.length > 0 && map.getZoom() < RING_ZOOM;
          for (const circle of circles) circle.getElement().style.display = far ? "" : "none";
          for (const point of points) point.getElement().style.display = far ? "none" : "";
          if (far) part(circles, (one, other) => (width(one) + width(other)) / 2 + RING_GAP);
          else part(points, () => POINT_SPACE);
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
