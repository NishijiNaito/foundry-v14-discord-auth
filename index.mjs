/**
 * Discord Login Provider for Foundry Virtual Tabletop (v14)
 * ----------------------------------------------------------
 * A self-contained, drop-in add-on that lets players authenticate to the
 * active World using "Sign in with Discord", matching their Discord account
 * to a Foundry User by an explicit ID mapping.
 *
 * This module deliberately does NOT modify any core Foundry files except for
 * a single registration line in `dist/init.mjs` (see README.md). All of its
 * own logic and configuration live outside the replaceable `dist` directory,
 * so it survives Foundry updates: just re-drop this folder and re-add the line.
 *
 * This file is only the entry point — it loads configuration and wires up the
 * routes. The implementation is split across sibling modules:
 *   - config.mjs       constants + configuration loading
 *   - provider.mjs     the OAuth2 flow and Foundry user resolution
 *   - join-button.mjs  the "Sign in with Discord" button on /join
 *   - admin.mjs        the Administrator configuration editor (/discord/admin)
 *   - pages.mjs        server-rendered HTML pages
 *   - utils.mjs        small, dependency-free helpers
 *
 * @author  Generated for sanhawat.k
 * @license MIT
 */

import { TAG, loadConfig, configPath } from "./config.mjs";
import { buildRoute } from "./utils.mjs";
import { DiscordAuthProvider } from "./provider.mjs";
import { injectJoinButton } from "./join-button.mjs";
import { DiscordAdminController, injectAdminButton } from "./admin.mjs";

/* -------------------------------------------- */
/*  Public entry point                          */
/* -------------------------------------------- */

/**
 * Register the Discord authentication routes on the Foundry Express server.
 * Invoked from dist/init.mjs with the live Express instance.
 * @param {object} express  The Foundry `Express` instance (has .app, .sessions, .routePrefix)
 */
export default async function registerDiscordAuth(express) {
  const logger = global.logger ?? console;

  const cfg = loadConfig(logger);
  if ( !cfg ) {
    logger.warn(`${TAG} Disabled — no usable configuration. See README.md.`);
    return;
  }
  if ( cfg.enabled === false ) {
    logger.info(`${TAG} Disabled via configuration ("enabled": false).`);
    return;
  }
  if ( !cfg.clientId || !cfg.clientSecret ) {
    logger.warn(`${TAG} Disabled — "clientId"/"clientSecret" are missing in ${configPath()}.`);
    return;
  }

  const prefix = express.routePrefix;
  const routes = {
    login:     buildRoute("discord/login", prefix),
    callback:  buildRoute("discord/callback", prefix),
    select:    buildRoute("discord/select", prefix),
    status:    buildRoute("discord/status", prefix),
    admin:     buildRoute("discord/admin", prefix),
    adminSave: buildRoute("discord/admin/save", prefix)
  };

  const provider = new DiscordAuthProvider(express, cfg, logger);
  const admin = new DiscordAdminController(express, cfg, logger);

  express.app.get(routes.login,    (req, res) => provider.handleLogin(req, res));
  express.app.get(routes.callback, (req, res) => provider.handleCallback(req, res));
  express.app.get(routes.select,   (req, res) => provider.handleSelect(req, res));
  express.app.get(routes.status,   (req, res) => provider.handleStatus(req, res));

  // Administrator configuration editor (gated to admin-authenticated sessions).
  express.app.get(routes.admin,       (req, res) => admin.handlePage(req, res));
  express.app.post(routes.adminSave,  (req, res) => admin.handleSave(req, res));

  // Optionally embed a "Sign in with Discord" button on the /join page by
  // injecting a small script into that page's HTML response. Fully optional and
  // self-healing — if it can't hook in, the direct /discord/login link still works.
  if ( cfg.joinButton !== false ) {
    const ok = injectJoinButton(express, logger, routes.login, cfg);
    if ( ok ) logger.info(`${TAG} Join-page button injection enabled.`);
    else logger.warn(`${TAG} Could not enable join-page button; use the ${routes.login} link directly.`);
  }

  // Add a "Discord Auth" button to the Setup (Administrator) page that opens the
  // configuration editor. Optional and self-healing — the ${routes.admin} page
  // works directly even if the button can't be injected.
  const adminOk = injectAdminButton(express, logger, routes.admin);
  if ( adminOk ) logger.info(`${TAG} Setup-page admin button enabled. Editor: ${routes.admin}`);
  else logger.warn(`${TAG} Could not add Setup-page button; open ${routes.admin} directly.`);

  logger.info(`${TAG} Active. Login URL: ${routes.login} (${cfg.mappings?.length ?? 0} mapping(s) loaded).`);
}
