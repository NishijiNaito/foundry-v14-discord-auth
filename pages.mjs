/**
 * Discord Login Provider — server-rendered HTML pages.
 * Theme-agnostic, self-contained pages shown during the auth flow:
 *  - renderChooser: pick a player when a Discord account maps to several.
 *  - renderError:   a minimal error page.
 */

import { buildRoute, escapeHtml, roleLabel } from "./utils.mjs";

/**
 * Shared page styling, tuned to feel at home next to Foundry VTT: warm dark
 * backgrounds with a faint ember/blurple glow, parchment-cream text and gold +
 * Foundry-orange (#ff6400) accents. Discord's blurple is kept only for the
 * Discord action itself, where the brand colour belongs.
 */
const PAGE_STYLE = `
  :root{
    --ink:#ece5d3;--muted:#a89d82;--gold:#d8b463;--gold-2:#f3d68f;
    --ember:#ff6400;--bg-0:#120f0a;--panel:#231d14;--panel-2:#2c2519;
    --line:#3a3122;--blurple:#5865F2;--blurple-2:#4752c4;
  }
  *{box-sizing:border-box;}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1.5rem;
    font-family:"Signika",system-ui,Segoe UI,Roboto,sans-serif;color:var(--ink);
    background:
      radial-gradient(1200px 600px at 50% -12%, rgba(255,100,0,.20), transparent 60%),
      radial-gradient(900px 520px at 88% 112%, rgba(88,101,242,.16), transparent 60%),
      linear-gradient(160deg,#1f1910,#120f0a 72%);}
  .card{position:relative;width:min(92vw,32rem);padding:2.3rem 2rem 2rem;overflow:hidden;
    background:linear-gradient(180deg,var(--panel-2),var(--panel));border:1px solid var(--line);border-radius:14px;
    box-shadow:0 20px 55px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.05);}
  .card::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;
    background:linear-gradient(90deg,transparent,var(--ember),var(--gold),transparent);}
  h1{font-size:1.4rem;margin:0 0 .35rem;text-align:center;letter-spacing:.4px;
    background:linear-gradient(180deg,var(--gold-2),var(--gold));-webkit-background-clip:text;background-clip:text;color:transparent;}
  p.sub{margin:0 0 1.4rem;text-align:center;color:var(--muted);font-size:.9rem;line-height:1.45;}
  .choices{display:flex;flex-direction:column;gap:.6rem;}
  a.choice{display:flex;flex-direction:column;gap:.15rem;padding:.85rem 1rem;color:var(--ink);text-decoration:none;
    background:rgba(0,0,0,.22);border:1px solid var(--line);border-radius:9px;transition:border-color .15s,background .15s,transform .15s;}
  a.choice:hover{background:rgba(255,100,0,.08);border-color:var(--ember);transform:translateY(-1px);
    box-shadow:0 6px 18px rgba(255,100,0,.18);}
  .choice-name{font-weight:600;}
  .choice-meta{font-size:.78rem;color:var(--muted);}
  a.back{display:block;margin-top:1.35rem;text-align:center;color:var(--muted);font-size:.85rem;text-decoration:none;transition:color .15s;}
  a.back:hover{color:var(--gold-2);}
  a.btn{display:inline-block;margin-top:1.4rem;padding:.65rem 1.3rem;border-radius:9px;font-weight:600;text-decoration:none;
    color:#fff;background:linear-gradient(180deg,var(--ember),#d4520a);box-shadow:0 6px 18px rgba(255,100,0,.28);transition:filter .15s;}
  a.btn:hover{filter:brightness(1.08);}
`;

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
<style>${PAGE_STYLE}</style></head><body><div class="card">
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
<style>${PAGE_STYLE}
  .card{text-align:center;}
  p{line-height:1.55;color:var(--muted);margin:0;}
</style></head><body><div class="card">
  <h1>Discord Login</h1><p>${safe}</p><a class="btn" href="${back}">&larr; Back to login</a>
</div></body></html>`);
}
