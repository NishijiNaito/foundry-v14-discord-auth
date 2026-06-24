/**
 * Discord Login Provider — Administrator configuration editor.
 *
 * Adds a self-contained settings page at `/discord/admin` that lets a Foundry
 * administrator edit `discord-auth.json` from the browser instead of hand-editing
 * the file. A button is injected into Foundry's Setup ("Administrator") page that
 * opens it. Access is gated by the SAME rule Foundry uses for /setup: the request
 * must belong to an admin-authenticated session (or no admin password is set).
 *
 * Like the join button, this modifies no core template — it appends a small
 * <script> to the /setup page's HTML response.
 */

import { TAG, saveConfig } from "./config.mjs";
import { buildRoute, escapeHtml } from "./utils.mjs";

// Placeholder shown in the secret field. The real secret is never sent to the
// browser; if the admin leaves this untouched, the stored secret is preserved.
const SECRET_SENTINEL = "__discord_auth_secret_unchanged__";

export class DiscordAdminController {
  /**
   * @param {object} express  The Foundry Express instance.
   * @param {object} config   The live configuration object (mutated in place on save).
   * @param {object} logger
   */
  constructor(express, config, logger) {
    this.express = express;
    this.config = config;
    this.logger = logger;
  }

  /** The session manager shared with core Foundry. */
  get sessions() {
    return this.express.sessions;
  }

  /**
   * Whether the current request is an authenticated administrator. Mirrors core
   * `ClientSessions.authenticateAdmin`: an admin session, or no admin password set.
   */
  #isAdmin(req, res) {
    try {
      const session = req.session ?? this.sessions.get(req, res);
      const hasAdminPassword = !!global.config?.adminPassword;
      return session?.admin === true || !hasAdminPassword;
    } catch {
      return false;
    }
  }

  /* ---------------------------------------- */
  /*  GET /discord/admin                      */
  /* ---------------------------------------- */

  /** Render the configuration editor, or send the admin to /auth to log in. */
  async handlePage(req, res) {
    if ( !this.#isAdmin(req, res) ) {
      return res.redirect(buildRoute("auth", this.express.routePrefix));
    }
    res.status(200).set("Content-Type", "text/html; charset=utf-8");
    return res.send(renderAdminPage(this.config, this.express.routePrefix));
  }

  /* ---------------------------------------- */
  /*  POST /discord/admin/save                */
  /* ---------------------------------------- */

  /** Validate the submitted config, persist it, and apply it live. */
  async handleSave(req, res) {
    if ( !this.#isAdmin(req, res) ) {
      return res.status(403).json({ ok: false, error: "Administrator authentication required." });
    }
    try {
      const next = this.#normalize(req.body ?? {});
      const file = saveConfig(this.config, next, this.logger);
      return res.json({ ok: true, path: file, mappings: next.mappings.length });
    } catch ( err ) {
      this.logger.error(`${TAG} admin save error: ${err?.stack || err}`);
      return res.status(400).json({ ok: false, error: err?.message || "Invalid configuration." });
    }
  }

  /* ---------------------------------------- */

  /**
   * Coerce a posted form payload into a clean configuration object. Unknown
   * fields are dropped; the secret is preserved when left at the sentinel; empty
   * mapping rows are discarded.
   */
  #normalize(body) {
    const str = v => (v == null ? "" : String(v)).trim();
    const bool = v => v === true || v === "true" || v === "on" || v === 1 || v === "1";

    // Preserve the existing secret unless a new, non-sentinel value was provided.
    const submittedSecret = str(body.clientSecret);
    const clientSecret = (!submittedSecret || submittedSecret === SECRET_SENTINEL)
      ? (this.config.clientSecret ?? "")
      : submittedSecret;

    const rawMappings = Array.isArray(body.mappings) ? body.mappings : [];
    const mappings = [];
    for ( const m of rawMappings ) {
      const discordId = str(m?.discordId);
      const discordUsername = str(m?.discordUsername);
      const userId = str(m?.userId);
      const note = str(m?.note);
      if ( !discordId && !discordUsername && !userId ) continue; // skip blank rows
      const entry = {};
      if ( discordId ) entry.discordId = discordId;
      if ( discordUsername ) entry.discordUsername = discordUsername;
      if ( userId ) entry.userId = userId;
      if ( note ) entry.note = note;
      mappings.push(entry);
    }

    const prompt = str(body.prompt) === "consent" ? "consent" : "none";

    const next = {
      enabled: bool(body.enabled),
      clientId: str(body.clientId),
      clientSecret,
      redirectUri: str(body.redirectUri),
      prompt,
      autoMatchByName: bool(body.autoMatchByName),
      joinButton: bool(body.joinButton),
      joinButtonLabel: str(body.joinButtonLabel) || "Sign in with Discord",
      hideDefaultLogin: bool(body.hideDefaultLogin),
      mappings
    };
    return next;
  }
}

