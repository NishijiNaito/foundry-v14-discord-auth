/**
 * Discord Login Provider — small, dependency-free helpers.
 * Pure functions only; this module imports nothing so everything else can
 * import it freely without creating cycles.
 */

/** Build a route path honoring Foundry's optional route prefix. */
export function buildRoute(p, prefix) {
  p = String(p).replace(/(^\/+)|(\/+$)/g, "");
  const parts = [""];
  if ( prefix ) parts.push(String(prefix).replace(/(^\/+)|(\/+$)/g, ""));
  parts.push(p);
  return parts.join("/");
}

/** Human-readable label for a Foundry USER_ROLES value. */
export function roleLabel(role) {
  return { 0: "None", 1: "Player", 2: "Trusted Player", 3: "Assistant GM", 4: "Game Master" }[role] ?? "Player";
}

/** Generate a cryptographically-random URL-safe token. */
export function randomToken(bytes = 24) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, b => b.toString(16).padStart(2, "0")).join("");
}

/** Minimal Cookie header parser (avoids extra dependencies). */
export function parseCookies(header) {
  const out = {};
  if ( !header ) return out;
  for ( const part of header.split(";") ) {
    const idx = part.indexOf("=");
    if ( idx < 0 ) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if ( k ) out[k] = decodeURIComponent(v);
  }
  return out;
}

/** Escape a string for safe interpolation into HTML text. */
export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}
