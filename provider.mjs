/**
 * Discord Login Provider — the OAuth2 flow and Foundry user resolution.
 *
 * DiscordAuthProvider owns the request handlers for the four routes and the
 * logic that turns a verified Discord account into a logged-in Foundry session.
 */

import {
  TAG, DISCORD_API, STATE_COOKIE, STATE_MAX_AGE, OAUTH_SCOPE,
  SESSION_COOKIE, SESSION_MAX_AGE, SELECT_MAX_AGE
} from "./config.mjs";
import { buildRoute, randomToken, parseCookies } from "./utils.mjs";
import { renderChooser, renderError } from "./pages.mjs";

export class DiscordAuthProvider {
  constructor(express, config, logger) {
    this.express = express;
    this.config = config;
    this.logger = logger;
  }

  /* ---------------------------------------- */

  /** The session manager shared with core Foundry. */
  get sessions() {
    return this.express.sessions;
  }

  /* ---------------------------------------- */

  /**
   * Resolve the OAuth2 redirect URI. Prefer the explicitly configured value
   * (it must exactly match what is registered in the Discord Developer Portal);
   * otherwise derive it from the incoming request.
   */
  redirectUri(req) {
    if ( this.config.redirectUri ) return this.config.redirectUri;
    const proto = req.headers["x-forwarded-proto"]?.split(",")[0] || req.protocol;
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    return `${proto}://${host}${buildRoute("discord/callback", this.express.routePrefix)}`;
  }

  /* ---------------------------------------- */
  /*  GET /discord/login                      */
  /* ---------------------------------------- */

