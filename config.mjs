/**
 * Discord Login Provider — shared constants and configuration loading.
 *
 * Configuration is read from   <UserData>/Config/discord-auth.json
 * which lives in Foundry's persistent Config directory and is preserved
 * across application updates.
 */

import fs from "node:fs";
import path from "node:path";

/* -------------------------------------------- */
/*  Constants                                   */
/* -------------------------------------------- */

export const TAG = "[discord-auth]";
export const DISCORD_API = "https://discord.com/api";
export const STATE_COOKIE = "discord_oauth_state";
export const STATE_MAX_AGE = 10 * 60 * 1000; // 10 minutes
export const OAUTH_SCOPE = "identify";

// Foundry's core session cookie. It is normally issued with SameSite=Strict,
// which would be withheld by the browser on the cross-site redirect back from
// Discord — breaking the login. We re-issue it as SameSite=Lax (the standard
// choice for OAuth redirect flows) so it survives the top-level navigation.
export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE = 864e5; // 1 day, mirrors ClientSessions.COOKIE_MAX_AGE

// How long a pending "choose which user" selection stays valid after Discord auth.
export const SELECT_MAX_AGE = 10 * 60 * 1000; // 10 minutes

/* -------------------------------------------- */
/*  Configuration                               */
/* -------------------------------------------- */

/** Absolute path to the persistent configuration file. */
export function configPath() {
  return path.join(global.paths.config, "discord-auth.json");
}

/**
 * Load configuration from the persistent Config directory. If no file exists,
 * write a commented template so the operator can fill it in, and return null.
 * @returns {object|null}
 */
export function loadConfig(logger) {
  const file = configPath();
  if ( !fs.existsSync(file) ) {
    try {
      fs.writeFileSync(file, JSON.stringify(CONFIG_TEMPLATE, null, 2), "utf8");
      logger.warn(`${TAG} Created a configuration template at: ${file}`);
      logger.warn(`${TAG} Edit it with your Discord application credentials and player mappings, then restart.`);
    } catch ( err ) {
      logger.error(`${TAG} Could not create config template at ${file}: ${err.message}`);
    }
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch ( err ) {
    logger.error(`${TAG} Failed to parse ${file}: ${err.message}`);
    return null;
  }
}

/**
 * Persist configuration to the file and update the in-memory `live` object in
 * place so the running provider sees the new values without a restart. The
 * `live` reference is the same object the provider holds, so mutating it (rather
 * than replacing it) keeps every existing reference current.
 * @param {object} live   The live configuration object to mutate in place.
 * @param {object} next   The new configuration to persist and apply.
 * @param {object} logger
 * @returns {string} The absolute path written.
 */
export function saveConfig(live, next, logger) {
  const file = configPath();
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  // Mutate in place: drop keys no longer present, then copy the new ones over.
  for ( const key of Object.keys(live) ) if ( !(key in next) ) delete live[key];
  Object.assign(live, next);
  logger.info(`${TAG} Configuration saved to ${file} and reloaded.`);
  return file;
}

const CONFIG_TEMPLATE = {
  enabled: true,
  clientId: "YOUR_DISCORD_APPLICATION_CLIENT_ID",
  clientSecret: "YOUR_DISCORD_APPLICATION_CLIENT_SECRET",
  redirectUri: "http://localhost:30000/discord/callback",
  prompt: "none",
  joinButton: true,
  joinButtonLabel: "Sign in with Discord",
  hideDefaultLogin: false,
  autoMatchByName: false,
  mappings: [
    { discordId: "000000000000000000", userId: "FoundryUserIdOrName", note: "Match by Discord ID" },
    { discordUsername: "example_user", userId: "FoundryUserName", note: "Match by Discord username" }
  ]
};
