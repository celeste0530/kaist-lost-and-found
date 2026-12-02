import { useEffect, useState } from "react";
import { CircleMarker, MapContainer, Popup } from "react-leaflet";
import { Link } from "react-router-dom";
import { api } from "../api";
import BaseTiles from "../components/BaseTiles";
import ItemMarkers from "../components/ItemMarkers";
import type { Center, Item } from "../types";
import { KAIST_CENTER } from "../util";

// FR-07: Available items are drawn at their found location, centers in another color.
// Several items at the same or nearby locations become one numbered marker whose popup lists every item,
// so they can be told apart (FR-07: "users should be able to distinguish them").
export default function LostItemMap() {
  const [items, setItems] = useState<Item[]>([]);
  const [centers, setCenters] = useState<Center[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api<Item[]>("/items"), api<Center[]>("/centers")])
      .then(([i, c]) => {
        setItems(i);
        setCenters(c);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <section>
      <h1>Lost Item Map</h1>
      {error && <p className="error">{error}</p>}
      <p className="muted">
        <span style={{ color: "#d9480f" }}>●</span> found location of an item &nbsp;
        <span style={{ color: "#1c5fd4" }}>●</span> lost-and-found center &nbsp;
        A number means several items were found at about the same place: click it to see all of them.
      </p>
      <MapContainer center={KAIST_CENTER} zoom={16} className="map">
        <BaseTiles />
        {centers.map((c) => (
          <CircleMarker key={`c${c.id}`} center={[c.lat, c.lng]} radius={9} pathOptions={{ color: "#1c5fd4" }}>
            <Popup>
              <Link to={`/centers/${c.id}`}>{c.name}</Link>
              <br />
              {c.operatingHours}
            </Popup>
          </CircleMarker>
        ))}
        <ItemMarkers items={items} />
      </MapContainer>
    </section>
  );
}
