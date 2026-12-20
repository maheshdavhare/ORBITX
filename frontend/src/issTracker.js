
import {
  twoline2satrec,
  propagate,
  gstime,
  eciToGeodetic,
  degreesLat,
  degreesLong
} from "satellite.js";

export async function getISSPosition() {
  const url =
    "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE";

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Unable to fetch ISS orbital data");
  }

  const tleText = await response.text();
  const lines = tleText.trim().split(/\r?\n/);

  const line1 = lines.find(line => line.startsWith("1 "));
  const line2 = lines.find(line => line.startsWith("2 "));

  if (!line1 || !line2) {
    throw new Error("Invalid ISS TLE data");
  }

  const satrec = twoline2satrec(line1, line2);
  const now = new Date();

  const result = propagate(satrec, now);

  if (!result.position || !result.velocity) {
    throw new Error("ISS position calculation failed");
  }

  const gmst = gstime(now);
  const position = eciToGeodetic(result.position, gmst);

  const velocity = result.velocity;
  const speed = Math.sqrt(
    velocity.x ** 2 +
    velocity.y ** 2 +
    velocity.z ** 2
  );

  return {
    name: "ISS (ZARYA)",
    latitude: degreesLat(position.latitude),
    longitude: degreesLong(position.longitude),
    altitude: position.height,
    velocity: speed,
    timestamp: now.toISOString()
  };
}
