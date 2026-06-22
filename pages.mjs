/**
 * Discord Login Provider — server-rendered HTML pages.
 * Theme-agnostic, self-contained pages shown during the auth flow:
 *  - renderChooser: pick a player when a Discord account maps to several.
 *  - renderError:   a minimal error page.
 */

import { buildRoute, escapeHtml, roleLabel } from "./utils.mjs";

/**
 * Render the "choose which player to log in as" page when a Discord account
 * is eligible for more than one Foundry user.
 * @param {object} res
 * @param {object} discordUser
 * @param {Array<{user: object, method: string}>} candidates
 * @param {string} [routePrefix]  Foundry's optional route prefix.
 */
export function renderChooser(res, discordUser, candidates, routePrefix) {
  res.status(200);
  res.set("Content-Type", "text/html; charset=utf-8");
  const selectBase = buildRoute("discord/select", routePrefix);
  const back = buildRoute("join", routePrefix);
  const who = escapeHtml(discordUser.username ?? "your Discord account");

  const items = candidates.map(({ user, method }) => {
    const href = `${selectBase}?userId=${encodeURIComponent(user.id)}`;
    const name = escapeHtml(user.name ?? user.id);
    const role = escapeHtml(roleLabel(user.role));
    return `<a class="choice" href="${href}">
        <span class="choice-name">${name}</span>
        <span class="choice-meta">${role} &middot; via ${escapeHtml(method)}</span>
      </a>`;
  }).join("\n");

  return res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Choose a player</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
       font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#0f1117;color:#e6e6e6;}
  .card{width:min(92vw,30rem);padding:2rem;background:#191c24;border:1px solid #2a2e39;border-radius:12px;}
  h1{font-size:1.25rem;margin:0 0 .25rem;color:#5865F2;text-align:center;}
  p.sub{margin:0 0 1.25rem;text-align:center;color:#c4c8d2;font-size:.9rem;}
  .choices{display:flex;flex-direction:column;gap:.6rem;}
  a.choice{display:flex;flex-direction:column;gap:.15rem;padding:.8rem 1rem;background:#23272f;
    border:1px solid #2a2e39;border-radius:8px;text-decoration:none;color:#fff;transition:background .15s;}
  a.choice:hover{background:#5865F2;}
  .choice-name{font-weight:600;}
  .choice-meta{font-size:.78rem;opacity:.7;}
  a.back{display:block;margin-top:1.25rem;text-align:center;color:#9aa0ac;font-size:.85rem;text-decoration:none;}
  a.back:hover{color:#fff;}
</style></head><body><div class="card">
  <h1>Choose a player</h1>
  <p class="sub">${who} is linked to multiple players in this world.</p>
  <div class="choices">
${items}
  </div>
  <a class="back" href="${back}">&larr; Cancel</a>
</div></body></html>`);
}

/**
 * Render a minimal, theme-agnostic error page.
 * @param {object} res
 * @param {number} status  HTTP status code.
 * @param {string} message  Human-readable, already-trusted message text.
 * @param {string} [routePrefix]  Foundry's optional route prefix.
 */
export function renderError(res, status, message, routePrefix) {
  res.status(status);
  res.set("Content-Type", "text/html; charset=utf-8");
  const safe = escapeHtml(message);
  const back = buildRoute("join", routePrefix);
  return res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Discord Login</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
       font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#0f1117;color:#e6e6e6;}
  .card{max-width:32rem;padding:2rem;background:#191c24;border:1px solid #2a2e39;border-radius:12px;text-align:center;}
  h1{font-size:1.25rem;margin:0 0 .75rem;color:#5865F2;}
  p{line-height:1.5;color:#c4c8d2;}
  a{display:inline-block;margin-top:1.25rem;padding:.6rem 1.2rem;background:#5865F2;color:#fff;
    text-decoration:none;border-radius:8px;font-weight:600;}
</style></head><body><div class="card">
  <h1>Discord Login</h1><p>${safe}</p><a href="${back}">&larr; Back to login</a>
</div></body></html>`);
}