/* -------------------------------------------- */
/*  Setup-page button injection                 */
/* -------------------------------------------- */

/**
 * Append a script to the /setup ("Administrator") page that adds a floating
 * "Discord Auth" button opening the editor. The /setup page is already gated by
 * Foundry to administrators, so the button needs no extra access check.
 * @returns {boolean} Whether the response hook was installed.
 */
export function injectAdminButton(express, logger, adminPath) {
  try {
    const appRouter = express.app.router ?? express.app._router;
    if ( !appRouter?.stack ) return false;

    const layer = appRouter.stack.find(l => l.handle && Array.isArray(l.handle.stack));
    const sub = layer?.handle;
    if ( !sub ) return false;

    const isSetup = req => req.method === "GET"
      && /\/setup\/?$/.test(String(req.path || req.url).split("?")[0]);
    const snippet = buildAdminButtonScript(adminPath);

    sub.use((req, res, next) => {
      if ( !isSetup(req) ) return next();
      const origSend = res.send.bind(res);
      res.send = body => {
        res.send = origSend; // restore immediately to avoid double-processing
        if ( typeof body === "string" && body.includes("</body>") ) {
          body = body.replace("</body>", `${snippet}\n</body>`);
        }
        return origSend(body);
      };
      next();
    });

    // Move our interceptor to the front so it wraps res.send before SetupView renders.
    sub.stack.unshift(sub.stack.pop());
    return true;
  } catch ( err ) {
    logger.warn(`${TAG} Admin-button injection failed: ${err?.message || err}`);
    return false;
  }
}

/** Build the inline <script> that draws the floating "Discord Auth" button. */
function buildAdminButtonScript(adminPath) {
  const url = JSON.stringify(adminPath);
  return `<script>
(function(){
  var ADMIN_URL=${url};
  var LOGO='<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.369A19.79 19.79 0 0 0 15.432 3c-.21.375-.45.88-.617 1.27a18.27 18.27 0 0 0-5.487 0C9.16 3.88 8.92 3.375 8.71 3a19.79 19.79 0 0 0-4.885 1.37C.992 8.842.27 13.2.5 17.49a19.95 19.95 0 0 0 6.063 3.058c.49-.67.927-1.382 1.302-2.13-.71-.267-1.39-.597-2.05-.984.172-.127.34-.26.502-.394a14.2 14.2 0 0 0 12.166 0c.164.137.332.27.502.394-.66.388-1.34.717-2.05.985.375.747.812 1.46 1.302 2.129a19.9 19.9 0 0 0 6.063-3.058c.27-4.964-.875-9.286-3.99-13.12ZM8.02 14.88c-1.183 0-2.157-1.085-2.157-2.42s.955-2.42 2.157-2.42c1.21 0 2.176 1.095 2.157 2.42 0 1.335-.955 2.42-2.157 2.42Zm7.96 0c-1.183 0-2.157-1.085-2.157-2.42s.955-2.42 2.157-2.42c1.21 0 2.176 1.095 2.157 2.42 0 1.335-.946 2.42-2.157 2.42Z"/></svg>';
  function build(){
    if(document.getElementById("discord-admin-btn")) return;
    if(!document.body) return;
    var btn=document.createElement("button");
    btn.type="button";
    btn.id="discord-admin-btn";
    btn.title="Edit Discord Auth configuration";
    btn.innerHTML=LOGO+'<span style="margin-left:8px;">Discord Auth</span>';
    btn.style.cssText="position:fixed;right:16px;bottom:16px;z-index:99999;display:flex;align-items:center;padding:9px 14px;background:#5865F2;color:#fff;border:none;border-radius:8px;font:600 13px/1 system-ui,Segoe UI,Roboto,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4);";
    btn.onmouseenter=function(){btn.style.background="#4752c4";};
    btn.onmouseleave=function(){btn.style.background="#5865F2";};
    btn.addEventListener("click",function(){window.location.href=ADMIN_URL;});
    document.body.appendChild(btn);
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",build);
  else build();
})();
</script>`;
}

