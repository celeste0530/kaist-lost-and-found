import { useMemo, useState } from "react";
import { CircleMarker, Popup, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { Link } from "react-router-dom";
import { groupItems } from "../lib/groupItems";
import type { Item } from "../types";

const ACTIVE = { color: "#d9480f", fillColor: "#d9480f" };
const FADED = { color: "#9aa0a6", fillColor: "#9aa0a6" };

/**
 * Draws the found location of each item on a react-leaflet map (FR-07).
 * Several items at the same or nearby locations become one numbered marker whose popup lists every item,
 * so they can be told apart. "Nearby" is measured on the screen (lib/groupItems.ts): zooming out merges
 * markers that start to overlap, zooming in separates them again.
 * Clicking a marker lists the items with links to their details.
 *
 * activeIds: when given, markers that contain none of these items are drawn faded. The main page uses it
 * to fade the items outside the area that is currently used as the found-location filter.
 * Must be rendered inside a <MapContainer> and inside the router (the popup contains links).
 */
export default function ItemMarkers({ items, activeIds = null }: { items: Item[]; activeIds?: Set<number> | null }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  // zoomend (not zoom): regroup once when a zoom animation or a slider step has finished, not on every frame.
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const groups = useMemo(() => groupItems(items, zoom), [items, zoom]);

  return (
    <>
      {groups.map(({ id, lat, lng, items: group }) => {
        const active = !activeIds || group.some((item) => activeIds.has(item.id));
        const several = group.length > 1;
        return (
          <CircleMarker
            key={`${id}-${active ? "on" : "off"}`}
            center={[lat, lng]}
            radius={several ? 12 : 7}
            pathOptions={{ ...(active ? ACTIVE : FADED), fillOpacity: active ? (several ? 0.85 : 0.4) : 0.2, opacity: active ? 1 : 0.7 }}
          >
            {several && (
              <Tooltip permanent direction="center" className={active ? "marker-count" : "marker-count marker-count-faded"}>
                {group.length}
              </Tooltip>
            )}
            <Popup>
              <ul className="popup-list">
                {group.map((item) => (
                  <li key={item.id}>
                    <div className="popup-item-text">
                      <Link to={`/items/${item.id}`}>{item.name}</Link>
                      <br />
                      <span className="muted">
                        {item.category} · found {item.foundDate} · stored at{" "}
                        <Link to={`/centers/${item.centerId}`}>{item.centerName}</Link>
                      </span>
                    </div>
                    {/* fixed size (also in CSS) so the popup does not change size when the photo finishes loading */}
                    {item.imageUrl ? (
                      <img className="popup-thumb" src={`/uploads/${item.imageUrl}`} alt={item.name} width={64} height={64} loading="lazy" />
                    ) : (
                      <div className="popup-thumb no-image">Image is not available</div>
                    )}
                  </li>
                ))}
              </ul>
            </Popup>
          </CircleMarker>
        );
      })}
    </>
  );
}