  /** Begin the OAuth2 authorization-code flow by redirecting to Discord. */
  async handleLogin(req, res) {
    try {
      if ( !this.#assertWorldReady(res) ) return;

      // Re-issue the (already-created) Foundry session cookie as SameSite=Lax so
      // it is sent back when Discord redirects the user to our callback.
      this.#relaxSessionCookie(req, res);

      const state = randomToken(24);
      res.cookie(STATE_COOKIE, state, {
        maxAge: STATE_MAX_AGE,
        httpOnly: true,
        sameSite: "lax"
      });

      const params = new URLSearchParams({
        client_id: this.config.clientId,
        redirect_uri: this.redirectUri(req),
        response_type: "code",
        scope: OAUTH_SCOPE,
        state,
        prompt: this.config.prompt ?? "none"
      });
      return res.redirect(`${DISCORD_API}/oauth2/authorize?${params.toString()}`);
    } catch ( err ) {
      this.logger.error(`${TAG} login error: ${err?.stack || err}`);
      return this.#fail(res, 500, "An unexpected error occurred while starting Discord login.");
    }
  }

  /* ---------------------------------------- */
  /*  GET /discord/callback                   */
  /* ---------------------------------------- */

  /** Handle the OAuth2 redirect back from Discord and log the user in. */
  async handleCallback(req, res) {
    try {
      if ( !this.#assertWorldReady(res) ) return;

      // OAuth provider-side error (e.g. user pressed Cancel)
      if ( req.query.error ) {
        this.logger.warn(`${TAG} Discord returned error: ${req.query.error} (${req.query.error_description ?? ""})`);
        return this.#fail(res, 401, "Discord authorization was cancelled or denied.");
      }

      // CSRF protection: state must match the cookie we issued
      const cookies = parseCookies(req.headers.cookie);
      const expectedState = cookies[STATE_COOKIE];
      res.clearCookie(STATE_COOKIE);
      if ( !req.query.state || !expectedState || req.query.state !== expectedState ) {
        this.logger.warn(`${TAG} State mismatch on callback (possible CSRF or expired login).`);
        return this.#fail(res, 400, "Login session expired or was invalid. Please try again.");
      }

      const code = req.query.code;
      if ( !code ) return this.#fail(res, 400, "Missing authorization code from Discord.");

      // 1) Exchange the authorization code for an access token
      const token = await this.#exchangeCode(code, this.redirectUri(req));

      // 2) Fetch the Discord user profile
      const discordUser = await this.#fetchDiscordUser(token.access_token);

      // 3) Match the Discord account to every eligible Foundry User
      const candidates = await this.#resolveCandidates(discordUser);
      if ( !candidates.length ) {
        this.logger.warn(`${TAG} No Foundry mapping for Discord user ${discordUser.username} (${discordUser.id}).`);
        return this.#fail(res, 403,
          `Your Discord account (${discordUser.username}) is not linked to any player in this world. ` +
          `Please ask your Game Master to add your Discord ID: ${discordUser.id}`);
      }

      // 4) Keep only users that may currently join the world
      const joinable = [];
      for ( const c of candidates ) {
        try {
          await global.game.world.canJoin(c.user);
          joinable.push(c);
        } catch ( err ) {
          this.logger.info(`${TAG} Candidate "${c.user.name}" cannot join: ${err.message}`);
        }
      }
      if ( !joinable.length ) {
        return this.#fail(res, 401, "None of the players linked to your Discord account can currently join this world.");
      }

      // 5a) Exactly one option — log in directly.
      if ( joinable.length === 1 ) {
        const { user, method } = joinable[0];
        await this.#loginUser(req, res, user);
        this.logger.info(`${TAG} Discord login success [${method}]: ${discordUser.username} (${discordUser.id}) -> Foundry user "${user.name}" (${user.id}).`);
        return res.redirect(buildRoute("game", this.express.routePrefix));
      }

      // 5b) Multiple options — remember the verified candidate set server-side
      //     and let the player choose which user to enter as.
      const session = req.session ?? this.sessions.getOrCreate(req, res);
      session.discordAuth = {
        id: discordUser.id,
        username: discordUser.username,
        candidates: joinable.map(c => c.user.id),
        ts: Date.now()
      };
      this.#relaxSessionCookie(req, res);
      this.logger.info(`${TAG} Discord user ${discordUser.username} (${discordUser.id}) has ${joinable.length} eligible players; prompting for selection.`);
      return this.#renderChooser(res, discordUser, joinable);
    } catch ( err ) {
      this.logger.error(`${TAG} callback error: ${err?.stack || err}`);
      return this.#fail(res, 500, "An unexpected error occurred while completing Discord login.");
    }
  }

  /* ---------------------------------------- */
  /*  GET /discord/select                     */
  /* ---------------------------------------- */

  /**
   * Complete login as one of the candidate users offered after a Discord auth
   * that matched more than one Foundry user. The chosen user must belong to the
   * verified candidate set stored on the session (anti-tampering).
   */
  async handleSelect(req, res) {
    try {
      if ( !this.#assertWorldReady(res) ) return;

      const session = req.session ?? this.sessions.get(req, res);
      const auth = session?.discordAuth;
      if ( !auth || (Date.now() - auth.ts) > SELECT_MAX_AGE ) {
        return this.#fail(res, 400, "Your selection expired. Please sign in with Discord again.");
      }

      const userId = String(req.query.userId ?? "");
      if ( !userId || !auth.candidates.includes(userId) ) {
        this.logger.warn(`${TAG} Rejected selection of user "${userId}" not in candidate set for Discord ${auth.id}.`);
        return this.#fail(res, 403, "That player is not available for your account.");
      }

      const user = await this.#findFoundryUser(userId);
      if ( !user ) return this.#fail(res, 404, "The selected player no longer exists.");

      try {
        await global.game.world.canJoin(user);
      } catch ( err ) {
        return this.#fail(res, 401, err.message);
      }

      await this.#loginUser(req, res, user);
      delete session.discordAuth;
      this.logger.info(`${TAG} Discord login success [select]: ${auth.username} (${auth.id}) -> Foundry user "${user.name}" (${user.id}).`);
      return res.redirect(buildRoute("game", this.express.routePrefix));
    } catch ( err ) {
      this.logger.error(`${TAG} select error: ${err?.stack || err}`);
      return this.#fail(res, 500, "An unexpected error occurred while selecting a player.");
    }
  }

  /* ---------------------------------------- */
  /*  GET /discord/status                     */
  /* ---------------------------------------- */

  /** Lightweight, secret-free diagnostics endpoint. */
  async handleStatus(req, res) {
    const ready = !!(global.game?.ready && global.game?.world);
    return res.json({
      provider: "discord",
      enabled: this.config.enabled !== false,
      clientIdConfigured: !!this.config.clientId,
      redirectUri: this.redirectUri(req),
      mappings: this.config.mappings?.length ?? 0,
      autoMatchByName: this.config.autoMatchByName === true,
      hideDefaultLogin: this.config.hideDefaultLogin === true,
      joinButton: this.config.joinButton !== false,
      worldReady: ready,
      world: ready ? global.game.world.id : null
    });
  }

  /* ---------------------------------------- */
  /*  Internal helpers                        */
  /* ---------------------------------------- */

  /** Ensure a world is active and ready before attempting authentication. */
  #assertWorldReady(res) {
    const game = global.game;
    if ( !game?.ready || !game?.world ) {
      this.#fail(res, 503, "No game world is currently active. Please try again once the host has launched a world.");
      return false;
    }
    return true;
  }

  /* ---------------------------------------- */

  /** POST the authorization code to Discord and return the token payload. */
  async #exchangeCode(code, redirectUri) {
    const body = new URLSearchParams({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri
    });
    const resp = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    if ( !resp.ok ) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Token exchange failed (${resp.status}): ${text}`);
    }
    return resp.json();
  }

  /* ---------------------------------------- */

  /** Retrieve the authenticated Discord user's profile. */
  async #fetchDiscordUser(accessToken) {
    const resp = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if ( !resp.ok ) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Fetching Discord profile failed (${resp.status}): ${text}`);
    }
    return resp.json();
  }

  /* ---------------------------------------- */

  /**
   * Collect every Foundry User a Discord account is eligible to log in as,
   * gathered from all matching methods and de-duplicated by user id:
   *  1. Explicit mappings matched by `discordId`.
   *  2. Explicit mappings matched by `discordUsername` (case-insensitive).
   *  3. (Opt-in `autoMatchByName`) the Discord `username` matched directly
   *     against a Foundry user name — no mapping entry required.
   * Within a mapping, the target Foundry user is resolved by `_id` first, then
   * by case-insensitive name as a convenience.
   * @param {{id: string, username: string, global_name?: string}} discordUser
   * @returns {Promise<Array<{user: object, method: string}>>}
   */
  async #resolveCandidates(discordUser) {
    const mappings = Array.isArray(this.config.mappings) ? this.config.mappings : [];
    const discordName = String(discordUser.username ?? "").toLowerCase();
    const out = [];
    const seen = new Set();
    const add = (user, method) => {
      if ( !user || seen.has(user.id) ) return;
      seen.add(user.id);
      out.push({ user, method });
    };

    // 1) Explicit mappings by Discord ID.
    for ( const m of mappings ) {
      if ( m.discordId != null && String(m.discordId) === String(discordUser.id) ) {
        add(await this.#findFoundryUser(m.userId ?? m.foundryUserId ?? m.user), "discordId");
      }
    }

    // 2) Explicit mappings by Discord username. With no Foundry target, fall
    //    back to matching the Discord username itself.
    for ( const m of mappings ) {
      if ( m.discordUsername && String(m.discordUsername).toLowerCase() === discordName ) {
        add(await this.#findFoundryUser(m.userId ?? m.foundryUserId ?? m.user ?? discordUser.username), "discordUsername");
      }
    }

    // 3) Optional automatic match: Discord username === Foundry user name.
    //    Uses the globally-unique `username` only (never the non-unique display name).
    if ( this.config.autoMatchByName && discordName ) {
      add(await this.#findFoundryUser(discordUser.username), "autoMatchByName");
    }

    return out;
  }

  /* ---------------------------------------- */

  /**
   * Resolve a Foundry User Document by its `_id` first, then by case-insensitive
   * name. Always returns a real Document (re-fetched by id) so canJoin/onUserLogin
   * and session binding behave correctly.
   * @param {string} target  A Foundry user `_id` or name.
   * @returns {Promise<object|null>}
   */
  async #findFoundryUser(target) {
    if ( !target ) return null;

    // Direct lookup by id — returns a proper User Document.
    const byId = await global.db.User.get(target).catch(() => null);
    if ( byId ) return byId;

    // Name lookup. `dump()` yields raw source data (uses `_id`, lacks Document
    // getters), so re-fetch the real Document by id once matched.
    const all = await global.db.User.dump();
    const wanted = String(target).toLowerCase();
    const match = all.find(u => u.name?.toLowerCase() === wanted);
    const id = match?._id ?? match?.id;
    return id ? await global.db.User.get(id).catch(() => null) : null;
  }

  /* ---------------------------------------- */

  /**
   * Replicates the relevant portion of core `ClientSessions.authenticateUser`:
   * binds the resolved Foundry user to the current session for the active world.
   */
  async #loginUser(req, res, user) {
    const game = global.game;
    await this.sessions.logoutWorld(req, res);
    const session = this.sessions.getOrCreate(req, res);
    session.worlds[game.world.id] = user.id;
    game.world.onUserLogin(user);
    // Ensure the session cookie carried to /game uses SameSite=Lax.
    this.#relaxSessionCookie(req, res);
  }

  /* ---------------------------------------- */

  /**
   * Re-issue Foundry's session cookie for the current request with
   * SameSite=Lax. Core issues it as Strict, which the browser would withhold
   * on the cross-site redirect from Discord, leaving the user unauthenticated.
   */
  #relaxSessionCookie(req, res) {
    const session = req.session ?? this.sessions.getOrCreate(req, res);
    if ( !session ) return;
    res.cookie(SESSION_COOKIE, session.id, {
      maxAge: SESSION_MAX_AGE,
      httpOnly: true,
      sameSite: "lax"
    });
  }

  /* ---------------------------------------- */

  /** Render the candidate-selection page (delegates to pages.mjs). */
  #renderChooser(res, discordUser, candidates) {
    return renderChooser(res, discordUser, candidates, this.express.routePrefix);
  }

  /* ---------------------------------------- */

  /** Render an error page (delegates to pages.mjs). */
  #fail(res, status, message) {
    return renderError(res, status, message, this.express.routePrefix);
  }
}
