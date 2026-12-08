/* Dumpling feedback widget. One script tag, nothing to install.
 *   <script src="https://YOUR-DUMPLING/widget.js" data-key="dmp_..." data-app="chalk" async></script>
 * Adds a Feedback button. Sends the person's own words to Dumpling, with the page,
 * their browser, recent console errors and failed requests attached, so they never
 * have to type them. They can add a screenshot and mark it up before sending.
 * Optional:
 *   data-target="#el"   mounts it inside an element instead of the page corner
 *   data-replay="on"    keeps a replay of the last minute of the visit (Team plan and up).
 *                       Every input is masked, and nothing leaves the page until they press Send.
 * Libraries for screenshots and replay load from the same Dumpling host, only when needed,
 * so a site's content security policy only has to allow that one origin. */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var key = script.getAttribute("data-key") || "";
  var app = script.getAttribute("data-app") || "this app";
  var host = script.getAttribute("data-host") || new URL(script.src).origin;
  var target = script.getAttribute("data-target");
  var replayWanted = script.getAttribute("data-replay") === "on";

  var LIB = {
    shot: host + "/vendor/modern-screenshot-4.7.0.js",
    record: host + "/vendor/rrweb-record-2.4.0.js",
  };
  // Kept in step with src/lib/media.ts. A whole send stays under 4.5MB.
  var CAP = { shotBytes: 1000000, shotWidth: 1600, console: 50, network: 30, line: 500, url: 300, replayBytes: 2500000 };
  var load = function (u) { return import(u); };

  // ---------- what the page did: console, errors, failed requests ----------
  // Installed once per page, even if the script is included twice.
  var cap = window.__dumplingCapture;
  if (!cap) {
    cap = window.__dumplingCapture = { logs: [], net: [], errors: [], quiet: 0, fetch: window.fetch };
    var fmt = function (x) {
      if (x instanceof Error) return (x.name || "Error") + ": " + x.message;
      if (typeof x === "string") return x;
      try { return JSON.stringify(x); } catch (e) { return String(x); }
    };
    var log = function (level, parts) {
      var msg = Array.prototype.map.call(parts, fmt).join(" ").slice(0, CAP.line);
      if (!msg) return;
      cap.logs.push({ t: Date.now(), level: level, msg: msg });
      if (cap.logs.length > CAP.console) cap.logs.shift();
    };
    var err = function (msg) { cap.errors.push(msg); cap.errors = cap.errors.slice(-3); };
    ["error", "warn"].forEach(function (level) {
      var orig = console[level];
      if (typeof orig !== "function") return;
      console[level] = function () {
        try { log(level, arguments); } catch (e) {}
        return orig.apply(this, arguments);
      };
    });
    window.addEventListener("error", function (e) {
      if (e.target && e.target !== window) return; // a failed image or script: the network log has it
      var m = String(e.message || e.error || "Error");
      err(m);
      log("error", [m + (e.filename ? " (" + String(e.filename).split(/[?#]/)[0].split("/").pop() + ":" + e.lineno + ")" : "")]);
    }, true);
    window.addEventListener("unhandledrejection", function (e) {
      var m = String((e.reason && e.reason.message) || e.reason || "Unhandled promise rejection");
      err(m);
      log("error", ["Unhandled rejection: " + m]);
    });

    // Failed requests only, and never the query string: it often holds tokens.
    var bare = function (u) {
      try { var x = new URL(u, location.href); return ((x.origin === location.origin ? "" : x.origin) + x.pathname).slice(0, CAP.url); }
      catch (e) { return String(u).split(/[?#]/)[0].slice(0, CAP.url); }
    };
    var rec = function (method, url, status, t0) {
      if (cap.quiet || String(url).indexOf(host + "/api/") === 0) return;
      cap.net.push({ t: Date.now(), method: String(method || "GET").toUpperCase().slice(0, 10), url: bare(url), status: status, ms: Date.now() - t0 });
      if (cap.net.length > CAP.network) cap.net.shift();
    };
    if (typeof cap.fetch === "function") {
      window.fetch = function (input, init) {
        var t0 = Date.now();
        var method = (init && init.method) || (input && typeof input === "object" && input.method) || "GET";
        var url = typeof input === "string" ? input : (input && input.url) || String(input);
        return cap.fetch.apply(this, arguments).then(function (r) {
          if (r.status >= 400) rec(method, url, r.status, t0);
          return r;
        }, function (e) { rec(method, url, 0, t0); throw e; });
      };
    }
    if (window.XMLHttpRequest) {
      var XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) { this.__dmp = { method: method, url: url }; return XO.apply(this, arguments); };
      XMLHttpRequest.prototype.send = function () {
        var x = this, d = x.__dmp;
        if (d) {
          d.t0 = Date.now();
          x.addEventListener("loadend", function () { if (x.status === 0 || x.status >= 400) rec(d.method, d.url, x.status, d.t0); });
        }
        return XS.apply(this, arguments);
      };
    }
  }

  // ---------- the last minute, as a replay (opt-in by the site) ----------
  // Two 30-second pieces: a new one starts with a full snapshot, the oldest is dropped.
  var replay = { on: false, segs: [[]], failed: false };
  function startReplay() {
    load(LIB.record).then(function (m) {
      m.record({
        emit: function (ev, isCheckout) {
          // A checkout starts with a Meta event (type 4); its full snapshot follows in the same piece.
          if (isCheckout && ev.type === 4) { replay.segs.push([]); if (replay.segs.length > 2) replay.segs.shift(); }
          replay.segs[replay.segs.length - 1].push(ev);
        },
        checkoutEveryNms: 30000,
        maskAllInputs: true,
        blockSelector: "[data-dumpling-widget]",
        recordCanvas: false,
        collectFonts: false,
      });
      replay.on = true;
    }).catch(function () { replay.failed = true; });
  }
  function replayEvents() {
    if (!replay.on) return null;
    var segs = replay.segs.filter(function (s) { return s.length; });
    while (segs.length) {
      var evs = [].concat.apply([], segs);
      if (JSON.stringify(evs).length <= CAP.replayBytes) return evs.length > 2 ? evs : null;
      segs = segs.slice(1);
    }
    return null;
  }
  if (replayWanted && !window.__dumplingReplay) {
    window.__dumplingReplay = true;
    (window.requestIdleCallback || function (f) { setTimeout(f, 800); })(startReplay);
  }

  // ---------- the widget ----------
  var mountAt = (target && document.querySelector(target)) || document.body;
  // One widget per place, even if an app includes the script twice.
  for (var i = 0; i < mountAt.children.length; i++) if (mountAt.children[i].hasAttribute("data-dumpling-widget")) return;
  var hostEl = document.createElement("div");
  hostEl.setAttribute("data-dumpling-widget", "");
  hostEl.style.cssText = target ? "position:absolute;inset:0;pointer-events:none;z-index:5" : "position:fixed;inset:auto 20px 20px auto;z-index:2147483000";
  mountAt.appendChild(hostEl);
  var root = hostEl.attachShadow({ mode: "open" });

  var INK = "#1b1c20", MUTE = "#8b8d97", LINE = "#dedee3", ACCENT = "#ea6a32";
  root.innerHTML =
    '<style>' +
    ':host{all:initial}*{box-sizing:border-box;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}' +
    '.wrap{position:' + (target ? "absolute;right:16px;bottom:16px" : "relative") + ';display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:auto}' +
    '.fab{display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 14px;border:0;border-radius:8px;background:' + INK + ';color:#fff;font-size:13px;font-weight:500;cursor:pointer;box-shadow:0 4px 14px rgba(16,17,20,.22)}' +
    '.fab:hover{background:#2b2c33}' +
    '.card{width:340px;max-width:calc(100vw - 40px);padding:14px;border-radius:12px;background:#fff;color:' + INK + ';box-shadow:0 0 0 1px rgba(16,17,20,.08),0 16px 40px -12px rgba(16,17,20,.28)}' +
    '.top{display:flex;align-items:center;justify-content:space-between;font-size:13.5px;font-weight:600}' +
    '.x{border:0;background:none;color:' + MUTE + ';font-size:18px;line-height:1;cursor:pointer;padding:2px 4px;border-radius:6px}.x:hover{background:#f2f2f4}' +
    '.seg{display:grid;grid-template-columns:repeat(3,1fr);gap:0;margin-top:10px;padding:2px;border-radius:8px;background:#f2f2f4}' +
    '.seg button{height:26px;border:0;border-radius:6px;background:transparent;font-size:12.5px;font-weight:500;color:#5d5f69;cursor:pointer}' +
    '.seg button.on{background:#fff;color:' + INK + ';box-shadow:0 0 0 1px ' + LINE + ',0 1px 2px rgba(16,17,20,.06)}' +
    'textarea,input.name{width:100%;margin-top:8px;border:0;border-radius:8px;padding:8px 10px;font-size:13px;line-height:1.45;color:' + INK + ';background:#fff;box-shadow:inset 0 0 0 1px ' + LINE + ';outline:none;resize:none}' +
    'textarea{height:88px}textarea:focus,input.name:focus{box-shadow:inset 0 0 0 1px ' + ACCENT + '}' +
    '.shotrow{display:flex;align-items:center;gap:8px;margin-top:8px;min-height:30px}' +
    '.ghost{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:0;border-radius:8px;background:#fff;color:' + INK + ';font-size:12.5px;font-weight:500;cursor:pointer;box-shadow:inset 0 0 0 1px ' + LINE + '}' +
    '.ghost:hover{background:#f6f6f7}.ghost:disabled{opacity:.6;cursor:default}' +
    '.thumb{position:relative;width:64px;height:40px;flex:none;border-radius:6px;overflow:hidden;box-shadow:0 0 0 1px ' + LINE + ';cursor:pointer;padding:0;border:0;background:#f2f2f4}' +
    '.thumb img{display:block;width:100%;height:100%;object-fit:cover}' +
    '.link{border:0;background:none;padding:0;color:#5d5f69;font-size:12px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}' +
    '.incl{margin-top:10px;padding:8px 10px;border-radius:8px;background:#f6f6f7;font-size:11.5px;color:#5d5f69;line-height:1.45}' +
    '.incl b{font-weight:500;color:' + INK + '}' +
    '.incl label{display:flex;align-items:center;gap:6px;margin-top:4px;cursor:pointer}' +
    '.incl input{margin:0;accent-color:' + ACCENT + '}' +
    '.foot{display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-top:10px}' +
    '.send{height:30px;padding:0 12px;border:0;border-radius:8px;background:' + ACCENT + ';color:#fff;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap}' +
    '.send:disabled{opacity:.5;cursor:default}' +
    '.ok{display:flex;gap:10px;align-items:flex-start;margin-top:10px;font-size:13px;line-height:1.5;color:#5d5f69}' +
    '.tick{display:grid;place-items:center;width:22px;height:22px;flex:none;border-radius:50%;background:#4cb782;color:#fff;font-size:13px}' +
    '.err{margin-top:8px;font-size:12px;color:#d4483a}' +
    '.brand{margin-top:10px;font-size:11px;color:#a3a5ad;text-align:right}' +
    // the screenshot editor
    '.ed{position:fixed;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px;background:rgba(16,17,20,.62);pointer-events:auto}' +
    '.bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;padding:6px;border-radius:10px;background:#fff;box-shadow:0 0 0 1px rgba(16,17,20,.08),0 10px 30px -10px rgba(16,17,20,.4)}' +
    '.bar .sep{width:1px;height:20px;background:' + LINE + ';margin:0 4px}' +
    '.tool{height:30px;padding:0 10px;border:0;border-radius:7px;background:transparent;color:#5d5f69;font-size:12.5px;font-weight:500;cursor:pointer}' +
    '.tool:hover{background:#f2f2f4}.tool.on{background:' + INK + ';color:#fff}' +
    '.tool.primary{background:' + ACCENT + ';color:#fff}.tool:disabled{opacity:.45;cursor:default}' +
    '.stage{position:relative;max-width:100%;max-height:calc(100vh - 120px);line-height:0;border-radius:8px;overflow:hidden;box-shadow:0 20px 50px -12px rgba(0,0,0,.5)}' +
    '.stage canvas{display:block;max-width:calc(100vw - 40px);max-height:calc(100vh - 120px);cursor:crosshair;touch-action:none}' +
    '.hint{font-size:12px;color:#fff;opacity:.85}' +
    '</style>' +
    '<div class="wrap"><div class="card" hidden role="dialog" aria-label="Send feedback"></div><button class="fab" type="button" aria-haspopup="dialog">' +
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5.2c-5.3 0-9 4.6-9 8.9 0 2.6 2 4.6 4.6 4.6h8.8c2.6 0 4.6-2 4.6-4.6 0-4.3-3.7-8.9-9-8.9z"/><path d="M12 5.2c-1 2.6-2.9 4.6-5.6 5.6M12 5.2v6M12 5.2c1 2.6 2.9 4.6 5.6 5.6"/></svg>Feedback</button></div>';

  var card = root.querySelector(".card");
  var fab = root.querySelector(".fab");
  var kind = "problem";
  // What this note will carry. Kept while the card is open, cleared after sending.
  var draft = { text: "", name: "", shot: null, base: null, shapes: [], logs: true, replay: true };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }

  function form() {
    var errs = cap.logs.filter(function (l) { return l.level === "error"; }).length;
    var warns = cap.logs.length - errs;
    var fails = cap.net.length;
    var bits = [];
    if (errs) bits.push(plural(errs, "error"));
    if (warns) bits.push(plural(warns, "warning"));
    if (fails) bits.push(plural(fails, "failed request"));
    card.innerHTML =
      '<div class="top"><span>Tell the ' + esc(app) + ' team</span><button class="x" aria-label="Close">×</button></div>' +
      '<div class="seg" role="radiogroup">' +
      ["problem", "idea", "praise"].map(function (k) { return '<button type="button" data-k="' + k + '" class="' + (k === kind ? "on" : "") + '">' + { problem: "Problem", idea: "Idea", praise: "Praise" }[k] + "</button>"; }).join("") +
      "</div>" +
      '<textarea placeholder="What happened? Your own words are perfect."></textarea>' +
      '<input class="name" placeholder="Your name (optional)">' +
      '<div class="shotrow">' +
      (draft.shot
        ? '<button class="thumb" type="button" aria-label="Edit the screenshot"><img alt="" src="' + draft.shot + '"></button><button class="link edit" type="button">Mark it up</button><button class="link drop" type="button">Remove</button>'
        : '<button class="ghost add" type="button"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/></svg>Add screenshot</button>') +
      "</div>" +
      '<div class="incl"><b>Attached for you:</b> this page and your browser' +
      (bits.length ? '<label><input type="checkbox" class="t-logs"' + (draft.logs ? " checked" : "") + '> What the app logged: ' + bits.join(", ") + "</label>" : "") +
      (replay.on ? '<label><input type="checkbox" class="t-replay"' + (draft.replay ? " checked" : "") + '> A replay of the last minute, with typing hidden</label>' : "") +
      "</div>" +
      '<div class="foot"><button class="send" disabled>Send</button></div>' +
      '<div class="err" hidden></div><div class="brand">Read by a person · Dumpling</div>';

    var ta = card.querySelector("textarea"), name = card.querySelector("input.name"), send = card.querySelector(".send"), err = card.querySelector(".err");
    ta.value = draft.text; name.value = draft.name;
    send.disabled = ta.value.trim().length < 2;
    card.querySelector(".x").onclick = close;
    card.querySelectorAll(".seg button").forEach(function (b) {
      b.onclick = function () { kind = b.getAttribute("data-k"); card.querySelectorAll(".seg button").forEach(function (x) { x.className = x === b ? "on" : ""; }); };
    });
    ta.oninput = function () { draft.text = ta.value; send.disabled = ta.value.trim().length < 2; };
    name.oninput = function () { draft.name = name.value; };
    var tl = card.querySelector(".t-logs"), tr = card.querySelector(".t-replay");
    if (tl) tl.onchange = function () { draft.logs = tl.checked; };
    if (tr) tr.onchange = function () { draft.replay = tr.checked; };
    var add = card.querySelector(".add");
    if (add) add.onclick = function () {
      add.disabled = true;
      add.lastChild.textContent = "Taking it…";
      takeShot().then(function (url) { draft.base = url; draft.shapes = []; draft.shot = url; editor(); })
        .catch(function () {
          form();
          var e2 = card.querySelector(".err");
          e2.textContent = "The screenshot didn’t work on this page. You can still send your note.";
          e2.hidden = false;
        });
    };
    var edit = function () { editor(); };
    if (card.querySelector(".thumb")) card.querySelector(".thumb").onclick = edit;
    if (card.querySelector(".edit")) card.querySelector(".edit").onclick = edit;
    if (card.querySelector(".drop")) card.querySelector(".drop").onclick = function () { draft.shot = draft.base = null; draft.shapes = []; form(); };
    send.onclick = function () {
      send.disabled = true; send.textContent = "Sending…"; err.hidden = true;
      cap.fetch.call(window, host + "/api/intake", { method: "POST", headers: { "content-type": "application/json" }, body: body(ta.value, name.value) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.message || "That didn’t send."); return j; }); })
        .then(function (j) { draft = { text: "", name: "", shot: null, base: null, shapes: [], logs: true, replay: true }; done(j.message); })
        .catch(function (e) { err.textContent = e.message || "That didn’t send. Try again."; err.hidden = false; send.disabled = false; send.textContent = "Send"; });
    };
    setTimeout(function () { ta.focus(); }, 30);
  }

  // Times are sent as "ms before sending", so they read the same on any clock.
  function body(text, name) {
    var now = Date.now();
    var rel = function (list) { return list.map(function (e) { var o = {}; for (var k in e) o[k] = e[k]; o.t = e.t - now; return o; }); };
    var att = {};
    if (draft.shot) att.screenshot = draft.shot;
    if (draft.logs && cap.logs.length) att.console = rel(cap.logs);
    if (draft.logs && cap.net.length) att.network = rel(cap.net);
    // The page without its query string, which often holds tokens. A "#/route" is kept: it says where they were.
    var page = location.origin + location.pathname + (/^#\//.test(location.hash) ? location.hash.split("?")[0] : "");
    var b = { key: key, text: text, kind: kind, name: name, page: page, userAgent: navigator.userAgent, errors: cap.errors, attachments: att };
    var ev = draft.replay ? replayEvents() : null;
    if (ev) {
      att.replay = ev;
      var s = JSON.stringify(b);
      if (s.length < 4300000) return s;
      delete att.replay;
    }
    return JSON.stringify(b);
  }

  // ---------- screenshot ----------
  // The visible part of the page, without the widget, at most 1600px wide and 1MB.
  function takeShot() {
    var w = window.innerWidth, h = window.innerHeight;
    var scale = Math.min(window.devicePixelRatio || 1, CAP.shotWidth / w);
    cap.quiet++;
    hostEl.style.visibility = "hidden";
    return load(LIB.shot).then(function (lib) {
      return lib.domToCanvas(document.documentElement, {
        width: w, height: h, scale: scale,
        backgroundColor: "#ffffff",
        style: { transform: "translate(" + -window.scrollX + "px," + -window.scrollY + "px)", transformOrigin: "0 0" },
        filter: function (n) { return n !== hostEl && !(n.nodeType === 1 && n.hasAttribute && n.hasAttribute("data-dumpling-widget")); },
        onCloneNode: function (n) { if (n.querySelectorAll) n.querySelectorAll('input[type="password"]').forEach(function (i) { i.value = ""; i.setAttribute("value", ""); }); },
        timeout: 8000,
      });
    }).then(function (canvas) { return encode(canvas); })
      .finally(function () { cap.quiet--; hostEl.style.visibility = ""; });
  }

  function encode(canvas) {
    var q = 0.82, c = canvas;
    for (var tries = 0; tries < 6; tries++) {
      var url = c.toDataURL("image/jpeg", q);
      if (url.length * 0.75 <= CAP.shotBytes) return url;
      if (q > 0.62) { q -= 0.1; continue; }
      var d = document.createElement("canvas");
      d.width = Math.round(c.width * 0.75); d.height = Math.round(c.height * 0.75);
      d.getContext("2d").drawImage(c, 0, 0, d.width, d.height);
      c = d;
    }
    return c.toDataURL("image/jpeg", 0.6);
  }

  // ---------- mark it up: box, arrow, redact ----------
  function editor() {
    var ed = document.createElement("div");
    ed.className = "ed";
    ed.setAttribute("role", "dialog");
    ed.setAttribute("aria-label", "Mark up the screenshot");
    ed.innerHTML =
      '<div class="bar">' +
      '<button class="tool on" data-t="box" type="button">Box</button>' +
      '<button class="tool" data-t="arrow" type="button">Arrow</button>' +
      '<button class="tool" data-t="redact" type="button" title="Hide something private">Hide</button>' +
      '<span class="sep"></span>' +
      '<button class="tool undo" type="button">Undo</button>' +
      '<button class="tool remove" type="button">Remove</button>' +
      '<button class="tool primary done" type="button">Done</button>' +
      '</div><div class="stage"><canvas></canvas></div><div class="hint">Drag to draw. Hide covers anything private with a solid block.</div>';
    root.appendChild(ed);
    var tool = "box", shapes = draft.shapes.slice(), cur = null;
    var cv = ed.querySelector("canvas"), ctx = cv.getContext("2d"), img = new Image();
    var undo = ed.querySelector(".undo");
    img.onload = function () { cv.width = img.naturalWidth; cv.height = img.naturalHeight; draw(); };
    img.src = draft.base;
    function line() { return Math.max(3, Math.round(cv.width / 400)); }
    function paint(c, s) {
      var x = Math.min(s.x0, s.x1), y = Math.min(s.y0, s.y1), w = Math.abs(s.x1 - s.x0), h = Math.abs(s.y1 - s.y0);
      if (s.t === "redact") { c.fillStyle = "#111214"; c.fillRect(x, y, w, h); return; }
      c.strokeStyle = ACCENT; c.fillStyle = ACCENT; c.lineWidth = line(); c.lineJoin = "round"; c.lineCap = "round";
      if (s.t === "box") { c.strokeRect(x, y, w, h); return; }
      var a = Math.atan2(s.y1 - s.y0, s.x1 - s.x0), head = line() * 5;
      c.beginPath(); c.moveTo(s.x0, s.y0); c.lineTo(s.x1 - Math.cos(a) * head * 0.6, s.y1 - Math.sin(a) * head * 0.6); c.stroke();
      c.beginPath(); c.moveTo(s.x1, s.y1);
      c.lineTo(s.x1 - head * Math.cos(a - 0.45), s.y1 - head * Math.sin(a - 0.45));
      c.lineTo(s.x1 - head * Math.cos(a + 0.45), s.y1 - head * Math.sin(a + 0.45));
      c.closePath(); c.fill();
    }
    function draw() {
      ctx.drawImage(img, 0, 0);
      shapes.concat(cur ? [cur] : []).forEach(function (s) { paint(ctx, s); });
      undo.disabled = !shapes.length;
    }
    function at(e) {
      var r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
    }
    cv.addEventListener("pointerdown", function (e) { var p = at(e); cur = { t: tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", function (e) { if (!cur) return; var p = at(e); cur.x1 = p.x; cur.y1 = p.y; draw(); });
    cv.addEventListener("pointerup", function () {
      if (cur && Math.abs(cur.x1 - cur.x0) + Math.abs(cur.y1 - cur.y0) > 6) shapes.push(cur);
      cur = null; draw();
    });
    ed.querySelectorAll("[data-t]").forEach(function (b) {
      b.onclick = function () { tool = b.getAttribute("data-t"); ed.querySelectorAll("[data-t]").forEach(function (x) { x.className = "tool" + (x === b ? " on" : ""); }); };
    });
    undo.onclick = function () { shapes.pop(); draw(); };
    function finish(keep) {
      document.removeEventListener("keydown", keys, true);
      ed.remove();
      if (keep === "drop") { draft.shot = draft.base = null; draft.shapes = []; }
      else if (keep) { draft.shapes = shapes; cur = null; draw(); draft.shot = shapes.length ? encode(cv) : draft.base; }
      form();
    }
    function keys(e) {
      if (e.key === "Escape") { e.stopPropagation(); finish(false); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); shapes.pop(); draw(); }
    }
    document.addEventListener("keydown", keys, true);
    ed.querySelector(".remove").onclick = function () { finish("drop"); };
    ed.querySelector(".done").onclick = function () { finish(true); };
    ed.querySelector(".done").focus();
  }

  function done(msg) {
    card.innerHTML = '<div class="top"><span>Sent</span><button class="x" aria-label="Close">×</button></div>' +
      '<div class="ok"><span class="tick">✓</span><span>' + esc(msg || "Thanks. A person on the team reads every note.") + "</span></div>";
    card.querySelector(".x").onclick = close;
  }
  function open() { kind = "problem"; form(); card.hidden = false; fab.setAttribute("aria-expanded", "true"); }
  function close() { card.hidden = true; fab.setAttribute("aria-expanded", "false"); }
  fab.onclick = function () { card.hidden ? open() : close(); };
  window.Dumpling = { open: open, close: close };
})();
