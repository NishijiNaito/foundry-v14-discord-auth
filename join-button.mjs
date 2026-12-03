/**
 * Discord Login Provider — "/join" page button injection.
 *
 * Inserts a small <script> into the /join page HTML that renders a
 * "Sign in with Discord" button. No core template files are modified; the
 * snippet is appended to the response body, and if injection can't hook in the
 * direct /discord/login link still works.
 */

import { TAG } from "./config.mjs";

/**
 * Insert a script into the /join page HTML that renders a "Sign in with
 * Discord" button. The button is injected once the client-side join form is
 * present in the DOM (watched via MutationObserver), keeping us decoupled from
 * Foundry's client rendering.
 * @returns {boolean} Whether the response hook was installed.
 */
export function injectJoinButton(express, logger, loginPath, cfg) {
  try {
    const appRouter = express.app.router ?? express.app._router;
    if ( !appRouter?.stack ) return false;

    // Foundry mounts all of its routes on a single sub-router; find it.
    const layer = appRouter.stack.find(l => l.handle && Array.isArray(l.handle.stack));
    const sub = layer?.handle;
    if ( !sub ) return false;

    const isJoin = req => req.method === "GET"
      && /\/join\/?$/.test(String(req.path || req.url).split("?")[0]);
    const snippet = buildJoinButtonScript(loginPath, cfg);

    // Wrap res.send for /join requests so we can append our snippet to the HTML.
    sub.use((req, res, next) => {
      if ( !isJoin(req) ) return next();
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

    // Move our interceptor to the front of the sub-router so it wraps res.send
    // before the JoinView handler renders and sends the page.
    sub.stack.unshift(sub.stack.pop());
    return true;
  } catch ( err ) {
    logger.warn(`${TAG} Join-button injection failed: ${err?.message || err}`);
    return false;
  }
}

/** Build the inline <script> that draws and wires the Discord login button. */
function buildJoinButtonScript(loginPath, cfg = {}) {
  const label = (cfg.joinButtonLabel ?? "Sign in with Discord")
    .replace(/<\/?script/gi, "").replace(/[<>]/g, "");
  const url = JSON.stringify(loginPath);
  const text = JSON.stringify(label);
  const hideForm = cfg.hideDefaultLogin === true;
  return `<script>
(function(){
  var LOGIN_URL=${url}, LABEL=${text}, HIDE_FORM=${hideForm};
  var LOGO='<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.369A19.79 19.79 0 0 0 15.432 3c-.21.375-.45.88-.617 1.27a18.27 18.27 0 0 0-5.487 0C9.16 3.88 8.92 3.375 8.71 3a19.79 19.79 0 0 0-4.885 1.37C.992 8.842.27 13.2.5 17.49a19.95 19.95 0 0 0 6.063 3.058c.49-.67.927-1.382 1.302-2.13-.71-.267-1.39-.597-2.05-.984.172-.127.34-.26.502-.394a14.2 14.2 0 0 0 12.166 0c.164.137.332.27.502.394-.66.388-1.34.717-2.05.985.375.747.812 1.46 1.302 2.129a19.9 19.9 0 0 0 6.063-3.058c.27-4.964-.875-9.286-3.99-13.12ZM8.02 14.88c-1.183 0-2.157-1.085-2.157-2.42s.955-2.42 2.157-2.42c1.21 0 2.176 1.095 2.157 2.42 0 1.335-.955 2.42-2.157 2.42Zm7.96 0c-1.183 0-2.157-1.085-2.157-2.42s.955-2.42 2.157-2.42c1.21 0 2.176 1.095 2.157 2.42 0 1.335-.946 2.42-2.157 2.42Z"/></svg>';
  function build(){
    if(document.getElementById("discord-login-area")) return true;
    var sel=document.querySelector('form[name="join"] select[name="userId"], select[name="userId"], select[name="userid"]');
    if(!sel) return false;
    var form=sel.closest("form");
    if(!form) return false;
    var wrap=document.createElement("div");
    wrap.id="discord-login-area";
    wrap.style.cssText="display:flex;flex-direction:column;gap:8px;margin-top:10px;";
    if(!HIDE_FORM){
      var div=document.createElement("div");
      div.textContent="\\u2014 or \\u2014";
      div.style.cssText="text-align:center;opacity:.6;font-size:12px;text-transform:uppercase;letter-spacing:1px;";
      wrap.appendChild(div);
    }
    var btn=document.createElement("button");
    btn.type="button";
    btn.id="discord-login-btn";
    btn.innerHTML=LOGO+'<label style="cursor:pointer;margin:0;">'+LABEL+'</label>';
    btn.style.cssText="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:10px 14px;background:#5865F2;color:#fff;border:none;border-radius:6px;font-weight:600;cursor:pointer;flex:0 0 auto;";
    btn.onmouseenter=function(){btn.style.background="#4752c4";};
    btn.onmouseleave=function(){btn.style.background="#5865F2";};
    btn.addEventListener("click",function(){window.location.href=LOGIN_URL;});
    wrap.appendChild(btn);
    var footer=form.querySelector(".form-footer");
    if(footer&&footer.parentNode) footer.parentNode.insertBefore(wrap,footer.nextSibling);
    else form.appendChild(wrap);
    if(HIDE_FORM){
      // Hide the native userid/password fields and submit button, leaving only Discord.
      form.querySelectorAll(".form-group, .form-footer").forEach(function(el){ el.style.display="none"; });
    }
    return true;
  }
  function start(){
    build();
    // Keep watching for the lifetime of the page: Foundry re-renders the join
    // form whenever a user joins/leaves (via socket updates), which wipes out
    // our injected button. Re-run build() on every mutation so the button is
    // restored. build() is a no-op when the button is already present, so this
    // neither duplicates the button nor loops on its own mutations.
    var obs=new MutationObserver(function(){ build(); });
    obs.observe(document.body||document.documentElement,{childList:true,subtree:true});
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start);
  else start();
})();
</script>`;
}