/* -------------------------------------------- */
/*  Editor page                                 */
/* -------------------------------------------- */

/** Render the full configuration editor page. */
function renderAdminPage(cfg, routePrefix) {
  const saveUrl = buildRoute("discord/admin/save", routePrefix);
  const setupUrl = buildRoute("setup", routePrefix);
  const statusUrl = buildRoute("discord/status", routePrefix);

  // Seed values for the client. The secret is masked: we send only a flag saying
  // whether one exists, never the value itself.
  const seed = {
    enabled: cfg.enabled !== false,
    clientId: cfg.clientId ?? "",
    hasSecret: !!cfg.clientSecret,
    redirectUri: cfg.redirectUri ?? "",
    prompt: cfg.prompt === "consent" ? "consent" : "none",
    autoMatchByName: cfg.autoMatchByName === true,
    joinButton: cfg.joinButton !== false,
    joinButtonLabel: cfg.joinButtonLabel ?? "Sign in with Discord",
    hideDefaultLogin: cfg.hideDefaultLogin === true,
    mappings: Array.isArray(cfg.mappings) ? cfg.mappings.map(m => ({
      discordId: m.discordId != null ? String(m.discordId) : "",
      discordUsername: m.discordUsername ?? "",
      userId: m.userId ?? m.foundryUserId ?? m.user ?? "",
      note: m.note ?? ""
    })) : []
  };

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Discord Auth — Configuration</title>
<style>
  :root{
    --blurple:#5865F2;--blurple-2:#4752c4;
    --ink:#ece5d3;--muted:#a89d82;--gold:#d8b463;--gold-2:#f3d68f;--ember:#ff6400;
    --bg-0:#120f0a;--card:#231d14;--card2:#2c2519;--inset:#171209;--line:#3a3122;
  }
  *{box-sizing:border-box;}
  body{margin:0;min-height:100vh;font-family:"Signika",system-ui,Segoe UI,Roboto,sans-serif;color:var(--ink);
    background:
      radial-gradient(1100px 560px at 50% -14%, rgba(255,100,0,.16), transparent 60%),
      radial-gradient(900px 520px at 92% 116%, rgba(88,101,242,.13), transparent 60%),
      linear-gradient(160deg,#1f1910,#120f0a 72%);background-attachment:fixed;}
  .wrap{max-width:48rem;margin:0 auto;padding:2rem 1.25rem 4rem;}
  header{display:flex;align-items:center;gap:.6rem;margin-bottom:.25rem;}
  header svg{color:var(--blurple);}
  h1{font-size:1.4rem;margin:0;letter-spacing:.4px;
    background:linear-gradient(180deg,var(--gold-2),var(--gold));-webkit-background-clip:text;background-clip:text;color:transparent;}
  p.sub{margin:.25rem 0 1.5rem;color:var(--muted);font-size:.9rem;line-height:1.5;}
  .card{position:relative;overflow:hidden;background:linear-gradient(180deg,var(--card2),var(--card));
    border:1px solid var(--line);border-radius:12px;padding:1.3rem 1.25rem 1.4rem;margin-bottom:1.25rem;
    box-shadow:0 14px 36px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.04);}
  .card::before{content:"";position:absolute;left:0;right:0;top:0;height:2px;
    background:linear-gradient(90deg,transparent,var(--ember),var(--gold),transparent);opacity:.7;}
  .card h2{font-size:1rem;margin:0 0 1rem;color:var(--gold);letter-spacing:.3px;}
  .field{margin-bottom:1rem;}
  .field:last-child{margin-bottom:0;}
  label.lbl{display:block;font-weight:600;font-size:.85rem;margin-bottom:.35rem;color:var(--gold-2);}
  .hint{font-size:.76rem;color:var(--muted);margin-top:.3rem;line-height:1.4;}
  input[type=text],input[type=password],select{width:100%;padding:.55rem .7rem;background:var(--inset);border:1px solid var(--line);
    border-radius:7px;color:var(--ink);font-size:.9rem;transition:border-color .15s,box-shadow .15s;}
  input:focus,select:focus{outline:none;border-color:var(--ember);box-shadow:0 0 0 3px rgba(255,100,0,.18);}
  .toggle{display:flex;align-items:center;gap:.6rem;cursor:pointer;}
  .toggle input{width:auto;accent-color:var(--ember);}
  table{width:100%;border-collapse:collapse;font-size:.82rem;}
  th{text-align:left;color:var(--muted);font-weight:600;padding:.35rem .4rem;border-bottom:1px solid var(--line);}
  td{padding:.3rem .4rem;vertical-align:top;}
  td input{padding:.4rem .5rem;font-size:.82rem;}
  .row-del{background:transparent;border:1px solid var(--line);color:var(--muted);border-radius:6px;cursor:pointer;
    width:30px;height:32px;font-size:1rem;line-height:1;transition:border-color .15s,color .15s;}
  .row-del:hover{border-color:#e25555;color:#e25555;}
  .btn{display:inline-flex;align-items:center;gap:.5rem;padding:.6rem 1.1rem;border:none;border-radius:8px;
    font-weight:600;font-size:.9rem;cursor:pointer;transition:filter .15s,border-color .15s,color .15s;}
  .btn-primary{background:linear-gradient(180deg,var(--ember),#d4520a);color:#fff;box-shadow:0 6px 18px rgba(255,100,0,.28);}
  .btn-primary:hover{filter:brightness(1.08);}
  .btn-ghost{background:transparent;color:var(--muted);border:1px solid var(--line);text-decoration:none;}
  .btn-ghost:hover{color:var(--gold-2);border-color:var(--gold);}
  .btn-add{background:rgba(0,0,0,.2);color:var(--ink);border:1px dashed var(--line);margin-top:.7rem;}
  .btn-add:hover{border-color:var(--ember);color:var(--gold-2);}
  .actions{display:flex;align-items:center;gap:.75rem;margin-top:.5rem;flex-wrap:wrap;}
  .actions .spacer{flex:1;}
  #msg{padding:.7rem 1rem;border-radius:8px;font-size:.85rem;margin-bottom:1.25rem;display:none;}
  #msg.ok{display:block;background:#1c3326;border:1px solid #2f7d4f;color:#9fe6b8;}
  #msg.err{display:block;background:#3a1f24;border:1px solid #8a3b46;color:#f3b2bc;}
  .note{font-size:.78rem;color:var(--muted);margin-top:1rem;line-height:1.5;}
  code{background:var(--inset);padding:.1rem .35rem;border-radius:4px;font-size:.85em;color:var(--gold-2);}
</style></head><body>
<div class="wrap">
  <header>
    <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.369A19.79 19.79 0 0 0 15.432 3c-.21.375-.45.88-.617 1.27a18.27 18.27 0 0 0-5.487 0C9.16 3.88 8.92 3.375 8.71 3a19.79 19.79 0 0 0-4.885 1.37C.992 8.842.27 13.2.5 17.49a19.95 19.95 0 0 0 6.063 3.058c.49-.67.927-1.382 1.302-2.13-.71-.267-1.39-.597-2.05-.984.172-.127.34-.26.502-.394a14.2 14.2 0 0 0 12.166 0c.164.137.332.27.502.394-.66.388-1.34.717-2.05.985.375.747.812 1.46 1.302 2.129a19.9 19.9 0 0 0 6.063-3.058c.27-4.964-.875-9.286-3.99-13.12ZM8.02 14.88c-1.183 0-2.157-1.085-2.157-2.42s.955-2.42 2.157-2.42c1.21 0 2.176 1.095 2.157 2.42 0 1.335-.955 2.42-2.157 2.42Zm7.96 0c-1.183 0-2.157-1.085-2.157-2.42s.955-2.42 2.157-2.42c1.21 0 2.176 1.095 2.157 2.42 0 1.335-.946 2.42-2.157 2.42Z"/></svg>
    <h1>Discord Auth — Configuration</h1>
  </header>
  <p class="sub">Editing <code>discord-auth.json</code>. Mappings, credentials, redirect URI, prompt and auto-match apply <strong>immediately</strong>; toggling <em>Enabled</em> and the <em>/join button</em> appearance take effect after a restart.</p>

  <div id="msg"></div>

  <div class="card">
    <h2>Discord Application</h2>
    <div class="field">
      <label class="toggle"><input type="checkbox" id="enabled"> <span>Enabled</span></label>
      <div class="hint">Turn the whole provider on or off.</div>
    </div>
    <div class="field">
      <label class="lbl" for="clientId">Client ID</label>
      <input type="text" id="clientId" autocomplete="off" spellcheck="false">
    </div>
    <div class="field">
      <label class="lbl" for="clientSecret">Client Secret</label>
      <input type="password" id="clientSecret" autocomplete="new-password" spellcheck="false">
      <div class="hint" id="secretHint"></div>
    </div>
    <div class="field">
      <label class="lbl" for="redirectUri">Redirect URI</label>
      <input type="text" id="redirectUri" autocomplete="off" spellcheck="false" placeholder="http://localhost:30000/discord/callback">
      <div class="hint">Must exactly match a redirect registered in the Discord Developer Portal. Leave blank to derive it from the request.</div>
    </div>
    <div class="field">
      <label class="lbl" for="prompt">OAuth Prompt</label>
      <select id="prompt">
        <option value="none">none — don't re-ask if already authorized</option>
        <option value="consent">consent — ask every time</option>
      </select>
    </div>
  </div>

  <div class="card">
    <h2>Login Page &amp; Matching</h2>
    <div class="field">
      <label class="toggle"><input type="checkbox" id="joinButton"> <span>Show "Sign in with Discord" button on /join</span></label>
    </div>
    <div class="field">
      <label class="lbl" for="joinButtonLabel">Button label</label>
      <input type="text" id="joinButtonLabel" spellcheck="false">
    </div>
    <div class="field">
      <label class="toggle"><input type="checkbox" id="hideDefaultLogin"> <span>Hide the default login form (UI only)</span></label>
    </div>
    <div class="field">
      <label class="toggle"><input type="checkbox" id="autoMatchByName"> <span>Auto-match Discord username to Foundry user name</span></label>
      <div class="hint">When a Discord account isn't in the mappings, fall back to matching its username against a Foundry user name.</div>
    </div>
  </div>

  <div class="card">
    <h2>Player Mappings</h2>
    <table>
      <thead><tr>
        <th>Discord ID</th><th>Discord Username</th><th>Foundry User (id or name)</th><th>Note</th><th></th>
      </tr></thead>
      <tbody id="mapBody"></tbody>
    </table>
    <button type="button" class="btn btn-add" id="addRow">+ Add mapping</button>
    <div class="hint" style="margin-top:.7rem;">Provide a Discord ID and/or username per row. Foundry target accepts a user <code>_id</code> or name; for a username-only row, leaving the target blank matches the same name.</div>
  </div>

  <div class="actions">
    <button type="button" class="btn btn-primary" id="save">Save configuration</button>
    <a class="btn btn-ghost" href="${escapeHtml(setupUrl)}">&larr; Back to Setup</a>
    <span class="spacer"></span>
    <a class="btn btn-ghost" href="${escapeHtml(statusUrl)}" target="_blank" rel="noopener">Status JSON</a>
  </div>

  <p class="note">This page is restricted to authenticated administrators. The Client Secret is never sent to your browser — leave it blank to keep the stored value.</p>
</div>

<script>
(function(){
  var SAVE_URL=${JSON.stringify(saveUrl)};
  var SECRET_SENTINEL=${JSON.stringify(SECRET_SENTINEL)};
  var SEED=${JSON.stringify(seed)};
  var $=function(id){return document.getElementById(id);};

  // Populate scalar fields.
  $("enabled").checked=SEED.enabled;
  $("clientId").value=SEED.clientId;
  $("redirectUri").value=SEED.redirectUri;
  $("prompt").value=SEED.prompt;
  $("joinButton").checked=SEED.joinButton;
  $("joinButtonLabel").value=SEED.joinButtonLabel;
  $("hideDefaultLogin").checked=SEED.hideDefaultLogin;
  $("autoMatchByName").checked=SEED.autoMatchByName;
  $("secretHint").textContent=SEED.hasSecret
    ? "A secret is stored. Leave blank to keep it, or type a new one to replace it."
    : "No secret stored yet. Enter your Discord application's Client Secret.";

  var mapBody=$("mapBody");
  function esc(v){return (v==null?"":String(v));}
  function addRow(m){
    m=m||{};
    var tr=document.createElement("tr");
    tr.innerHTML=
      '<td><input type="text" class="m-discordId" spellcheck="false"></td>'+
      '<td><input type="text" class="m-discordUsername" spellcheck="false"></td>'+
      '<td><input type="text" class="m-userId" spellcheck="false"></td>'+
      '<td><input type="text" class="m-note" spellcheck="false"></td>'+
      '<td><button type="button" class="row-del" title="Remove">\\u00d7</button></td>';
    tr.querySelector(".m-discordId").value=esc(m.discordId);
    tr.querySelector(".m-discordUsername").value=esc(m.discordUsername);
    tr.querySelector(".m-userId").value=esc(m.userId);
    tr.querySelector(".m-note").value=esc(m.note);
    tr.querySelector(".row-del").addEventListener("click",function(){tr.remove();});
    mapBody.appendChild(tr);
  }
  (SEED.mappings.length?SEED.mappings:[{}]).forEach(addRow);
  $("addRow").addEventListener("click",function(){addRow({});});

  function collect(){
    var mappings=[];
    mapBody.querySelectorAll("tr").forEach(function(tr){
      mappings.push({
        discordId:tr.querySelector(".m-discordId").value.trim(),
        discordUsername:tr.querySelector(".m-discordUsername").value.trim(),
        userId:tr.querySelector(".m-userId").value.trim(),
        note:tr.querySelector(".m-note").value.trim()
      });
    });
    var secret=$("clientSecret").value;
    return {
      enabled:$("enabled").checked,
      clientId:$("clientId").value.trim(),
      clientSecret:secret?secret:SECRET_SENTINEL,
      redirectUri:$("redirectUri").value.trim(),
      prompt:$("prompt").value,
      joinButton:$("joinButton").checked,
      joinButtonLabel:$("joinButtonLabel").value.trim(),
      hideDefaultLogin:$("hideDefaultLogin").checked,
      autoMatchByName:$("autoMatchByName").checked,
      mappings:mappings
    };
  }

  function showMsg(ok,text){
    var el=$("msg");
    el.className=ok?"ok":"err";
    el.textContent=text;
    window.scrollTo({top:0,behavior:"smooth"});
  }

  $("save").addEventListener("click",function(){
    var btn=$("save");
    btn.disabled=true;btn.textContent="Saving\\u2026";
    fetch(SAVE_URL,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(collect())
    }).then(function(r){return r.json().then(function(j){return {status:r.status,body:j};});})
      .then(function(res){
        if(res.status===200&&res.body.ok){
          showMsg(true,"Saved \\u2014 "+res.body.mappings+" mapping(s). Mappings/credentials apply now; restart for Enabled and /join button changes.");
          $("clientSecret").value="";
          $("secretHint").textContent="A secret is stored. Leave blank to keep it, or type a new one to replace it.";
        } else {
          showMsg(false,res.body.error||("Save failed ("+res.status+")."));
        }
      }).catch(function(e){ showMsg(false,"Network error: "+e.message); })
      .then(function(){ btn.disabled=false;btn.textContent="Save configuration"; });
  });
})();
</script>
</body></html>`;
}
