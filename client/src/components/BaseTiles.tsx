import { TileLayer } from "react-leaflet";

/** OpenStreetMap background shared by every map in the app. */
export default function BaseTiles() {
  return (
    <TileLayer
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      // OpenStreetMap blocks tile requests that do not say which site they come from (Referer header).
      // Some hosts (e.g. GitHub Codespaces forwarded ports) tell the browser to send no Referer at all,
      // so ask for the site's origin to be sent with tile requests regardless of the page's policy.
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
