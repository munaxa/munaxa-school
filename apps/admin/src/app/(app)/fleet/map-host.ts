/**
 * Where Munaxa's own map is served (munaxa-platform infra/maps). NEXT_PUBLIC_MAP_BASE_URL changes
 * the host at build time; next.config.mjs allows its origin in the page's connect-src. Kept apart
 * from live-map.tsx so a page can use it without loading the map library.
 */
export const MAP_BASE_URL = (
  process.env.NEXT_PUBLIC_MAP_BASE_URL || 'https://maps.munaxa.com'
).replace(/\/+$/, '');

/** The map search's place list, published with the map. */
export const PLACES_URL = `${MAP_BASE_URL}/styles/places-jordan-v1.json`;
