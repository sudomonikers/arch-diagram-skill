(function () {
  "use strict";
  var A = window.ARCH, ICONS = window.ICONS || {};
  var NS = "http://www.w3.org/2000/svg";
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- helpers ----------
  function S(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function H(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "onclick") e.addEventListener("click", attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function $(id) { return document.getElementById(id); }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function byId(list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; }
  function truncate(t, n) { t = t || ""; return t.length > n ? t.slice(0, n - 1) + "…" : t; }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // ---------- model ----------
  var N = byId(A.nodes), L = byId(A.layers), D = byId(A.domains), F = byId(A.features || []);
  var kids = {};
  A.nodes.forEach(function (n) { if (n.parent && N[n.parent]) (kids[n.parent] = kids[n.parent] || []).push(n.id); });
  function lineage(id) { var out = []; var n = N[id]; while (n && out.indexOf(n.id) < 0) { out.push(n.id); n = n.parent ? N[n.parent] : null; } return out; }
  function isAncestor(a, b) { return lineage(b).indexOf(a) > 0; }
  function descendants(id) { var out = []; (kids[id] || []).forEach(function (c) { out.push(c); out = out.concat(descendants(c)); }); return out; }
  function domainsOf(n) { return (n.domains && n.domains.length) ? n.domains : ["shared"]; }
  var edges = (A.edges || []).filter(function (e) { return N[e.from] && N[e.to] && !isAncestor(e.from, e.to) && !isAncestor(e.to, e.from); });
  var featuresByNode = {};
  (A.features || []).forEach(function (f) {
    f.steps.forEach(function (s) { [s.from, s.to].forEach(function (id) { (featuresByNode[id] = featuresByNode[id] || {})[f.id] = 1; }); });
  });
  var MODELS = A.models || [], RELS = A.relations || [], MD = byId(MODELS), modelsByStore = {}, featuresByModel = {};
  // events are contracts between services, so they get their own view; everything else is stored data
  function isEvent(id) { return MD[id] && MD[id].kind === "event"; }
  var EVENTS = MODELS.filter(function (m) { return m.kind === "event"; }), eventsByStore = {};
  MODELS.forEach(function (m) { if (m.kind === "event") (eventsByStore[m.store] = eventsByStore[m.store] || []).push(m); else (modelsByStore[m.store] = modelsByStore[m.store] || []).push(m); });
  function publishers(m) { return (m.usedBy || []).filter(function (u) { return u.access !== "read"; }); }
  function consumers(m) { return (m.usedBy || []).filter(function (u) { return u.access !== "write"; }); }
  (A.features || []).forEach(function (f) { f.steps.forEach(function (s) { (s.models || []).forEach(function (m) { (featuresByModel[m] = featuresByModel[m] || {})[f.id] = 1; }); }); });
  var KEYTAG = { primary: "PK", partition: "PK", sort: "SK", foreign: "FK", unique: "UQ", index: "IX" };
  // "HAS_PERSONALITY_TRAIT {value, confidence}": a relation's name with the properties it carries
  function relText(r, max) {
    var names = (r.fields || []).map(function (f) { return f.name; }), t = r.label || r.kind || "";
    if (!names.length) return t;
    max = max || 3;
    return t + " {" + names.slice(0, max).join(", ") + (names.length > max ? ", +" + (names.length - max) : "") + "}";
  }
  var RELKIND = { relationship: "relationship", "foreign-key": "foreign key", embedded: "embedded", reference: "reference by value" };
  function keysOf(f) { return !f.key ? [] : typeof f.key === "string" ? [f.key] : f.key; }

  var BOUNDS = A.boundaries || [], B = byId(BOUNDS), boundKids = {}, boundOfNode = {};
  BOUNDS.forEach(function (b) { if (b.parent && B[b.parent]) (boundKids[b.parent] = boundKids[b.parent] || []).push(b.id); (b.nodes || []).forEach(function (n) { boundOfNode[n] = b.id; }); });
  var BOUND_COLORS = { internet: "#64748b", cloud: "#ea580c", account: "#ea580c", region: "#d97706", network: "#2563eb", subnet: "#0891b2", cluster: "#7c3aed", trust: "#dc2626", "third-party": "#9333ea", "on-prem": "#475569", other: "#64748b" };
  // boundaries of the same kind (several trust zones in one account) each get their own color
  var KIND_PALETTE = ["#dc2626", "#d97706", "#0d9488", "#2563eb", "#7c3aed", "#db2777"], kindSeen = {}, autoColor = {};
  BOUNDS.forEach(function (b) {
    var k = b.kind || "other", n = kindSeen[k] = (kindSeen[k] || 0) + 1;
    var same = BOUNDS.filter(function (x) { return (x.kind || "other") === k; }).length;
    autoColor[b.id] = same > 1 ? KIND_PALETTE[(n - 1) % KIND_PALETTE.length] : (BOUND_COLORS[k] || "#64748b");
  });
  function boundColor(b) { return b.color || autoColor[b.id] || "#64748b"; }
  function boundChain(nodeId) { var l = lineage(nodeId), b = boundOfNode[l[l.length - 1]], out = []; while (b && out.indexOf(b) < 0) { out.push(b); b = B[b].parent; } return out; }
  function inBound(nodeId, bid) { return boundChain(nodeId).indexOf(bid) >= 0; }
  function boundMembers(bid) { return A.nodes.filter(function (n) { return inBound(n.id, bid); }); }
  // an edge crosses a boundary when exactly one end is inside it
  function crossings(bid) { return edges.map(function (e, i) { return i; }).filter(function (i) { return inBound(edges[i].from, bid) !== inBound(edges[i].to, bid); }); }
  function leafBound(nodeId) { return boundChain(nodeId)[0] || null; }
  function boundDepth(bid) { var d = 0, b = B[bid]; while (b && b.parent && B[b.parent] && d < 9) { d++; b = B[b.parent]; } return d; }

  function featureDomains(f) { return !f.domain ? [] : typeof f.domain === "string" ? [f.domain] : f.domain; }

  // ---------- docs: the repo's markdown, embedded at build time ----------
  var DOCS = window.DOCS || {}, DOC_IDS = (A.docs || []).map(function (d) { return d.id; }).filter(function (id) { return DOCS[id]; });
  var DOC_KINDS = [["overview", "Overview"], ["architecture", "Architecture"], ["data-model", "Data model"], ["decision", "Decisions"], ["guide", "Guides"], ["readme", "Code READMEs"]];
  function slug(t) { return String(t || "").toLowerCase().replace(/[`*_]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function headingsOf(text) {
    var out = [];
    String(text).split("\n").forEach(function (l) { var m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l); if (m) out.push({ depth: m[1].length, text: m[2].replace(/`/g, ""), slug: slug(m[2]) }); });
    return out;
  }
  // a backticked name or path in a doc that the diagram knows: a doc, a model or event, a node, or a file a node lives in
  var fileOwners = [];
  A.nodes.forEach(function (n) {
    (n.evidence || []).forEach(function (e) { fileOwners.push({ file: e.file, node: n.id, depth: lineage(n.id).length }); });
  });
  function resolveTerm(raw) {
    var t = String(raw || "").trim();
    if (!t || t.length < 3 || /\s{2,}/.test(t)) return null;
    if (/\.md$/.test(t)) { var d = DOC_IDS.filter(function (id) { var f = DOCS[id].file; return f === t || f.slice(-t.length - 1) === "/" + t; })[0]; return d ? { type: "doc", id: d } : null; }
    var m = MODELS.filter(function (x) { return x.label === t; })[0]; if (m) return { type: "model", id: m.id };
    var n = A.nodes.filter(function (x) { return x.id === t || x.label === t; })[0]; if (n) return { type: "node", id: n.id };
    if (t.indexOf("/") >= 0 || /\.(tf|rs|ts|tsx|js|py|go|java|cypher|sql|ya?ml|json)$/.test(t)) {
      var dir = /\/$/.test(t), hits = fileOwners.filter(function (o) { return dir ? (o.file.indexOf(t) === 0 || o.file.indexOf("/" + t) >= 0) : (o.file === t || o.file.slice(-t.length - 1) === "/" + t); });
      if (hits.length) { hits.sort(function (a, b) { return a.depth - b.depth; }); return { type: "node", id: hits[0].node }; }
    }
    return null;
  }
  // which docs mention each node or model, and under which heading: the automatic half of the doc links
  var mentionsOf = {};
  DOC_IDS.forEach(function (id) {
    var section = null;
    DOCS[id].text.split("\n").forEach(function (l) {
      var h = /^#{2,6}\s+(.*?)\s*#*$/.exec(l); if (h) { section = h[1].replace(/`/g, ""); return; }
      var re = /`([^`\n]+)`/g, mm;
      while ((mm = re.exec(l))) {
        var r = resolveTerm(mm[1]); if (!r || r.type === "doc") continue;
        var key = r.type + ":" + r.id, list = mentionsOf[key] = mentionsOf[key] || [];
        if (!list.some(function (x) { return x.doc === id && x.section === section; })) list.push({ doc: id, section: section });
      }
    });
  });

  function members(type, id) {
    return A.nodes.filter(function (n) {
      if (type === "layer") return n.layer === id;
      return domainsOf(n).indexOf(id) >= 0;
    });
  }

  // ---------- layout (ELK, computed once; the diagram never moves) ----------
  var CARD_W = 184, CARD_H = 52, CHIP_W = 150, CHIP_H = 32;
  // two canvases share the drawing and animation code: the architecture and the boundaries. useCanvas points these at one
  var pos = {}, routes = [], svg, world, nodeEls = {}, edgeEls = [], overlayEl, view, C = null;
  function makeCanvas(name, id) {
    var el = $(id), q = function (c) { return el.querySelector("." + c); };
    return { name: name, svg: el, world: q("world"), groupsLayer: q("groups"), edgesLayer: q("edges"), nodesLayer: q("nodes"), overlay: q("overlay"),
      pos: {}, routes: [], nodeEls: {}, edgeEls: [], groups: [], view: { x: 20, y: 20, k: 1 }, ready: null };
  }
  function useCanvas(c) { C = c; pos = c.pos; routes = c.routes; nodeEls = c.nodeEls; edgeEls = c.edgeEls; svg = c.svg; world = c.world; view = c.view; overlayEl = c.overlay; }

  var backwards = [];
  function rank(id) { var l = lineage(id); var i = A.layers.map(function (x) { return x.id; }).indexOf(N[l[l.length - 1]].layer); return i < 0 ? A.layers.length : i; }
  function layout(c, withBounds) {
    function mk(n) {
      if (kids[n.id]) return { id: n.id, layoutOptions: { "elk.padding": "[top=50,left=14,bottom=12,right=12]" }, children: kids[n.id].map(function (c) { return mk(N[c]); }) };
      return { id: n.id, width: n.parent ? CHIP_W : CARD_W, height: n.parent ? CHIP_H : CARD_H };
    }
    var graph = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered", "elk.direction": A.direction || "RIGHT", "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.edgeRouting": "ORTHOGONAL", "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
        "elk.layered.spacing.nodeNodeBetweenLayers": "60", "elk.spacing.nodeNode": "18", "elk.spacing.edgeEdge": "9",
        "elk.spacing.edgeNode": "16", "elk.layered.spacing.edgeNodeBetweenLayers": "16", "elk.layered.spacing.edgeEdgeBetweenLayers": "9",
        "elk.json.edgeCoords": "ROOT", "elk.json.shapeCoords": "ROOT"
      },
      children: withBounds ? boundTree(mk) : A.nodes.filter(function (n) { return !n.parent || !N[n.parent]; }).map(mk),
      // every edge points downstream in layer order for layout, so the diagram reads left to right (UI, edge, API,
      // messaging, workers, data...) and back edges such as a CDN serving its app don't flip the order
      edges: edges.map(function (e, i) { var b = backwards[i] = rank(e.from) > rank(e.to); return { id: "e" + i, sources: [b ? e.to : e.from], targets: [b ? e.from : e.to] }; })
    };
    return new ELK().layout(graph).then(function (r) {
      (function walk(g) {
        (g.children || []).forEach(function (k) {
          if (k.id.indexOf("b:") === 0) c.groups.push({ id: k.id.slice(2), x: k.x, y: k.y, w: k.width, h: k.height });
          else c.pos[k.id] = { x: k.x, y: k.y, w: k.width, h: k.height, shape: kids[k.id] ? "compound" : (N[k.id].parent ? "chip" : "card") };
          walk(k);
        });
        (g.edges || []).forEach(function (e) {
          var i = +e.id.slice(1), s = e.sections && e.sections[0];
          if (s) { c.routes[i] = [s.startPoint].concat(s.bendPoints || [], [s.endPoint]).map(function (p) { return { x: p.x, y: p.y }; }); if (backwards[i]) c.routes[i].reverse(); }
        });
      })(r);
    });
  }
  // boundaries become nested boxes, each holding its nodes; nodes in no boundary sit outside them all
  function boundTree(mk) {
    function box(b) {
      return { id: "b:" + b.id, layoutOptions: { "elk.padding": "[top=40,left=18,bottom=18,right=18]" },
        children: (boundKids[b.id] || []).map(function (k) { return box(B[k]); })
          .concat((b.nodes || []).filter(function (n) { return N[n] && !N[n].parent; }).map(function (n) { return mk(N[n]); })) };
    }
    return BOUNDS.filter(function (b) { return !b.parent || !B[b.parent]; }).map(box)
      .concat(A.nodes.filter(function (n) { return !n.parent && !boundOfNode[n.id]; }).map(mk));
  }
  function drawGroups(c) {
    clear(c.groupsLayer);
    c.groups.slice().sort(function (a, b) { return boundDepth(a.id) - boundDepth(b.id); }).forEach(function (gr) {
      var b = B[gr.id], color = boundColor(b);
      var g = S("g", { "class": "bound", "data-id": b.id }, c.groupsLayer);
      g.addEventListener("click", function (ev) { ev.stopPropagation(); select({ type: "boundary", id: b.id }); });
      S("rect", { "class": "area", x: gr.x, y: gr.y, width: gr.w, height: gr.h, rx: 14, fill: color, stroke: color }, g);
      S("text", { "class": "blabel", x: gr.x + 14, y: gr.y + 22, fill: color }, g).textContent = b.label;
      S("text", { "class": "bkind", x: gr.x + gr.w - 14, y: gr.y + 22, fill: color, "text-anchor": "end" }, g).textContent = b.kind || "";
      S("title", {}, g).textContent = b.label + (b.description ? " \u2014 " + b.description : "");
    });
  }

  // orthogonal polyline with rounded corners
  function pathD(pts, radius) {
    radius = radius == null ? 9 : radius;
    if (!pts || pts.length < 2) return "";
    var d = "M" + pts[0].x + "," + pts[0].y;
    for (var i = 1; i < pts.length - 1; i++) {
      var p = pts[i - 1], c = pts[i], n = pts[i + 1];
      var d1 = Math.hypot(c.x - p.x, c.y - p.y), d2 = Math.hypot(n.x - c.x, n.y - c.y);
      var r = Math.min(radius, d1 / 2, d2 / 2);
      if (r < 0.5) { d += " L" + c.x + "," + c.y; continue; }
      var a = { x: c.x + (p.x - c.x) / d1 * r, y: c.y + (p.y - c.y) / d1 * r }, b = { x: c.x + (n.x - c.x) / d2 * r, y: c.y + (n.y - c.y) / d2 * r };
      d += " L" + a.x + "," + a.y + " Q" + c.x + "," + c.y + " " + b.x + "," + b.y;
    }
    var last = pts[pts.length - 1];
    return d + " L" + last.x + "," + last.y;
  }

  // ---------- drawing ----------
  function iconHref(n) { return ICONS[n.icon] || ICONS["generic/service"] || ""; }

  function drawNodes(c) {
    var layer = c.nodesLayer; clear(layer); var nodeEls = c.nodeEls = {}, pos = c.pos;
    var depth = function (n) { return lineage(n.id).length; };
    A.nodes.slice().sort(function (a, b) { return depth(a) - depth(b); }).forEach(function (n) {
      var p = pos[n.id]; if (!p) return;
      var g = S("g", { "class": "node " + p.shape + (n.external ? " external" : ""), "data-id": n.id, transform: "translate(" + p.x + "," + p.y + ")" }, layer);
      g.addEventListener("click", function (ev) { ev.stopPropagation(); select({ type: "node", id: n.id }); });
      S("title", {}, g).textContent = n.label + (n.description ? " — " + n.description : "");
      var color = (L[n.layer] || { color: "#94a3b8" }).color;
      S("rect", { "class": "box", width: p.w, height: p.h, rx: p.shape === "chip" ? 7 : 10 }, g);
      if (p.shape === "chip") {
        S("rect", { x: 0, y: 0, width: 3, height: p.h, rx: 1.5, fill: color }, g);
        S("image", { href: iconHref(n), x: 9, y: (p.h - 18) / 2, width: 18, height: 18 }, g);
        S("text", { "class": "label", x: 33, y: p.h / 2 + 4 }, g).textContent = truncate(n.label, 19);
      } else {
        var compound = p.shape === "compound";
        S("rect", { x: 0, y: 8, width: 3.5, height: compound ? 34 : p.h - 16, rx: 1.75, fill: color }, g);
        S("image", { href: iconHref(n), x: 12, y: compound ? 9 : (p.h - 34) / 2, width: 34, height: 34 }, g);
        var ty = compound ? 24 : p.h / 2 - 2;
        S("text", { "class": "label", x: 56, y: ty }, g).textContent = truncate(n.label, 20);
        S("text", { "class": "kind", x: 56, y: ty + 15 }, g).textContent = truncate(n.kindLabel || "", 27);
      }
      nodeEls[n.id] = g;
    });
  }

  function drawEdges(c) {
    var layer = c.edgesLayer; clear(layer); var edgeEls = c.edgeEls = [], routes = c.routes;
    edges.forEach(function (e, i) {
      var pts = routes[i]; if (!pts) return;
      var g = S("g", { "class": "edge " + (e.mode || "sync") }, layer);
      var d = pathD(pts);
      S("path", { "class": "hit", d: d }, g);
      var line = S("path", { "class": "line", d: d, "marker-end": "url(#arrow)" }, g);
      S("title", {}, g).textContent = N[e.from].label + " → " + N[e.to].label + (e.label ? ": " + e.label : "");
      g.addEventListener("click", function (ev) { ev.stopPropagation(); select({ type: "edge", id: String(i) }); });
      edgeEls[i] = { e: e, g: g, line: line };
    });
  }

  // ---------- state ----------
  var TABS = { layer: "Layers", domain: "Domains", feature: "Features" };
  var VIEWS = { arch: "Architecture" };
  if (Object.keys(modelsByStore).length) VIEWS.data = "Data";
  if (EVENTS.length) VIEWS.events = "Events";
  if (DOC_IDS.length) VIEWS.docs = "Docs";
  var state = { view: "arch", tab: "layer", sel: null, step: null, query: "", dataQuery: "", er: null, erGroup: null, dir: "both", openGroups: {}, doc: null, docSec: null };
  var anim = null;

  function readHash() {
    var h = {}; location.hash.replace(/^#/, "").split("&").forEach(function (kv) { var p = kv.split("="); if (p[0]) h[p[0]] = decodeURIComponent(p[1] || ""); });
    state.sel = null; state.step = null;
    if (TABS[h.tab]) state.tab = h.tab;
    state.view = VIEWS[h.view] ? h.view : "arch";
    state.bounds = !!(BOUNDS.length && (h.b === "1" || /^boundary:/.test(h.sel || "")));
    if (h.sel) { var p = h.sel.split(":"); state.sel = { type: p[0], id: p.slice(1).join(":") }; if (TABS[p[0]]) state.tab = p[0]; }
    if (h.step) state.step = parseInt(h.step, 10);
    state.dir = h.dir === "in" || h.dir === "out" ? h.dir : "both";
    state.er = h.er && modelsByStore[h.er] ? h.er : null; state.erGroup = h.erg || null;
    state.doc = h.doc && DOCS[h.doc] ? h.doc : null; state.docSec = h.sec || null;
  }
  function writeHash() {
    var parts = ["view=" + state.view];
    if (state.view === "arch") { parts.push("tab=" + state.tab); if (state.bounds) parts.push("b=1"); }
    if (state.sel) parts.push("sel=" + encodeURIComponent(state.sel.type + ":" + state.sel.id));
    if (state.step != null) parts.push("step=" + state.step);
    if (state.sel && state.sel.type === "node" && state.dir !== "both") parts.push("dir=" + state.dir);
    if (state.view === "docs" && state.doc) { parts.push("doc=" + encodeURIComponent(state.doc)); if (state.docSec) parts.push("sec=" + encodeURIComponent(state.docSec)); }
    if (state.er && state.view === "data") { parts.push("er=" + encodeURIComponent(state.er)); if (state.erGroup) parts.push("erg=" + encodeURIComponent(state.erGroup)); }
    history.replaceState(null, "", "#" + parts.join("&"));
  }

  // ---------- which edge carries a feature step ----------
  function stepRoute(s) {
    if (s.from === s.to) return null;
    var lf = lineage(s.from), lt = lineage(s.to), best = null, bestScore = -1;
    edges.forEach(function (e, i) {
      if (!routes[i]) return;
      var fwd = lf.indexOf(e.from) >= 0 && lt.indexOf(e.to) >= 0, rev = lf.indexOf(e.to) >= 0 && lt.indexOf(e.from) >= 0;
      if (!fwd && !rev) return;
      var score = (fwd ? 2 : 0) + (e.from === s.from || e.to === s.from ? 1 : 0) + (e.to === s.to || e.from === s.to ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = { i: i, fwd: fwd }; }
    });
    if (!best) return null;
    var e = edges[best.i], pts = routes[best.i].slice();
    var startNode = best.fwd ? e.from : e.to, endNode = best.fwd ? e.to : e.from;
    if (!best.fwd) pts.reverse();
    if (startNode !== s.from && pos[s.from]) pts = connector(pos[s.from], pts[0]).reverse().concat(pts.slice(1));
    if (endNode !== s.to && pos[s.to]) pts = pts.slice(0, -1).concat(connector(pos[s.to], pts[pts.length - 1]));
    return { pts: pts, edge: best.i };
  }
  // from a point on a parent's border to one of its components, through the parent's padding
  function connector(c, b) {
    var cy = c.y + c.h / 2;
    if (b.x <= c.x) return [b, { x: b.x + 7, y: b.y }, { x: b.x + 7, y: cy }, { x: c.x, y: cy }];
    if (b.x >= c.x + c.w) return [b, { x: b.x - 7, y: b.y }, { x: b.x - 7, y: cy }, { x: c.x + c.w, y: cy }];
    var cx = c.x + c.w / 2;
    return [b, { x: cx, y: b.y }, { x: cx, y: b.y < c.y ? c.y : c.y + c.h }];
  }

  // ---------- what a selection lights up ----------
  function cssVar(name, fallback) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; }
  function selection() {
    var sel = state.sel; if (!sel) return null;
    var focus = {}, edgeSet = {}, color = cssVar("--accent", "#2563eb");
    function touching() { edges.forEach(function (e, i) { if (focus[e.from] || focus[e.to]) edgeSet[i] = 1; }); }
    if (sel.type === "layer" && L[sel.id]) { members("layer", sel.id).forEach(function (n) { focus[n.id] = 1; }); color = L[sel.id].color; touching(); }
    else if (sel.type === "domain" && (D[sel.id] || sel.id === "shared")) {
      members("domain", sel.id).forEach(function (n) { focus[n.id] = 1; });
      color = D[sel.id] ? D[sel.id].color : "#64748b";
      touching();
      // the domain's features show how requests reach it, through shared pieces like the CDN and the API host
      // the domain's features show how requests reach it, through shared infrastructure only: a hop that touches another
      // domain's own service (a cross-domain side effect) stays dark
      var mine = function (id) { return lineage(id).some(function (x) { var d = domainsOf(N[x]); return focus[x] || d.indexOf("shared") >= 0; }) && !lineage(id).some(function (x) { var d = domainsOf(N[x]); return !focus[x] && d.indexOf("shared") < 0 && d.indexOf(sel.id) < 0; }); };
      (A.features || []).forEach(function (f) { if (featureDomains(f).indexOf(sel.id) >= 0) f.steps.forEach(function (s) { var r = stepRoute(s); if (r && mine(edges[r.edge].from) && mine(edges[r.edge].to)) edgeSet[r.edge] = 1; }); });
    }
    // a node shows itself and its connections in the chosen direction (both by default), including its components'
    else if (sel.type === "node" && N[sel.id]) {
      focus[sel.id] = 1; descendants(sel.id).forEach(function (c) { focus[c] = 1; });
      edges.forEach(function (e, i) {
        if ((state.dir !== "in" && focus[e.from] && !focus[e.to]) || (state.dir !== "out" && focus[e.to] && !focus[e.from])) edgeSet[i] = 1;
      });
    }
    else if (sel.type === "edge" && edges[+sel.id]) { var e = edges[+sel.id]; focus[e.from] = focus[e.to] = 1; edgeSet[+sel.id] = 1; }
    else if (sel.type === "model" && MD[sel.id]) {
      var m = MD[sel.id], users = {};
      focus[m.store] = 1;
      (m.usedBy || []).forEach(function (u) { focus[u.node] = users[u.node] = 1; });
      edges.forEach(function (e, i) {
        if ((users[e.from] && lineage(e.to).indexOf(m.store) >= 0) || (users[e.to] && lineage(e.from).indexOf(m.store) >= 0)) edgeSet[i] = 1;
      });
      color = (N[m.store] && L[N[m.store].layer] || {}).color || color;
    }
    else if (sel.type === "boundary" && B[sel.id]) {
      boundMembers(sel.id).forEach(function (n) { focus[n.id] = 1; });
      crossings(sel.id).forEach(function (i) { edgeSet[i] = 1; });
      color = boundColor(B[sel.id]);
    }
    else if (sel.type === "feature" && F[sel.id]) {
      F[sel.id].steps.forEach(function (s) { focus[s.from] = focus[s.to] = 1; });
      color = cssVar("--flow", "#f97316");
    } else return null;
    var context = {};
    Object.keys(edgeSet).forEach(function (i) { context[edges[i].from] = context[edges[i].to] = 1; });
    Object.keys(focus).concat(Object.keys(context)).forEach(function (id) { lineage(id).slice(1).forEach(function (a) { context[a] = 1; }); });
    return { focus: focus, context: context, edges: Object.keys(edgeSet).map(Number).filter(function (i) { return routes[i]; }), color: color };
  }

  // how far each edge is from where the flow starts, so the animation runs in order
  function flowDepths(list) {
    var depth = {}, edgeDepth = {}, targeted = {};
    list.forEach(function (i) { [edges[i].to].concat(descendants(edges[i].to)).forEach(function (x) { targeted[x] = 1; }); });
    list.forEach(function (i) { var f = edges[i].from; if (!lineage(f).some(function (x) { return targeted[x]; })) depth[f] = 0; });
    if (!Object.keys(depth).length && list.length) depth[edges[list[0]].from] = 0;
    for (var pass = 0; pass < list.length + 2; pass++) {
      var changed = false;
      list.forEach(function (i) {
        var e = edges[i], d = null;
        lineage(e.from).forEach(function (x) { if (depth[x] != null && (d == null || depth[x] < d)) d = depth[x]; });
        if (d == null) return;
        if (edgeDepth[i] == null || d < edgeDepth[i]) { edgeDepth[i] = d; changed = true; }
        [e.to].concat(descendants(e.to)).forEach(function (x) { if (depth[x] == null || d + 1 < depth[x]) { depth[x] = d + 1; changed = true; } });
      });
      if (!changed) break;
    }
    var max = 0; list.forEach(function (i) { if (edgeDepth[i] != null) max = Math.max(max, edgeDepth[i]); });
    list.forEach(function (i) { if (edgeDepth[i] == null) edgeDepth[i] = max + 1; });
    return edgeDepth;
  }

  // ---------- highlight + animation ----------
  function applyHighlight(refocus) {
    stopAnim();
    if (state.view === "data") { renderPanel(); markSide(); writeHash(); erHighlight(); return; }
    if (state.view === "events") { renderPanel(); markSide(); writeHash(); evHighlight(); return; }
    if (state.view === "docs") { renderPanel(); markSide(); writeHash(); return; }
    if (!C || C.ready !== true) { renderPanel(); markSide(); writeHash(); return; }
    var sets = selection();
    var q = state.query.trim().toLowerCase();
    svg.classList.toggle("hl", !!sets);
    if (sets) svg.style.setProperty("--sel", sets.color);
    A.nodes.forEach(function (n) {
      var g = nodeEls[n.id]; if (!g) return;
      ["dim", "context", "focus", "match"].forEach(function (c) { g.classList.remove(c); });
      if (sets) g.classList.add(sets.focus[n.id] ? "focus" : sets.context[n.id] ? "context" : "dim");
      if (q && ((n.label || "") + " " + n.id + " " + (n.kindLabel || "")).toLowerCase().indexOf(q) >= 0) g.classList.add("match");
    });
    clear(overlayEl);
    renderPanel(); markSide(); writeHash();
    if (sets && state.sel.type === "feature") startFeature();
    else if (sets) startFlow(sets);
    if (refocus !== false) focusOn(sets);
    Array.prototype.forEach.call(C.groupsLayer.querySelectorAll(".bound"), function (g) {
      var on = !!(sets && state.sel.type === "boundary" && (g.getAttribute("data-id") === state.sel.id));
      g.classList.toggle("on", on); g.classList.toggle("dim", !!(sets && state.sel.type === "boundary" && !on && !inBoundTree(g.getAttribute("data-id"), state.sel.id)));
    });
  }
  function inBoundTree(a, b) { var x = B[a]; while (x) { if (x.id === b) return true; x = x.parent ? B[x.parent] : null; } x = B[b]; while (x) { if (x.id === a) return true; x = x.parent ? B[x.parent] : null; } return false; }

  // ---------- switching views ----------
  var archCanvas;
  function setView(v) {
    if (!VIEWS[v]) v = "arch";
    state.view = v;
    Array.prototype.forEach.call(document.querySelectorAll("#views button"), function (b) { b.classList.toggle("on", b.getAttribute("data-view") === v); });
    // the diagram is always laid out inside its boundaries; the toggle only shows or hides the boxes
    var withBounds = v === "arch" && state.bounds && BOUNDS.length > 0;
    archCanvas.svg.classList.toggle("off", v !== "arch");
    archCanvas.svg.classList.toggle("nobounds", !withBounds);
    var bt = $("btoggle");
    if (bt) { bt.style.display = v === "arch" ? "" : "none"; bt.classList.toggle("on", withBounds); bt.setAttribute("aria-pressed", String(withBounds)); bt.textContent = withBounds ? "Boundaries shown" : "Show boundaries"; }
    $("er").classList.toggle("open", v === "data");
    $("ev").classList.toggle("open", v === "events");
    $("docview").classList.toggle("open", v === "docs");
    $("zoom").style.display = v === "arch" ? "" : "none";
    buildSide();
    if (v === "events") { buildSide(); renderEvents(); applyHighlight(); return; }
    if (v === "docs") { if (!state.doc) state.doc = DOC_IDS[0]; buildSide(); renderDoc(); applyHighlight(); return; }
    if (v === "data") {
      var sm = state.sel && state.sel.type === "model" && !isEvent(state.sel.id) && MD[state.sel.id];
      if (sm) { if (state.er !== sm.store) state.erGroup = null; state.er = sm.store; if (!state.erGroup && sm.group) state.erGroup = sm.group; }
      if (!state.er) state.er = defaultStore();
      buildSide(); renderER(); applyHighlight(); return;
    }
    useCanvas(archCanvas);
    if (archCanvas.ready !== true) return;
    applyHighlight(true);
  }
  function setBounds(on) { state.bounds = !!on && BOUNDS.length > 0; setView("arch"); }
  function defaultStore() { var best = null; Object.keys(modelsByStore).forEach(function (k) { if (!best || modelsByStore[k].length > modelsByStore[best].length) best = k; }); return best; }

  // glide the view to what's lit, so it's readable; the layout itself never changes
  function focusOn(sets) {
    if (!C || C.ready !== true) return;
    if (!sets) { glide(fitView()); return; }
    var xs = [], ys = [];
    Object.keys(sets.focus).concat(Object.keys(sets.context)).forEach(function (id) {
      var p = pos[id]; if (!p || pos[id].shape === "compound" && !sets.focus[id]) return; xs.push(p.x, p.x + p.w); ys.push(p.y, p.y + p.h);
    });
    Array.prototype.forEach.call(overlayEl.querySelectorAll("path.trace"), function (el) { var b = el.getBBox(); xs.push(b.x, b.x + b.width); ys.push(b.y, b.y + b.height); });
    if (!xs.length) return;
    var b = { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys) };
    b.w = Math.max.apply(null, xs) - b.x; b.h = Math.max.apply(null, ys) - b.y;
    var whole = fitView(), r = svg.getBoundingClientRect(), pad = 48;
    var k = Math.max(whole.k, Math.min(1.25, (r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h));
    glide({ k: k, x: (r.width - b.w * k) / 2 - b.x * k, y: (r.height - b.h * k) / 2 - b.y * k });
  }
  var gliding = null;
  function glide(to) {
    var from = { x: view.x, y: view.y, k: view.k }, t0 = performance.now(), me = gliding = {};
    if (REDUCED) { view.x = to.x; view.y = to.y; view.k = to.k; applyView(); return; }
    (function step(now) {
      if (gliding !== me) return;
      var k = Math.min(1, (now - t0) / 650), e = ease(k);
      view.x = from.x + (to.x - from.x) * e; view.y = from.y + (to.y - from.y) * e; view.k = from.k + (to.k - from.k) * e;
      applyView();
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  function makeTrace(pts, mode) {
    var p = S("path", { "class": "trace " + (mode || "sync"), d: pathD(pts), "marker-end": "url(#arrow-sel)" }, overlayEl);
    return { el: p, len: p.getTotalLength(), pts: pts };
  }
  function setDrawn(t, k) { // k in [0,1]: how much of the path is drawn
    t.el.classList.remove("flowing");
    t.el.style.strokeDasharray = t.len + " " + t.len;
    t.el.style.strokeDashoffset = String(t.len * (1 - k));
  }
  function setFlowing(t) { t.el.style.strokeDasharray = ""; t.el.style.strokeDashoffset = ""; t.el.classList.add("flowing"); }
  function pulse(id) {
    var g = nodeEls[id]; if (!g) return;
    g.classList.remove("pulse"); void g.getBBox(); g.classList.add("pulse");
  }
  function stopAnim() { if (anim) anim.stopped = true; anim = null; updatePlay(); }
  function hide(dot) { dot.setAttribute("cx", -9999); dot.setAttribute("cy", -9999); }
  function at(dot, it, k) { var pt = it.el.getPointAtLength(it.len * k); dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y); }

  // layer / domain / node / edge: trace every path in flow order, then keep them flowing
  function startFlow(sets) {
    var depths = flowDepths(sets.edges), STAGE = 380, TRACE = 650, TRAVEL = 1100;
    var items = sets.edges.map(function (i) {
      var t = makeTrace(routes[i], edges[i].mode); t.depth = depths[i]; t.to = edges[i].to; t.done = false;
      t.dot = S("circle", { "class": "dot", r: 4 }, overlayEl); hide(t.dot);
      return t;
    });
    var maxDepth = items.reduce(function (a, t) { return Math.max(a, t.depth); }, 0);
    var traceEnd = maxDepth * STAGE + TRACE, cycle = (maxDepth + 1) * STAGE + TRAVEL + 600;
    var me = anim = { stopped: false };
    if (REDUCED) { items.forEach(function (t) { setFlowing(t); }); return; }
    items.forEach(function (t) { setDrawn(t, 0); });
    var t0 = performance.now();
    (function tick(now) {
      if (me.stopped) return;
      var t = now - t0;
      items.forEach(function (it) {
        var local = t - it.depth * STAGE;
        if (t < traceEnd + 50) {
          if (local < 0) { setDrawn(it, 0); hide(it.dot); }
          else if (local < TRACE) { var k = ease(local / TRACE); setDrawn(it, k); at(it.dot, it, k); }
          else if (!it.done) { it.done = true; setFlowing(it); hide(it.dot); pulse(it.to); }
        } else {
          if (!it.done) { it.done = true; setFlowing(it); }
          var lp = ((t - traceEnd) % cycle) - it.depth * STAGE;
          if (lp >= 0 && lp < TRAVEL) at(it.dot, it, lp / TRAVEL); else hide(it.dot);
        }
      });
      requestAnimationFrame(tick);
    })(t0);
  }

  // a feature: steps trace one after another; then a dot keeps running the whole flow
  var featureItems = [], fDot = null, fLabel = null;
  function startFeature() {
    var f = F[state.sel.id];
    featureItems = f.steps.map(function (s, i) {
      var r = stepRoute(s), it = r ? makeTrace(r.pts, s.mode) : { el: null, len: 0 };
      it.step = s;
      var bp;
      if (it.el) bp = it.el.getPointAtLength(it.len / 2);
      else { var p = pos[s.from]; bp = { x: p.x + p.w - 6, y: p.y + 6 }; }
      it.badge = S("g", { "class": "badge" }, overlayEl);
      S("circle", { cx: bp.x, cy: bp.y, r: 10 }, it.badge);
      S("text", { x: bp.x, y: bp.y }, it.badge).textContent = i + 1;
      it.badge.addEventListener("click", function (ev) { ev.stopPropagation(); goStep(i); });
      it.bp = bp;
      return it;
    });
    fDot = S("circle", { "class": "dot", r: 5 }, overlayEl); hide(fDot);
    fLabel = S("text", { "class": "elabel", x: -9999, y: -9999 }, overlayEl);
    if (state.step == null) play(true); else showStep(state.step);
  }
  function paintSteps(active) {
    featureItems.forEach(function (it, i) {
      it.badge.classList.toggle("later", active != null && i > active);
      if (!it.el) return;
      it.el.classList.toggle("later", active != null && i > active);
      it.el.classList.toggle("active", i === active);
    });
  }
  function showLabel(it) {
    if (!it) { fLabel.setAttribute("x", -9999); return; }
    fLabel.textContent = truncate(it.step.action, 48);
    fLabel.setAttribute("x", it.bp.x + 14); fLabel.setAttribute("y", it.bp.y - 12);
  }

  function showStep(i) {
    var me = anim = { stopped: false };
    featureItems.forEach(function (it) { it.badge.style.display = ""; });
    paintSteps(i);
    featureItems.forEach(function (it, j) { if (it.el) { if (j <= i) setFlowing(it); else setDrawn(it, 1); } });
    var cur = featureItems[i]; showLabel(cur);
    if (cur && !cur.el) pulse(cur.step.from);
    hide(fDot);
    if (REDUCED || !cur || !cur.el) return;
    var t0 = performance.now();
    (function tick(now) {
      if (me.stopped) return;
      var k = ((now - t0) % 1700) / 1300;
      if (k <= 1) at(fDot, cur, ease(k)); else hide(fDot);
      requestAnimationFrame(tick);
    })(t0);
  }

  function play(fromStart) {
    var me = anim = { stopped: false, playing: true }; updatePlay();
    var STEP = 1000, GAP = 350, LOOP = 900;
    var i = fromStart || state.step == null || state.step >= featureItems.length - 1 ? 0 : state.step + 1;
    featureItems.forEach(function (it, j) { it.badge.style.display = j < i ? "" : "none"; if (it.el) { if (j < i) setFlowing(it); else setDrawn(it, 0); } });
    paintSteps(null);
    if (REDUCED) { featureItems.forEach(function (it) { if (it.el) setFlowing(it); }); me.playing = false; updatePlay(); return; }
    var t0 = performance.now(), tracing = true;
    setStep(i);
    (function tick(now) {
      if (me.stopped) return;
      var t = now - t0;
      if (tracing) {
        var it = featureItems[i];
        if (t >= 0) {
          var k = Math.min(1, t / (it.el ? STEP : 450));
          if (it.el) { setDrawn(it, ease(k)); at(fDot, it, ease(k)); }
          showLabel(it); it.badge.style.display = "";
          if (k >= 1) {
            if (it.el) { setFlowing(it); pulse(it.step.to); } else pulse(it.step.from);
            hide(fDot);
            if (i < featureItems.length - 1) { i++; t0 = now + GAP; setStep(i); }
            else { tracing = false; me.playing = false; updatePlay(); showLabel(null); t0 = now; state.step = null; markStep(); writeHash(); }
          }
        }
      } else {
        // every step is drawn; a dot keeps running the whole flow in order
        var drawn = featureItems.filter(function (x) { return x.el; });
        var pos2 = t % (drawn.length * LOOP + 1200), j = Math.floor(pos2 / LOOP);
        if (j < drawn.length) at(fDot, drawn[j], (pos2 % LOOP) / LOOP); else hide(fDot);
      }
      requestAnimationFrame(tick);
    })(t0);
    function setStep(n) { state.step = n; markStep(); writeHash(); }
  }

  function goStep(i) {
    if (!state.sel || state.sel.type !== "feature") return;
    var f = F[state.sel.id]; if (!f) return;
    stopAnim();
    state.step = Math.max(0, Math.min(f.steps.length - 1, i));
    showStep(state.step); markStep(); writeHash();
  }
  function markStep() {
    Array.prototype.forEach.call(document.querySelectorAll(".steps li"), function (li) { li.classList.toggle("on", +li.getAttribute("data-i") === state.step); });
    var li = document.querySelector('.steps li[data-i="' + state.step + '"]'); if (li) li.scrollIntoView({ block: "nearest" });
  }
  function updatePlay() { var b = $("play"); if (b) b.textContent = anim && anim.playing ? "Pause" : "Play"; }
  function togglePlay() {
    if (anim && anim.playing) { var s = state.step; goStep(s == null ? 0 : s); return; }
    stopAnim(); play(false);
  }

  // ---------- selection ----------
  function select(sel) {
    var same = state.sel && sel && state.sel.type === sel.type && state.sel.id === sel.id;
    state.sel = same ? null : sel;
    state.step = null;
    if (sel && TABS[sel.type]) state.tab = sel.type;
    if (state.sel && state.sel.type === "boundary" && !state.bounds && BOUNDS.length) { state.bounds = true; buildSide(); setView("arch"); return; }
    if (state.sel && state.sel.type === "model" && isEvent(state.sel.id) && state.view === "data") { setView("events"); return; }
    if (state.sel && state.sel.type === "model" && !isEvent(state.sel.id) && state.view === "events") { setView("data"); return; }
    if (state.sel && state.sel.type === "model" && state.view === "data" && MD[state.sel.id] && MD[state.sel.id].store !== state.er) {
      state.er = MD[state.sel.id].store; state.erGroup = MD[state.sel.id].group || null; buildSide(); renderER(); applyHighlight(); return;
    }
    // picking a model from another group while one group is shown moves to that model's group, even when it's on the
    // canvas as context: a context box only shows the relations that reach the shown group, not all of its own
    if (state.sel && state.sel.type === "model" && state.view === "data" && state.erGroup && MD[state.sel.id] && MD[state.sel.id].group && MD[state.sel.id].group !== state.erGroup && !erCore[state.sel.id]) {
      state.erGroup = MD[state.sel.id].group; buildSide(); renderER(); applyHighlight(); return;
    }
    buildSide();
    applyHighlight();
  }

  // ---------- side bar ----------
  function buildSide() {
    var side = $("side"); clear(side);
    var sec = H("div", { "class": "sec" });
    if (state.view === "data") { side.appendChild(sec); dataList(sec); buildKeyLegend(side); return; }
    if (state.view === "events") { side.appendChild(sec); eventList(sec); return; }
    if (state.view === "docs") { side.appendChild(sec); docList(sec); return; }
    sec.appendChild(H("div", { "class": "tabs" }, Object.keys(TABS).map(function (t) {
      return H("button", { "class": state.tab === t ? "on" : "", text: TABS[t], onclick: function () { state.tab = t; buildSide(); writeHash(); } });
    })));
    side.appendChild(sec);
    if (state.tab === "feature") featureList(sec); else partList(sec);
    buildLegend(side);
  }
  function partList(sec) {
    var parts = state.tab === "layer"
      ? A.layers.filter(function (l) { return members("layer", l.id).length; })
      : A.domains.filter(function (d) { return members("domain", d.id).length; });
    parts.forEach(function (p) {
      var type = state.tab;
      sec.appendChild(H("button", { "class": "item", "data-sel": type + ":" + p.id, title: p.description || "", onclick: function () { select({ type: type, id: p.id }); } },
        [H("span", { "class": "sw", style: "background:" + p.color }), H("span", { text: p.label }), H("span", { "class": "count", text: String(members(type, p.id).length) })]));
    });
  }
  // a collapsible group in the side bar: a header that toggles the list under it. Remembers open or shut by key
  function fold(parent, key, headKids, openByDefault, onOpen) {
    var open = state.openGroups[key] != null ? state.openGroups[key] : !!openByDefault;
    var list = H("div", { "class": "fitems" + (open ? "" : " shut") });
    var head = H("button", { "class": "fhead", "aria-expanded": String(open), onclick: function () {
      open = !open; state.openGroups[key] = open; list.classList.toggle("shut", !open); head.setAttribute("aria-expanded", String(open));
      if (open && onOpen) onOpen();
    } }, [H("span", { "class": "chev", "aria-hidden": "true" })].concat(headKids));
    parent.appendChild(head); parent.appendChild(list);
    return list;
  }
  function filterBox(sec, placeholder, fill) {
    var input = H("input", { "class": "filter", type: "search", placeholder: placeholder, value: state.dataQuery });
    var box = H("div");
    input.addEventListener("input", function () { state.dataQuery = input.value; fill(box); });
    sec.appendChild(input); sec.appendChild(box); fill(box);
  }
  function matches(m, q) { return !q || [m.label, m.group, m.kind].concat((m.fields || []).map(function (f) { return f.name; })).join(" ").toLowerCase().indexOf(q) >= 0; }
  function modelItem(m, color, tag) {
    return H("button", { "class": "item", "data-sel": "model:" + m.id, title: m.description || "", onclick: function () { select({ type: "model", id: m.id }); } },
      [H("span", { "class": "sw", style: "background:" + color }), H("span", { "class": "mname", text: m.label }), H("span", { "class": "kindtag", text: tag })]);
  }
  function groupsOf(list) { var g = []; list.forEach(function (m) { if (g.indexOf(m.group || "") < 0) g.push(m.group || ""); }); return g; }

  // data: each store, then its groups, both collapsible; opening a store shows it on the canvas
  function dataList(sec) {
    filterBox(sec, "Filter models and fields", function (box) {
      clear(box);
      var q = state.dataQuery.trim().toLowerCase(), sel = state.sel && state.sel.type === "model" ? MD[state.sel.id] : null;
      A.nodes.filter(function (n) { return modelsByStore[n.id]; }).sort(function (a, b) { return modelsByStore[b.id].length - modelsByStore[a.id].length; }).forEach(function (store) {
        var list = modelsByStore[store.id].filter(function (m) { return matches(m, q); });
        if (!list.length) return;
        var color = (L[store.layer] || {}).color || "#64748b";
        var storeOpen = q ? true : (state.openGroups["data:" + store.id] != null ? null : state.er === store.id);
        var inner = fold(box, "data:" + store.id, [H("img", { src: iconHref(store), alt: "", "class": "sicon" }), H("span", { "class": "sname", text: store.label }), H("span", { "class": "count", text: String(list.length) })],
          storeOpen, function () { if (state.er !== store.id) openER(store.id, null); });
        if (q) { inner.classList.remove("shut"); inner.previousSibling.setAttribute("aria-expanded", "true"); }
        var groups = groupsOf(list);
        groups.forEach(function (g) {
          var items = list.filter(function (m) { return (m.group || "") === g; });
          var target = inner;
          if (g && groups.length > 1) {
            target = fold(inner, "data:" + store.id + ":" + g, [H("span", { "class": "mname", text: g }), H("span", { "class": "count", text: String(items.length) })],
              !!(sel && sel.store === store.id && (sel.group || "") === g));
            if (q) { target.classList.remove("shut"); target.previousSibling.setAttribute("aria-expanded", "true"); }
          }
          items.forEach(function (m) { target.appendChild(modelItem(m, color, m.kind || "")); });
        });
      });
      markSide();
    });
  }
  // events: grouped by source, each group collapsible; the tag shows publishers -> consumers
  function eventList(sec) {
    filterBox(sec, "Filter events and fields", function (box) {
      clear(box);
      var q = state.dataQuery.trim().toLowerCase(), sel = state.sel && state.sel.type === "model" ? MD[state.sel.id] : null;
      var list = EVENTS.filter(function (m) { return matches(m, q); });
      groupsOf(list).forEach(function (g) {
        var items = list.filter(function (m) { return (m.group || "") === g; });
        var target = fold(box, "ev:" + g, [H("span", { "class": "mname", text: g || "Events" }), H("span", { "class": "count", text: String(items.length) })],
          !!(sel && isEvent(sel.id) && (sel.group || "") === g));
        if (q) { target.classList.remove("shut"); target.previousSibling.setAttribute("aria-expanded", "true"); }
        items.forEach(function (m) {
          var color = (N[m.store] && L[N[m.store].layer] || {}).color || "#db2777";
          var item = modelItem(m, color, publishers(m).length + " \u2192 " + consumers(m).length);
          item.querySelector(".kindtag").title = publishers(m).length + " publishers, " + consumers(m).length + " consumers";
          target.appendChild(item);
        });
      });
      markSide();
    });
  }
  function buildKeyLegend(side) {
    var lg = H("div", { "class": "sec" }, [H("h2", { text: "Keys" })]);
    [["primary", "PK", "Primary or partition key"], ["sort", "SK", "Sort key"], ["foreign", "FK", "Foreign key or reference"], ["unique", "UQ", "Unique"], ["index", "IX", "Indexed"]].forEach(function (k) {
      lg.appendChild(H("div", { "class": "legend", style: "grid-template-columns:28px 1fr;margin-bottom:3px" }, [H("span", {}, [H("span", { "class": "keytag " + k[0], text: k[1] })]), H("span", { text: k[2] })]));
    });
    side.appendChild(lg); markSide();
  }
  function featureList(fs) {
    if (!(A.features || []).length) fs.appendChild(H("div", { "class": "empty", text: "No features traced yet." }));
    var groups = {};
    (A.features || []).forEach(function (f) { var ds = featureDomains(f); (ds.length ? ds : ["other"]).forEach(function (d) { (groups[d] = groups[d] || []).push(f); }); });
    var selected = state.sel && state.sel.type === "feature" && F[state.sel.id] ? featureDomains(F[state.sel.id]) : [];
    A.domains.map(function (d) { return d.id; }).concat(["other"]).forEach(function (did) {
      if (!groups[did]) return;
      var list = fold(fs, "feature:" + did, [H("span", { "class": "sw", style: "background:" + (D[did] ? D[did].color : "#94a3b8") }), H("span", { text: D[did] ? D[did].label : "Other" }), H("span", { "class": "count", text: String(groups[did].length) })],
        selected.indexOf(did) >= 0);
      groups[did].forEach(function (f) {
        list.appendChild(H("button", { "class": "item", "data-sel": "feature:" + f.id, title: f.summary || "", onclick: function () { select({ type: "feature", id: f.id }); } },
          [H("span", { "class": "sw", style: "background:var(--flow)" }), H("span", { text: f.label }), H("span", { "class": "count", text: f.steps.length + " steps" })]));
      });
    });
  }
  function buildLegend(side) {
    var lg = H("div", { "class": "sec" }, [H("h2", { text: "Connections" })]);
    var leg = H("div", { "class": "legend" });
    [["Request / response", ""], ["Event or message", "6 4"], ["Reads / writes data", "1.5 3"]].forEach(function (r) {
      var s = document.createElementNS(NS, "svg"); s.setAttribute("width", 36); s.setAttribute("height", 10);
      S("line", { x1: 0, y1: 5, x2: 36, y2: 5, stroke: "currentColor", "stroke-width": 1.6, "stroke-dasharray": r[1], "stroke-linecap": "round" }, s);
      leg.appendChild(s); leg.appendChild(H("span", { text: r[0] }));
    });
    lg.appendChild(leg); side.appendChild(lg);
    markSide();
  }
  function markSide() {
    var cb = $("clear"); if (cb) cb.disabled = !state.sel;
    var key = state.sel ? state.sel.type + ":" + state.sel.id : "";
    Array.prototype.forEach.call(document.querySelectorAll("#side .item"), function (b) { b.classList.toggle("on", b.getAttribute("data-sel") === key); });
  }

  // ---------- docs view ----------
  function openDoc(id, section) {
    if (!DOCS[id]) return;
    state.doc = id; state.docSec = section ? slug(section) : null; state.sel = null; state.step = null;
    if (state.view !== "docs") setView("docs"); else { buildSide(); renderDoc(); applyHighlight(); }
  }
  function docList(sec) {
    DOC_KINDS.forEach(function (k) {
      var ids = DOC_IDS.filter(function (id) { return DOCS[id].kind === k[0]; });
      if (!ids.length) return;
      var list = fold(sec, "docs:" + k[0], [H("span", { text: k[1] }), H("span", { "class": "count", text: String(ids.length) })], ids.indexOf(state.doc) >= 0 || k[0] === "overview");
      ids.forEach(function (id) {
        list.appendChild(H("button", { "class": "item" + (state.doc === id ? " on" : ""), title: DOCS[id].file, onclick: function () { openDoc(id, null); } },
          [H("span", { "class": "mname", text: DOCS[id].title.replace(/^ADR:\s*/, "") })]));
        if (state.doc === id) {
          var toc = H("div", { "class": "toc" });
          headingsOf(DOCS[id].text).filter(function (x) { return x.depth === 2 || x.depth === 3; }).forEach(function (x) {
            toc.appendChild(H("button", { "class": "h" + x.depth, text: x.text, onclick: function () { state.docSec = x.slug; scrollToSection(); writeHash(); } }));
          });
          list.appendChild(toc);
        }
      });
    });
  }
  function renderDoc() {
    var body = $("docbody"); clear(body);
    var d = DOCS[state.doc]; if (!d) return;
    var md = window.marked && (window.marked.parse ? window.marked : window.marked.marked);
    var html = md ? md.parse(d.text, { gfm: true }) : "<pre>" + d.text.replace(/[&<]/g, function (c) { return c === "&" ? "&amp;" : "&lt;"; }) + "</pre>";
    body.innerHTML = html;
    var h1 = body.querySelector("h1");
    var path = H("div", { "class": "docpath" }, [evLink({ file: d.file })]);
    if (h1) h1.parentNode.insertBefore(path, h1.nextSibling); else body.insertBefore(path, body.firstChild);
    Array.prototype.forEach.call(body.querySelectorAll("h1,h2,h3,h4,h5,h6"), function (h) { h.id = slug(h.textContent); });
    // backticked names the diagram knows become links into it
    Array.prototype.forEach.call(body.querySelectorAll("code"), function (c) {
      if (c.parentNode && c.parentNode.tagName === "PRE") return;
      var r = resolveTerm(c.textContent); if (!r) return;
      c.classList.add("mention"); c.title = r.type === "doc" ? "Open " + DOCS[r.id].title : "Show " + (r.type === "node" ? N[r.id].label : MD[r.id].label) + " on the diagram";
      c.addEventListener("click", function () { goTo(r); });
    });
    // links between docs stay in the viewer; links to code go to the repo
    Array.prototype.forEach.call(body.querySelectorAll("a[href]"), function (a) {
      var href = a.getAttribute("href"); if (/^(https?:|mailto:|#)/.test(href)) { if (!/^#/.test(href)) a.target = "_blank"; return; }
      var target = href.split("#")[0], frag = href.split("#")[1];
      var base = d.file.split("/").slice(0, -1), parts = target.split("/");
      parts.forEach(function (p) { if (p === "..") base.pop(); else if (p && p !== ".") base.push(p); });
      var full = base.join("/"), doc = DOC_IDS.filter(function (id) { return DOCS[id].file === full; })[0];
      if (doc) { a.href = "#"; a.addEventListener("click", function (ev) { ev.preventDefault(); openDoc(doc, frag || null); }); }
      else if (A.source && A.source.url) { a.href = A.source.url.replace(/\/$/, "") + "/blob/" + (A.source.ref || "main") + "/" + full; a.target = "_blank"; }
    });
    $("docview").scrollTop = 0;
    scrollToSection();
  }
  function scrollToSection() {
    if (!state.docSec) return;
    var el = $("docbody").querySelector("#" + CSS.escape(state.docSec)) || Array.prototype.filter.call($("docbody").querySelectorAll("h1,h2,h3,h4,h5,h6"), function (h) { return h.id.indexOf(state.docSec) === 0; })[0];
    if (!el) return;
    $("docview").scrollTop = el.offsetTop - 16;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  }
  // from a mention to the thing itself, in the view where it lives
  function goTo(r) {
    if (r.type === "doc") { openDoc(r.id, null); return; }
    if (r.type === "node") { state.sel = { type: "node", id: r.id }; state.step = null; setView("arch"); return; }
    if (r.type === "model") { state.sel = { type: "model", id: r.id }; state.step = null; setView(isEvent(r.id) ? "events" : "data"); }
  }
  // what a doc mentions, grouped, for the panel beside it
  function docMentions(id) {
    var seen = {}, out = [];
    var re = /`([^`\n]+)`/g, mm, text = DOCS[id].text;
    while ((mm = re.exec(text))) { var r = resolveTerm(mm[1]); if (r && r.type !== "doc" && !seen[r.type + r.id]) { seen[r.type + r.id] = 1; out.push(r); } }
    return out;
  }
  function linkedFrom(id) {
    var out = [];
    [["node", A.nodes], ["domain", A.domains], ["layer", A.layers], ["feature", A.features || []], ["model", MODELS], ["boundary", BOUNDS]].forEach(function (p) {
      p[1].forEach(function (x) { if ((x.docs || []).some(function (l) { return l.doc === id; })) out.push({ type: p[0], id: x.id, label: x.label }); });
    });
    return out;
  }
  // the docs and decisions about a selection: its own links first, then docs that mention it
  function docLinksFor(sel) {
    if (!sel || !DOC_IDS.length) return [];
    var src = { node: N, domain: D, layer: L, feature: F, model: MD, boundary: B }[sel.type];
    var own = src && src[sel.id] && src[sel.id].docs || [], out = [], seen = {};
    function add(l, auto) { var k = l.doc + "|" + (l.section || ""); if (!DOCS[l.doc] || seen[k]) return; seen[k] = 1; out.push({ doc: l.doc, section: l.section, auto: auto }); }
    own.forEach(function (l) { add(l, false); });
    (mentionsOf[sel.type + ":" + sel.id] || []).forEach(function (l) { add(l, true); });
    return out;
  }
  function docLinkList(list) {
    return H("ul", { "class": "doclinks" }, list.map(function (l) {
      return H("li", {}, [H("button", { "class": "linky", onclick: function () { openDoc(l.doc, l.section); } }, [DOCS[l.doc].title.replace(/^ADR:\s*/, ""), l.section ? H("span", { "class": "sec", text: " \u203a " + l.section }) : null])]);
    }));
  }
  function appendDocs(panel) {
    var links = docLinksFor(state.sel); if (!links.length) return;
    var decisions = links.filter(function (l) { return DOCS[l.doc].kind === "decision"; }), docs = links.filter(function (l) { return DOCS[l.doc].kind !== "decision"; });
    if (docs.length) { panel.appendChild(H("h4", { text: "Docs" })); panel.appendChild(docLinkList(docs.slice(0, 8))); }
    if (decisions.length) { panel.appendChild(H("h4", { text: "Decisions" })); panel.appendChild(docLinkList(decisions.slice(0, 6))); }
  }
  function docPanel(panel) {
    var d = DOCS[state.doc]; if (!d) return;
    panel.appendChild(H("h3", { text: d.title }));
    panel.appendChild(H("div", { "class": "kind", text: (DOC_KINDS.filter(function (k) { return k[0] === d.kind; })[0] || [0, d.kind])[1] }));
    panel.appendChild(H("p", {}, [evLink({ file: d.file })]));
    var from = linkedFrom(state.doc);
    if (from.length) {
      panel.appendChild(H("h4", { text: "About" }));
      var chip = function (x) {
        return H("button", { "class": "chip", onclick: function () {
          if (x.type === "model") goTo({ type: "model", id: x.id });
          else { state.sel = { type: x.type, id: x.id }; state.step = null; if (x.type === "layer" || x.type === "domain" || x.type === "feature") state.tab = x.type; setView("arch"); }
        } }, [x.label || x.id]);
      };
      // grouped by what they are, so a domain and a module with the same name read differently
      [["domain", "Domains"], ["layer", "Layers"], ["node", "Services and components"], ["feature", "Features"], ["model", "Data"], ["event", "Events"], ["boundary", "Boundaries"]].forEach(function (g) {
        var xs = from.filter(function (x) { return g[0] === "event" ? x.type === "model" && isEvent(x.id) : g[0] === "model" ? x.type === "model" && !isEvent(x.id) : x.type === g[0]; });
        if (!xs.length) return;
        panel.appendChild(H("div", { "class": "fgroup", text: g[1] }));
        panel.appendChild(H("div", { "class": "chips" }, xs.map(chip)));
      });
    }
    var ms = docMentions(state.doc);
    var groups = [["Services and components", ms.filter(function (r) { return r.type === "node"; })], ["Data", ms.filter(function (r) { return r.type === "model" && !isEvent(r.id); })], ["Events", ms.filter(function (r) { return r.type === "model" && isEvent(r.id); })]];
    groups.forEach(function (g) {
      if (!g[1].length) return;
      panel.appendChild(H("h4", { text: "Mentions: " + g[0].toLowerCase() }));
      panel.appendChild(H("div", { "class": "chips" }, g[1].map(function (r) { return H("button", { "class": "chip", onclick: function () { goTo(r); } }, [r.type === "node" ? N[r.id].label : MD[r.id].label]); })));
    });
  }

  // ---------- details panel ----------
  function evLink(ev) {
    var label = ev.file + (ev.line ? ":" + ev.line : "");
    var src = A.source || {};
    if (src.url) return H("a", { "class": "ev", href: src.url.replace(/\/$/, "") + "/blob/" + (src.ref || "main") + "/" + ev.file + (ev.line ? "#L" + ev.line : ""), target: "_blank", rel: "noopener", text: label });
    return H("span", { "class": "ev", text: label });
  }
  function evList(list) {
    if (!list || !list.length) return null;
    return H("ul", { "class": "plain" }, list.map(function (ev) { return H("li", {}, [evLink(ev), ev.note ? H("div", { text: ev.note }) : null]); }));
  }
  function nodeChip(id) {
    var n = N[id]; if (!n) return H("span", { text: id });
    return H("button", { "class": "chip", onclick: function () { select({ type: "node", id: id }); } }, [H("span", { "class": "sw", style: "background:" + ((L[n.layer] || {}).color || "#94a3b8") }), n.label]);
  }
  function partChip(type, id) {
    var p = type === "layer" ? L[id] : D[id];
    return H("button", { "class": "chip", onclick: function () { select({ type: type, id: id }); } },
      [H("span", { "class": "sw", style: "background:" + (p ? p.color : "#64748b") }), p ? p.label : (id === "shared" ? "Shared" : id)]);
  }
  function accessOf(m, node) { var u = (m.usedBy || []).filter(function (x) { return x.node === node; })[0]; return u ? u.access || "readwrite" : null; }
  function modelChip(id, note) {
    var m = MD[id]; if (!m) return H("span", { text: id });
    return H("button", { "class": "chip", title: m.kind || "", onclick: function () { select({ type: "model", id: id }); } },
      [H("span", { "class": "sw", style: "background:" + ((N[m.store] && L[N[m.store].layer] || {}).color || "#64748b"), "border-radius": "2px" }), m.label, note ? H("span", { "class": "access", text: note }) : null]);
  }
  function featureLinks(list) {
    return H("ul", { "class": "plain" }, list.map(function (f) { return H("li", {}, [H("button", { "class": "linky", text: f.label, onclick: function () { select({ type: "feature", id: f.id }); } })]); }));
  }

  function renderPanel() {
    if (state.view === "docs" && !state.sel) { var p0 = $("panel"); clear(p0); docPanel(p0); return; }
    renderPanelBody();
    if (state.sel) appendDocs($("panel"));
  }
  function renderPanelBody() {
    var panel = $("panel"); clear(panel);
    var sel = state.sel;
    if (!sel) {
      panel.appendChild(H("h3", { text: A.title }));
      if (A.summary) panel.appendChild(H("p", { text: A.summary }));
      panel.appendChild(H("h4", { text: "In this diagram" }));
      panel.appendChild(H("ul", { "class": "plain" }, [
        H("li", { text: A.nodes.filter(function (n) { return !n.parent; }).length + " services and resources, " + A.nodes.filter(function (n) { return n.parent; }).length + " code components" }),
        H("li", { text: edges.length + " connections" }),
        H("li", { text: A.layers.length + " layers, " + A.domains.length + " domains" }),
        H("li", { text: (A.features || []).length + " traced features" })]));
      panel.appendChild(H("p", { "class": "empty", text: {
        arch: "Pick a layer or a domain to light up its services and watch requests flow through them, or a feature to trace it step by step.",
        data: "Pick a store to see its models, and a model to see its fields, relations and who reads and writes it.",
        events: "Each event sits between the services that publish it (left) and the ones that consume it (right). Pick one to see its payload and follow it.",
      }[state.view] + (state.view === "arch" && BOUNDS.length ? " Turn on boundaries to group it by trust zone and see how each crossing is protected." : "") }));
      if (A.source && A.source.generatedAt) panel.appendChild(H("p", { "class": "empty", text: "Generated " + A.source.generatedAt + (A.source.ref ? " from " + A.source.ref : "") }));
      return;
    }
    if (sel.type === "node") {
      var n = N[sel.id]; if (!n) return;
      panel.appendChild(H("h3", { text: n.label }));
      if (state.view === "arch") {
        var nOut = 0, nIn = 0, mine = {};
        [n.id].concat(descendants(n.id)).forEach(function (x) { mine[x] = 1; });
        edges.forEach(function (e) { if (mine[e.from] && !mine[e.to]) nOut++; if (mine[e.to] && !mine[e.from]) nIn++; });
        panel.appendChild(H("div", { "class": "seg dir", role: "group", "aria-label": "Which connections to show" }, [["out", "Outgoing", nOut], ["in", "Incoming", nIn], ["both", "Both", nOut + nIn]].map(function (d) {
          return H("button", { "class": state.dir === d[0] ? "on" : "", "aria-pressed": String(state.dir === d[0]), text: d[1] + " " + d[2], onclick: function () { if (state.dir !== d[0]) { state.dir = d[0]; applyHighlight(); } } });
        })));
      }
      panel.appendChild(H("div", { "class": "kind", text: [n.kindLabel, n.external ? "outside this repo's infrastructure" : null].filter(Boolean).join(" · ") }));
      if (n.description) panel.appendChild(H("p", { text: n.description }));
      var chips = H("div", { "class": "chips" });
      if (n.layer) chips.appendChild(partChip("layer", n.layer));
      domainsOf(n).forEach(function (d) { chips.appendChild(partChip("domain", d)); });
      panel.appendChild(chips);
      if (n.parent && N[n.parent]) { panel.appendChild(H("h4", { text: "Part of" })); panel.appendChild(nodeChip(n.parent)); }
      if (kids[n.id]) { panel.appendChild(H("h4", { text: "Components" })); panel.appendChild(H("div", { "class": "chips" }, kids[n.id].map(nodeChip))); }
      var out = edges.filter(function (e) { return e.from === n.id; }), inn = edges.filter(function (e) { return e.to === n.id; });
      if (out.length) { panel.appendChild(H("h4", { text: "Calls / sends to" })); panel.appendChild(H("ul", { "class": "plain" }, out.map(function (e) { return H("li", {}, [nodeChip(e.to), e.label ? " " + e.label : ""]); }))); }
      if (inn.length) { panel.appendChild(H("h4", { text: "Called / reached by" })); panel.appendChild(H("ul", { "class": "plain" }, inn.map(function (e) { return H("li", {}, [nodeChip(e.from), e.label ? " " + e.label : ""]); }))); }
      var fids = Object.keys(featuresByNode[n.id] || {});
      if (fids.length) { panel.appendChild(H("h4", { text: "Used by features" })); panel.appendChild(featureLinks(fids.map(function (id) { return F[id]; }))); }
      if (n.details && n.details.length) { panel.appendChild(H("h4", { text: "Details" })); panel.appendChild(H("ul", { "class": "plain" }, n.details.map(function (d) { return H("li", { text: d }); }))); }
      if (n.resources && n.resources.length) { panel.appendChild(H("h4", { text: "Resources" })); panel.appendChild(H("ul", { "class": "plain" }, n.resources.map(function (r) { return H("li", {}, [H("code", { text: r })]); }))); }
      if (modelsByStore[n.id]) {
        panel.appendChild(H("h4", { text: "Data models (" + modelsByStore[n.id].length + ")" }));
        panel.appendChild(H("button", { "class": "tool", text: "Open the entity-relationship view", onclick: function () { openER(n.id, null); } }));
        panel.appendChild(H("div", { "class": "chips", style: "margin-top:8px" }, modelsByStore[n.id].map(function (m) { return modelChip(m.id); })));
      }
      if (eventsByStore[n.id]) {
        panel.appendChild(H("h4", { text: "Events (" + eventsByStore[n.id].length + ")" }));
        panel.appendChild(H("button", { "class": "tool", text: "Open the event catalog", onclick: function () { setView("events"); } }));
        panel.appendChild(H("div", { "class": "chips", style: "margin-top:8px" }, eventsByStore[n.id].map(function (m) { return modelChip(m.id); })));
      }
      var usedModels = MODELS.filter(function (m) { return (m.usedBy || []).some(function (u) { return u.node === n.id; }); });
      if (usedModels.length) {
        panel.appendChild(H("h4", { text: "Reads and writes" }));
        panel.appendChild(H("div", { "class": "chips" }, usedModels.map(function (m) { return modelChip(m.id, accessOf(m, n.id)); })));
      }
      var el = evList(n.evidence); if (el) { panel.appendChild(H("h4", { text: "Source" })); panel.appendChild(el); }
      return;
    }
    if (sel.type === "model" && isEvent(sel.id)) {
      var em = MD[sel.id];
      panel.appendChild(H("h3", { text: em.label }));
      panel.appendChild(H("div", { "class": "kind", text: ["event", em.group].filter(Boolean).join(" \u00b7 ") }));
      var erow = H("div", { "class": "chips" }, [nodeChip(em.store)]);
      if (state.view !== "events") erow.appendChild(H("button", { "class": "chip", text: "Event catalog", onclick: function () { setView("events"); } }));
      if (state.view !== "arch") erow.appendChild(H("button", { "class": "chip", text: "Show the flow on the architecture", onclick: function () { setView("arch"); } }));
      panel.appendChild(erow);
      if (em.description) panel.appendChild(H("p", { text: em.description }));
      if ((em.fields || []).length) {
        panel.appendChild(H("h4", { text: "Payload" }));
        panel.appendChild(H("table", { "class": "fields" }, em.fields.map(function (f) {
          return H("tr", {}, [H("td", { "class": "name" }, keysOf(f).map(function (k) { return H("span", { "class": "keytag " + k, title: k, text: KEYTAG[k] || k }); }).concat([f.name])),
            H("td", { "class": "type", text: f.type || "" }), H("td", { text: f.note || "" })]);
        })));
      }
      var about = RELS.filter(function (r) { return r.from === em.id && !isEvent(r.to); });
      if (about.length) { panel.appendChild(H("h4", { text: "About" })); panel.appendChild(H("div", { "class": "chips" }, about.map(function (r) { return modelChip(r.to, r.label); }))); }
      var pubs = publishers(em), subs = consumers(em);
      var who = function (u) { return H("li", {}, [nodeChip(u.node), evList(u.evidence)]); };
      panel.appendChild(H("h4", { text: "Published by (" + pubs.length + ")" }));
      panel.appendChild(pubs.length ? H("ul", { "class": "plain" }, pubs.map(who)) : H("p", { "class": "empty", text: "Nothing in the repo publishes it." }));
      panel.appendChild(H("h4", { text: "Consumed by (" + subs.length + ")" }));
      panel.appendChild(subs.length ? H("ul", { "class": "plain" }, subs.map(who)) : H("p", { "class": "empty", text: "Nothing consumes it yet." }));
      var ef = Object.keys(featuresByModel[em.id] || {}).map(function (id) { return F[id]; }).filter(Boolean);
      if (ef.length) { panel.appendChild(H("h4", { text: "Features" })); panel.appendChild(featureLinks(ef)); }
      var el5 = evList(em.evidence); if (el5) { panel.appendChild(H("h4", { text: "Source" })); panel.appendChild(el5); }
      return;
    }
    if (sel.type === "relation") {
      var rl = RELS[+sel.id]; if (!rl || !MD[rl.from] || !MD[rl.to]) return;
      panel.appendChild(H("h3", { text: rl.label || RELKIND[rl.kind] || "Relation" }));
      panel.appendChild(H("div", { "class": "kind", text: [RELKIND[rl.kind || "relationship"], rl.cardinality].filter(Boolean).join(" \u00b7 ") }));
      panel.appendChild(H("div", { "class": "chips" }, [modelChip(rl.from), H("span", { text: "\u2192" }), modelChip(rl.to)]));
      if (rl.description) panel.appendChild(H("p", { text: rl.description }));
      if ((rl.fields || []).length) {
        panel.appendChild(H("h4", { text: "Properties" }));
        panel.appendChild(H("table", { "class": "fields" }, rl.fields.map(function (f) { return H("tr", {}, [H("td", { "class": "name", text: f.name }), H("td", { "class": "type", text: f.type || "" }), H("td", { text: f.note || "" })]); })));
      } else if ((rl.kind || "relationship") === "relationship") panel.appendChild(H("p", { "class": "empty", text: "No properties." }));
      var el6 = evList(rl.evidence); if (el6) { panel.appendChild(H("h4", { text: "Source" })); panel.appendChild(el6); }
      return;
    }
    if (sel.type === "model") {
      var md = MD[sel.id]; if (!md) return;
      panel.appendChild(H("h3", { text: md.label }));
      panel.appendChild(H("div", { "class": "kind", text: [md.kind, md.group].filter(Boolean).join(" \u00b7 ") }));
      var row = H("div", { "class": "chips" }, [nodeChip(md.store)]);
      if (state.view === "data") row.appendChild(H("button", { "class": "chip", text: "Show who uses it on the architecture", onclick: function () { setView("arch"); } }));
      else row.appendChild(H("button", { "class": "chip", text: "Entity-relationship view", onclick: function () { openER(md.store, md.group || null); } }));
      panel.appendChild(row);
      if (md.description) panel.appendChild(H("p", { text: md.description }));
      if ((md.fields || []).length) {
        panel.appendChild(H("h4", { text: "Fields" }));
        panel.appendChild(H("table", { "class": "fields" }, md.fields.map(function (f) {
          return H("tr", {}, [H("td", { "class": "name" }, keysOf(f).map(function (k) { return H("span", { "class": "keytag " + k, title: k, text: KEYTAG[k] || k }); }).concat([f.name])),
            H("td", { "class": "type", text: f.type || "" }), H("td", { text: f.note || "" })]);
        })));
      }
      var outR = RELS.filter(function (r) { return r.from === md.id; }), inR = RELS.filter(function (r) { return r.to === md.id && r.from !== md.id; });
      if (outR.length || inR.length) {
        panel.appendChild(H("h4", { text: "Relations" }));
        var relLink = function (r) { return H("button", { "class": "linky", onclick: function () { select({ type: "relation", id: String(RELS.indexOf(r)) }); } }, [H("code", { text: r.label || RELKIND[r.kind] || "" })]); };
        var props = function (r) { return (r.fields || []).length ? H("div", { "class": "relprops", text: "{ " + r.fields.map(function (f) { return f.name; }).join(", ") + " }" }) : null; };
        panel.appendChild(H("ul", { "class": "plain" }, outR.map(function (r) { return H("li", {}, [relLink(r), " \u2192 ", modelChip(r.to), r.cardinality ? H("span", { "class": "access", text: r.cardinality }) : null, props(r)]); })
          .concat(inR.map(function (r) { return H("li", {}, [modelChip(r.from), " \u2192 ", relLink(r), " \u2192 this", r.cardinality ? H("span", { "class": "access", text: r.cardinality }) : null, props(r)]); }))));
      }
      if ((md.usedBy || []).length) {
        panel.appendChild(H("h4", { text: "Read and written by" }));
        panel.appendChild(H("ul", { "class": "plain" }, md.usedBy.map(function (u) { return H("li", {}, [nodeChip(u.node), H("span", { "class": "access", text: u.access || "readwrite" }), evList(u.evidence)]); })));
      }
      var mf = Object.keys(featuresByModel[md.id] || {}).map(function (id) { return F[id]; }).filter(Boolean);
      if (mf.length) { panel.appendChild(H("h4", { text: "Features" })); panel.appendChild(featureLinks(mf)); }
      var el3 = evList(md.evidence); if (el3) { panel.appendChild(H("h4", { text: "Source" })); panel.appendChild(el3); }
      return;
    }
    if (sel.type === "boundary") {
      var bd = B[sel.id]; if (!bd) return;
      panel.appendChild(H("h3", { text: bd.label }));
      panel.appendChild(H("div", { "class": "kind", text: (bd.kind || "boundary") + (bd.parent && B[bd.parent] ? " inside " + B[bd.parent].label : "") }));
      if (bd.description) panel.appendChild(H("p", { text: bd.description }));
      if (boundKids[bd.id]) { panel.appendChild(H("h4", { text: "Contains" })); panel.appendChild(H("div", { "class": "chips" }, boundKids[bd.id].map(function (k) { return H("button", { "class": "chip", onclick: function () { select({ type: "boundary", id: k }); } }, [H("span", { "class": "sw", style: "background:" + boundColor(B[k]) }), B[k].label]); }))); }
      var bm = boundMembers(bd.id).filter(function (n) { return !n.parent; });
      if (bm.length) { panel.appendChild(H("h4", { text: "Services" })); panel.appendChild(H("div", { "class": "chips" }, bm.map(function (n) { return nodeChip(n.id); }))); }
      var cross = crossings(bd.id), ins = cross.filter(function (i) { return inBound(edges[i].to, bd.id); }), outs = cross.filter(function (i) { return inBound(edges[i].from, bd.id); });
      var crossLi = function (i) { var x = edges[i]; return H("li", {}, [nodeChip(x.from), " \u2192 ", nodeChip(x.to), x.auth ? H("span", { "class": "auth", text: x.auth }) : H("span", { "class": "access", text: "no protection recorded" })]); };
      if (ins.length) { panel.appendChild(H("h4", { text: "Ways in (" + ins.length + ")" })); panel.appendChild(H("ul", { "class": "plain" }, ins.map(crossLi))); }
      if (outs.length) { panel.appendChild(H("h4", { text: "Ways out (" + outs.length + ")" })); panel.appendChild(H("ul", { "class": "plain" }, outs.map(crossLi))); }
      var el4 = evList(bd.evidence); if (el4) { panel.appendChild(H("h4", { text: "Source" })); panel.appendChild(el4); }
      return;
    }
    if (sel.type === "edge") {
      var e = edges[+sel.id]; if (!e) return;
      panel.appendChild(H("h3", { text: e.label || "Connection" }));
      panel.appendChild(H("div", { "class": "kind", text: { sync: "Request / response", async: "Event or message", data: "Reads / writes data" }[e.mode || "sync"] + (e.protocol ? " \u00b7 " + e.protocol : "") }));
      panel.appendChild(H("div", { "class": "chips" }, [nodeChip(e.from), H("span", { text: "→" }), nodeChip(e.to)]));
      if (e.auth) panel.appendChild(H("p", {}, [H("strong", { text: "Protected by: " }), e.auth]));
      if (BOUNDS.length && leafBound(e.from) !== leafBound(e.to)) panel.appendChild(H("p", { "class": "empty", text: "Crosses from " + (B[leafBound(e.from)] || { label: "outside" }).label + " into " + (B[leafBound(e.to)] || { label: "outside" }).label + "." }));
      if (e.description) panel.appendChild(H("p", { text: e.description }));
      var el2 = evList(e.evidence); if (el2) { panel.appendChild(H("h4", { text: "Source" })); panel.appendChild(el2); }
      return;
    }
    if (sel.type === "layer" || sel.type === "domain") {
      var p = sel.type === "layer" ? L[sel.id] : (D[sel.id] || { label: "Shared", description: "Pieces several domains depend on." });
      if (!p) return;
      panel.appendChild(H("h3", { text: p.label }));
      panel.appendChild(H("div", { "class": "kind", text: sel.type === "layer" ? "Technical layer" : "Domain" }));
      if (p.description) panel.appendChild(H("p", { text: p.description }));
      var mem = members(sel.type, sel.id), ids = {};
      mem.forEach(function (n) { ids[n.id] = 1; });
      panel.appendChild(H("h4", { text: "Services and components" }));
      panel.appendChild(H("div", { "class": "chips" }, mem.map(function (n) { return nodeChip(n.id); })));
      var deps = {};
      edges.forEach(function (e) { if (ids[e.from] && !ids[e.to]) deps[e.to] = 1; });
      if (Object.keys(deps).length) { panel.appendChild(H("h4", { text: "Depends on" })); panel.appendChild(H("div", { "class": "chips" }, Object.keys(deps).map(nodeChip))); }
      var feats = (A.features || []).filter(function (f) { return sel.type === "domain" ? featureDomains(f).indexOf(sel.id) >= 0 : f.steps.some(function (s) { return ids[s.from] || ids[s.to]; }); });
      if (feats.length) { panel.appendChild(H("h4", { text: "Features" })); panel.appendChild(featureLinks(feats)); }
      return;
    }
    if (sel.type === "feature") {
      var f = F[sel.id]; if (!f) return;
      panel.appendChild(H("h3", { text: f.label }));
      var fds = featureDomains(f).filter(function (d) { return D[d]; });
      if (fds.length) panel.appendChild(H("div", { "class": "chips", style: "margin-bottom:8px" }, fds.map(function (d) { return partChip("domain", d); })));
      if (f.summary) panel.appendChild(H("p", { text: f.summary }));
      if (f.trigger) panel.appendChild(H("p", {}, [H("strong", { text: "Starts when: " }), f.trigger]));
      panel.appendChild(H("div", { "class": "player" }, [
        H("button", { "class": "tool", text: "Prev", onclick: function () { goStep((state.step == null ? 0 : state.step) - 1); } }),
        H("button", { "class": "tool", id: "play", text: "Play", onclick: togglePlay }),
        H("button", { "class": "tool", text: "Next", onclick: function () { goStep(state.step == null ? 0 : state.step + 1); } })]));
      var ol = H("ol", { "class": "steps" });
      f.steps.forEach(function (s, i) {
        ol.appendChild(H("li", { "data-i": String(i), onclick: function () { goStep(i); } }, [
          H("span", { "class": "n", text: String(i + 1) }),
          H("div", { "class": "act" }, [s.action, H("span", { "class": "mode-tag", text: s.mode || "sync" })]),
          H("div", { "class": "route", text: (N[s.from] || {}).label + (s.from === s.to ? "" : " → " + (N[s.to] || {}).label) }),
          H("div", { "class": "det" }, [s.detail ? H("p", { text: s.detail }) : null,
            (s.models || []).length ? H("div", { "class": "chips", style: "margin-bottom:6px" }, s.models.map(function (m) { return modelChip(m); })) : null, evList(s.evidence)])]));
      });
      panel.appendChild(ol);
      if (f.notes) { panel.appendChild(H("h4", { text: "Notes" })); panel.appendChild(H("p", { text: f.notes })); }
      markStep(); updatePlay();
    }
  }

  // ---------- pan / zoom ----------
  function applyView() { world.setAttribute("transform", "translate(" + view.x + "," + view.y + ") scale(" + view.k + ")"); }
  function bounds() {
    var xs = [], ys = [];
    Object.keys(pos).forEach(function (id) { var p = pos[id]; xs.push(p.x, p.x + p.w); ys.push(p.y, p.y + p.h); });
    routes.forEach(function (r) { (r || []).forEach(function (p) { xs.push(p.x); ys.push(p.y); }); });
    var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
    return { x: x0, y: y0, w: Math.max.apply(null, xs) - x0, h: Math.max.apply(null, ys) - y0 };
  }
  function fitView() {
    var b = bounds(), r = svg.getBoundingClientRect(), pad = 28;
    var k = Math.min(1.4, (r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h);
    return { k: k, x: (r.width - b.w * k) / 2 - b.x * k, y: (r.height - b.h * k) / 2 - b.y * k };
  }
  function fit() {
    if (!Object.keys(pos).length) return;
    gliding = null; var v = fitView(); view.x = v.x; view.y = v.y; view.k = v.k; applyView();
  }
  function zoomAt(f, cx, cy) {
    gliding = null;
    var k = Math.max(0.15, Math.min(4, view.k * f)); f = k / view.k;
    view.x = cx - (cx - view.x) * f; view.y = cy - (cy - view.y) * f; view.k = k; applyView();
  }
  function swallow(e) { e.stopPropagation(); e.preventDefault(); }
  function bindPanZoom(c) {
  var svg = c.svg;
  svg.addEventListener("wheel", function (e) {
    e.preventDefault(); var r = svg.getBoundingClientRect();
    var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  var drag = null;
  svg.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; svg.classList.add("panning"); });
  svg.addEventListener("pointermove", function (e) {
    if (!drag) return; gliding = null; var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; svg.setPointerCapture(e.pointerId); }
    if (!drag.moved) return; view.x = drag.vx + dx; view.y = drag.vy + dy; applyView();
  });
  svg.addEventListener("pointerup", function () { var moved = drag && drag.moved; drag = null; svg.classList.remove("panning"); if (moved) svg.addEventListener("click", swallow, { capture: true, once: true }); });
  svg.addEventListener("click", function () { if (state.sel) select(null); });
  }
  $("z-in").onclick = function () { var r = svg.getBoundingClientRect(); zoomAt(1.25, r.width / 2, r.height / 2); };
  $("z-out").onclick = function () { var r = svg.getBoundingClientRect(); zoomAt(0.8, r.width / 2, r.height / 2); };
  $("z-fit").onclick = function () { glide(fitView()); };

  // ---------- controls ----------
  // clears only what's selected: the view, tab, boundaries toggle and data store stay as they are
  $("clear").onclick = function () { if (state.sel) select(null); };
  $("search").addEventListener("input", function (e) { state.query = e.target.value; applyHighlight(false); });
  document.addEventListener("keydown", function (e) {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "Escape") select(null);
    if (state.sel && state.sel.type === "feature") {
      if (e.key === "ArrowRight") goStep(state.step == null ? 0 : state.step + 1);
      if (e.key === "ArrowLeft") goStep((state.step || 0) - 1);
      if (e.key === " ") { e.preventDefault(); togglePlay(); }
    }
  });
  $("dl").onclick = function () {
    var src = state.view === "data" ? erSvg : state.view === "events" ? evSvg : svg, clone = src.cloneNode(true), pad = 24;
    var b = state.view === "data" ? erBox : state.view === "events" ? evBox : bounds();
    clone.classList.remove("off"); clone.insertBefore($("defs").querySelector("defs").cloneNode(true), clone.firstChild);
    (clone.querySelector(".world") || clone.querySelector("#erworld") || clone.querySelector("#evworld")).setAttribute("transform", "translate(" + (pad - b.x) + "," + (pad - b.y) + ")");
    clone.setAttribute("width", b.w + pad * 2); clone.setAttribute("height", b.h + pad * 2);
    clone.setAttribute("viewBox", "0 0 " + (b.w + pad * 2) + " " + (b.h + pad * 2));
    var style = document.createElementNS(NS, "style"); style.textContent = document.querySelector("style").textContent; clone.insertBefore(style, clone.firstChild);
    var blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (A.title || "architecture").replace(/\W+/g, "-").toLowerCase() + ".svg"; a.click();
  };
  window.addEventListener("hashchange", function () { readHash(); setView(state.view); });
  window.addEventListener("resize", function () { if (state.view === "data") erFit(); else if (state.view === "events") evFit(); else fit(); });

  // ---------- entity-relationship view of one store ----------
  var erSvg = $("ersvg"), erWorld = $("erworld"), erView = { x: 0, y: 0, k: 1 }, erBox = null, erToken = 0, erEls = {}, erRects = {}, erRels = [], erFocused = null;
  var ENT_W = 236, ROW = 17, MAXF = 10, erCore = {};
  function entH(m) { var n = Math.min((m.fields || []).length, MAXF); return 36 + n * ROW + ((m.fields || []).length > MAXF ? ROW : 0) + (n ? 6 : 0); }
  function openER(store, group) { state.er = store; state.erGroup = group; if (state.view !== "data") setView("data"); else { buildSide(); renderER(); applyHighlight(); } }

  function renderER() {
    if (state.view !== "data" || !state.er || !modelsByStore[state.er]) return;
    var store = N[state.er], all = modelsByStore[state.er], color = (L[store.layer] || {}).color || "#64748b";
    var groups = [];
    all.forEach(function (m) { if (m.group && groups.indexOf(m.group) < 0) groups.push(m.group); });
    if (state.erGroup && groups.indexOf(state.erGroup) < 0) state.erGroup = null;
    var bar = $("erbar"); clear(bar);
    bar.appendChild(H("div", { "class": "title" }, [H("img", { src: iconHref(store), alt: "" }), store.label + " \u00b7 " + all.length + " models"]));
    if (groups.length > 1) {
      bar.appendChild(H("button", { "class": "grp" + (state.erGroup ? "" : " on"), text: "All", onclick: function () { openER(state.er, null); } }));
      groups.forEach(function (g) { bar.appendChild(H("button", { "class": "grp" + (state.erGroup === g ? " on" : ""), text: g, onclick: function () { openER(state.er, g); } })); });
    }
    bar.appendChild(H("button", { "class": "tool close", text: "Fit", onclick: function () { erGlide(erFitView()); } }));

    var core = state.erGroup ? all.filter(function (m) { return m.group === state.erGroup; }) : all, isCore = {}, ctx = {};
    core.forEach(function (m) { isCore[m.id] = 1; });
    erCore = isCore;
    RELS.forEach(function (r) {
      if (!MD[r.from] || !MD[r.to] || isEvent(r.from) || isEvent(r.to)) return;
      if (isCore[r.from] && !isCore[r.to]) ctx[r.to] = 1;
      if (isCore[r.to] && !isCore[r.from]) ctx[r.from] = 1;
    });
    var shown = core.concat(Object.keys(ctx).map(function (id) { return MD[id]; })), isShown = {};
    shown.forEach(function (m) { isShown[m.id] = 1; });
    erRels = RELS.filter(function (r) { return isShown[r.from] && isShown[r.to] && (isCore[r.from] || isCore[r.to]); });
    var token = ++erToken;
    clear(erWorld);
    new ELK().layout({
      id: "er", layoutOptions: {
        "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.edgeRouting": "ORTHOGONAL",
        "elk.layered.spacing.nodeNodeBetweenLayers": "70", "elk.spacing.nodeNode": "16", "elk.spacing.edgeLabel": "3",
        "elk.json.edgeCoords": "ROOT", "elk.json.shapeCoords": "ROOT"
      },
      // entities pulled in from other groups or stores are context: drawn as compact headers so hubs stay readable
      children: shown.map(function (m) { return isCore[m.id] ? { id: m.id, width: ENT_W, height: entH(m) } : { id: m.id, width: 170, height: 30 }; }),
      edges: erRels.map(function (r, i) { var t = relText(r); return { id: "r" + i, sources: [r.from], targets: [r.to], labels: t ? [{ text: t, width: t.length * 6.2 + 6, height: 13 }] : [] }; })
    }).then(function (res) {
      if (token !== erToken) return;
      erEls = {};
      var relLayer = S("g", {}, erWorld), entLayer = S("g", {}, erWorld), xs = [], ys = [];
      (res.edges || []).forEach(function (e) {
        var r = erRels[+e.id.slice(1)], sct = e.sections && e.sections[0]; if (!sct) return;
        var pts = [sct.startPoint].concat(sct.bendPoints || [], [sct.endPoint]);
        var g = S("g", { "class": "rel " + (r.kind || "relationship"), "data-from": r.from, "data-to": r.to, "data-rel": String(RELS.indexOf(r)) }, relLayer);
        S("path", { "class": "relhit", d: pathD(pts, 7) }, g);
        g.addEventListener("click", function (ev) { ev.stopPropagation(); select({ type: "relation", id: String(RELS.indexOf(r)) }); });
        S("path", { d: pathD(pts, 7), "marker-end": "url(#er-arrow)" }, g);
        (e.labels || []).forEach(function (l) { S("text", { x: l.x + 3, y: l.y + 10 }, g).textContent = l.text; });
        S("title", {}, g).textContent = MD[r.from].label + " " + relText(r, 99) + " " + MD[r.to].label + (r.cardinality ? " (" + r.cardinality + ")" : "") + (r.description ? "\n" + r.description : "");
      });
      (res.children || []).forEach(function (c) {
        var m = MD[c.id], ext = !isCore[m.id], otherStore = m.store !== state.er;
        xs.push(c.x, c.x + c.width); ys.push(c.y, c.y + c.height);
        var g = S("g", { "class": "ent" + (ext ? " ctx" : ""), transform: "translate(" + c.x + "," + c.y + ")" }, entLayer);
        g.addEventListener("click", function (ev) { ev.stopPropagation(); select({ type: "model", id: m.id }); });
        S("rect", { "class": "box", width: c.width, height: c.height, rx: 8 }, g);
        S("rect", { "class": "head", width: c.width, height: 30, rx: 8, fill: color }, g);
        S("text", { "class": "name", x: 10, y: 19 }, g).textContent = truncate(m.label, ext ? 17 : 24);
        S("text", { "class": "kind", x: c.width - 8, y: 19, "text-anchor": "end" }, g).textContent = otherStore ? truncate((N[m.store] || {}).label, 9) : ext ? truncate(m.group || "", 10) : m.kind || "";
        (ext ? [] : (m.fields || []).slice(0, MAXF)).forEach(function (f, i) {
          var y = 36 + i * ROW + 11, x = 10;
          keysOf(f).forEach(function (k) {
            var bg = { primary: "#d97706", partition: "#d97706", sort: "#b45309", foreign: "#2563eb", unique: "#059669", index: "#7c3aed" }[k] || "#64748b";
            S("rect", { x: x, y: y - 9, width: 17, height: 11, rx: 2, fill: bg }, g);
            S("text", { x: x + 8.5, y: y, "text-anchor": "middle", fill: "#fff", "font-size": 8, "font-weight": 700 }, g).textContent = KEYTAG[k] || "?";
            x += 20;
          });
          S("text", { "class": "f", x: Math.max(x, 10), y: y }, g).textContent = truncate(f.name, 22);
          if (f.type) S("text", { "class": "t", x: c.width - 10, y: y, "text-anchor": "end" }, g).textContent = truncate(f.type, 12);
        });
        if (!ext && (m.fields || []).length > MAXF) S("text", { "class": "more", x: 10, y: 36 + MAXF * ROW + 11 }, g).textContent = "+" + ((m.fields || []).length - MAXF) + " more fields";
        S("title", {}, g).textContent = m.label + (m.description ? " \u2014 " + m.description : "");
        erEls[m.id] = g; erRects[m.id] = { x: c.x, y: c.y, w: c.width, h: c.height };
      });
      var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
      erBox = { x: x0, y: y0, w: Math.max.apply(null, xs) - x0, h: Math.max.apply(null, ys) - y0 };
      erFocused = null; erFit(); erHighlight();
    });
  }
  function erHighlight() {
    if (state.view !== "data" || !state.er) return;
    var id = state.sel && state.sel.type === "model" && erEls[state.sel.id] ? state.sel.id : null, on = {};
    var relSel = state.sel && state.sel.type === "relation" && RELS[+state.sel.id] ? RELS[+state.sel.id] : null;
    if (relSel && erEls[relSel.from] && erEls[relSel.to]) {
      id = "relation:" + state.sel.id; on[relSel.from] = on[relSel.to] = 1;
      Array.prototype.forEach.call(erWorld.querySelectorAll(".rel"), function (g) { g.classList.toggle("on", g.getAttribute("data-rel") === state.sel.id); });
    }
    erSvg.classList.toggle("hl", !!id);
    if (id && !relSel) {
      on[id] = 1;
      Array.prototype.forEach.call(erWorld.querySelectorAll(".rel"), function (g) {
        var hit = g.getAttribute("data-from") === id || g.getAttribute("data-to") === id;
        g.classList.toggle("on", hit);
        if (hit) { on[g.getAttribute("data-from")] = 1; on[g.getAttribute("data-to")] = 1; }
      });
    }
    Object.keys(erEls).forEach(function (k) { erEls[k].classList.toggle("on", !!on[k]); erEls[k].classList.toggle("sel", k === id); });
    // glide to the selected entity and its neighbors, like the architecture does
    if (id && erFocused !== id) {
      erFocused = id;
      var ks = Object.keys(on), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      ks.forEach(function (k) { var b = erRects[k]; if (!b) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
      var r = erSvg.getBoundingClientRect(), pad = 40, whole = erFitView();
      var k = Math.max(whole.k, Math.min(1.1, (r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0)));
      erGlide({ k: k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: (r.height - (y1 - y0) * k) / 2 - y0 * k });
    } else if (!id && erFocused) { erFocused = null; erGlide(erFitView()); }
  }
  var erGliding = null;
  function erGlide(to) {
    var from = { x: erView.x, y: erView.y, k: erView.k }, t0 = performance.now(), me = erGliding = {};
    (function step(now) {
      if (erGliding !== me) return;
      var k = REDUCED ? 1 : Math.min(1, (now - t0) / 600), e = ease(k);
      erView.x = from.x + (to.x - from.x) * e; erView.y = from.y + (to.y - from.y) * e; erView.k = from.k + (to.k - from.k) * e;
      erApply(); if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  function erApply() { erWorld.setAttribute("transform", "translate(" + erView.x + "," + erView.y + ") scale(" + erView.k + ")"); }
  function erFitView() {
    var r = erSvg.getBoundingClientRect(), pad = 30;
    var k = Math.min(1.2, (r.width - pad * 2) / erBox.w, (r.height - pad * 2) / erBox.h);
    return { k: k, x: (r.width - erBox.w * k) / 2 - erBox.x * k, y: (r.height - erBox.h * k) / 2 - erBox.y * k };
  }
  function erFit() { if (!erBox) return; erGliding = null; var v = erFitView(); erView.x = v.x; erView.y = v.y; erView.k = v.k; erApply(); }
  erSvg.addEventListener("wheel", function (e) {
    e.preventDefault(); var r = erSvg.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, k = Math.max(0.1, Math.min(4, erView.k * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)))), f = k / erView.k;
    erGliding = null; erView.x = cx - (cx - erView.x) * f; erView.y = cy - (cy - erView.y) * f; erView.k = k; erApply();
  }, { passive: false });
  var erDrag = null;
  erSvg.addEventListener("pointerdown", function (e) { erDrag = { x: e.clientX, y: e.clientY, vx: erView.x, vy: erView.y, moved: false }; });
  erSvg.addEventListener("pointermove", function (e) {
    if (!erDrag) return; var dx = e.clientX - erDrag.x, dy = e.clientY - erDrag.y;
    if (!erDrag.moved && Math.abs(dx) + Math.abs(dy) > 3) { erDrag.moved = true; erSvg.setPointerCapture(e.pointerId); }
    erGliding = null; if (!erDrag.moved) return; erView.x = erDrag.vx + dx; erView.y = erDrag.vy + dy; erApply();
  });
  erSvg.addEventListener("pointerup", function () { var moved = erDrag && erDrag.moved; erDrag = null; if (moved) erSvg.addEventListener("click", swallow, { capture: true, once: true }); });
  erSvg.addEventListener("click", function () { if (state.sel) select(null); });

  // ---------- event catalog: publishers -> event -> consumers ----------
  var evSvg = $("evsvg"), evWorld = $("evworld"), evViewS = { x: 0, y: 0, k: 1 }, evBox = null, evEls = {}, evRects = {}, evToken = 0, evFocused = null, evGliding = null;
  function evPayload(m) { return (m.fields || []).filter(function (f) { return ["source", "detail-type", "schemaVersion"].indexOf(f.name) < 0; }); }
  function renderEvents() {
    if (state.view !== "events") return;
    var bar = $("evbar"); clear(bar);
    var unconsumed = EVENTS.filter(function (m) { return !consumers(m).length; }).length;
    bar.appendChild(H("div", { "class": "title" }, [EVENTS.length + " events" + (unconsumed ? " \u00b7 " + unconsumed + " with no consumer yet" : "")]));
    bar.appendChild(H("span", { "class": "access", text: "publishers \u2192 event \u2192 consumers" }));
    bar.appendChild(H("button", { "class": "tool close", text: "Fit", onclick: function () { evGlide(evFitView()); } }));
    var nodesUsed = {}, links = [];
    EVENTS.forEach(function (m) {
      publishers(m).forEach(function (u) { if (N[u.node]) { nodesUsed[u.node] = 1; links.push({ from: "n:" + u.node, to: "e:" + m.id, ev: m.id, node: u.node }); } });
      consumers(m).forEach(function (u) { if (N[u.node]) { nodesUsed[u.node] = 1; links.push({ from: "e:" + m.id, to: "n:" + u.node, ev: m.id, node: u.node }); } });
    });
    var token = ++evToken; clear(evWorld);
    new ELK().layout({
      id: "ev", layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.edgeRouting": "ORTHOGONAL",
        "elk.layered.spacing.nodeNodeBetweenLayers": "80", "elk.spacing.nodeNode": "14", "elk.json.edgeCoords": "ROOT", "elk.json.shapeCoords": "ROOT" },
      children: EVENTS.map(function (m) { return { id: "e:" + m.id, width: 210, height: 34 + evPayload(m).length * 15 + 4 }; })
        .concat(Object.keys(nodesUsed).map(function (id) { return { id: "n:" + id, width: 190, height: 40 }; })),
      edges: links.map(function (l, i) { return { id: "l" + i, sources: [l.from], targets: [l.to] }; })
    }).then(function (res) {
      if (token !== evToken) return;
      evEls = {}; evRects = {};
      var linkLayer = S("g", {}, evWorld), boxLayer = S("g", {}, evWorld), xs = [], ys = [];
      (res.edges || []).forEach(function (e) {
        var l = links[+e.id.slice(1)], sc = e.sections && e.sections[0]; if (!sc) return;
        var g = S("g", { "class": "rel evlink", "data-ev": l.ev, "data-node": l.node }, linkLayer);
        S("path", { d: pathD([sc.startPoint].concat(sc.bendPoints || [], [sc.endPoint]), 7), "marker-end": "url(#er-arrow)" }, g);
      });
      (res.children || []).forEach(function (c) {
        xs.push(c.x, c.x + c.width); ys.push(c.y, c.y + c.height);
        var isEv = c.id.indexOf("e:") === 0, id = c.id.slice(2);
        var g = S("g", { "class": "ent" + (isEv ? " evbox" : " evnode"), transform: "translate(" + c.x + "," + c.y + ")" }, boxLayer);
        g.addEventListener("click", function (ev) { ev.stopPropagation(); select(isEv ? { type: "model", id: id } : { type: "node", id: id }); });
        S("rect", { "class": "box", width: c.width, height: c.height, rx: 8 }, g);
        if (isEv) {
          var m = MD[id], color = (N[m.store] && L[N[m.store].layer] || {}).color || "#db2777";
          S("rect", { "class": "head", width: c.width, height: 30, rx: 8, fill: color }, g);
          S("text", { "class": "name", x: 10, y: 19 }, g).textContent = truncate(m.label, 22);
          S("text", { "class": "kind", x: c.width - 8, y: 19, "text-anchor": "end" }, g).textContent = consumers(m).length ? "" : "no consumer";
          evPayload(m).forEach(function (f, i) {
            var y = 34 + i * 15 + 10;
            S("text", { "class": "f", x: 10, y: y }, g).textContent = truncate(f.name, 20);
            if (f.type) S("text", { "class": "t", x: c.width - 10, y: y, "text-anchor": "end" }, g).textContent = f.type;
          });
          S("title", {}, g).textContent = m.label + (m.description ? " \u2014 " + m.description : "");
        } else {
          var n = N[id];
          S("image", { href: iconHref(n), x: 8, y: 8, width: 24, height: 24 }, g);
          S("text", { "class": "name", x: 40, y: 18 }, g).textContent = truncate(n.label, 20);
          S("text", { "class": "kind", x: 40, y: 32 }, g).textContent = truncate(n.parent && N[n.parent] ? "in " + N[n.parent].label : n.kindLabel || "", 26);
        }
        evEls[c.id] = g; evRects[c.id] = { x: c.x, y: c.y, w: c.width, h: c.height };
      });
      var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
      evBox = { x: x0, y: y0, w: Math.max.apply(null, xs) - x0, h: Math.max.apply(null, ys) - y0 };
      evFocused = null; evFit(); evHighlight();
    });
  }
  function evHighlight() {
    if (state.view !== "events" || !evBox) return;
    var sel = state.sel, on = {}, key = null;
    if (sel && sel.type === "model" && evEls["e:" + sel.id]) key = "e:" + sel.id;
    if (sel && sel.type === "node" && evEls["n:" + sel.id]) key = "n:" + sel.id;
    evSvg.classList.toggle("hl", !!key);
    if (key) {
      on[key] = 1;
      Array.prototype.forEach.call(evWorld.querySelectorAll(".evlink"), function (g) {
        var e = "e:" + g.getAttribute("data-ev"), n = "n:" + g.getAttribute("data-node"), hit = e === key || n === key;
        g.classList.toggle("on", hit);
        if (hit) { on[e] = 1; on[n] = 1; }
      });
    }
    Object.keys(evEls).forEach(function (k) { evEls[k].classList.toggle("on", !!on[k]); evEls[k].classList.toggle("sel", k === key); });
    if (key && evFocused !== key) {
      evFocused = key;
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      Object.keys(on).forEach(function (k) { var b = evRects[k]; if (!b) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
      var r = evSvg.getBoundingClientRect(), pad = 50, whole = evFitView();
      var k = Math.max(whole.k, Math.min(1.2, (r.width - pad * 2) / (x1 - x0), (r.height - pad * 2) / (y1 - y0)));
      evGlide({ k: k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: (r.height - (y1 - y0) * k) / 2 - y0 * k });
    } else if (!key && evFocused) { evFocused = null; evGlide(evFitView()); }
  }
  function evApply() { evWorld.setAttribute("transform", "translate(" + evViewS.x + "," + evViewS.y + ") scale(" + evViewS.k + ")"); }
  function evFitView() {
    var r = evSvg.getBoundingClientRect(), pad = 30, k = Math.min(1.2, (r.width - pad * 2) / evBox.w, (r.height - pad * 2) / evBox.h);
    return { k: k, x: (r.width - evBox.w * k) / 2 - evBox.x * k, y: (r.height - evBox.h * k) / 2 - evBox.y * k };
  }
  function evFit() { if (!evBox) return; evGliding = null; var v = evFitView(); evViewS.x = v.x; evViewS.y = v.y; evViewS.k = v.k; evApply(); }
  function evGlide(to) {
    var from = { x: evViewS.x, y: evViewS.y, k: evViewS.k }, t0 = performance.now(), me = evGliding = {};
    (function step(now) {
      if (evGliding !== me) return;
      var k = REDUCED ? 1 : Math.min(1, (now - t0) / 600), e = ease(k);
      evViewS.x = from.x + (to.x - from.x) * e; evViewS.y = from.y + (to.y - from.y) * e; evViewS.k = from.k + (to.k - from.k) * e;
      evApply(); if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  evSvg.addEventListener("wheel", function (e) {
    e.preventDefault(); var r = evSvg.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, k = Math.max(0.1, Math.min(4, evViewS.k * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)))), f = k / evViewS.k;
    evGliding = null; evViewS.x = cx - (cx - evViewS.x) * f; evViewS.y = cy - (cy - evViewS.y) * f; evViewS.k = k; evApply();
  }, { passive: false });
  var evDrag = null;
  evSvg.addEventListener("pointerdown", function (e) { evDrag = { x: e.clientX, y: e.clientY, vx: evViewS.x, vy: evViewS.y, moved: false }; });
  evSvg.addEventListener("pointermove", function (e) {
    if (!evDrag) return; var dx = e.clientX - evDrag.x, dy = e.clientY - evDrag.y;
    if (!evDrag.moved && Math.abs(dx) + Math.abs(dy) > 3) { evDrag.moved = true; evSvg.setPointerCapture(e.pointerId); }
    evGliding = null; if (!evDrag.moved) return; evViewS.x = evDrag.vx + dx; evViewS.y = evDrag.vy + dy; evApply();
  });
  evSvg.addEventListener("pointerup", function () { var moved = evDrag && evDrag.moved; evDrag = null; if (moved) evSvg.addEventListener("click", swallow, { capture: true, once: true }); });
  evSvg.addEventListener("click", function () { if (state.sel) select(null); });

  // ---------- boot ----------
  $("title").textContent = A.title || "Architecture";
  $("subtitle").textContent = A.subtitle || "";
  document.title = A.title || "Architecture";
  archCanvas = makeCanvas("arch", "svg"); bindPanZoom(archCanvas);
  if (BOUNDS.length) $("btoggle").onclick = function () { setBounds(!state.bounds); };
  else $("btoggle").remove();
  var vs = $("views");
  if (Object.keys(VIEWS).length > 1) Object.keys(VIEWS).forEach(function (v) { vs.appendChild(H("button", { "data-view": v, text: VIEWS[v], onclick: function () { if (state.view !== v) { state.step = null; setView(v); } } })); });
  else vs.remove();
  readHash();
  useCanvas(archCanvas);
  archCanvas.ready = layout(archCanvas, BOUNDS.length > 0).then(function () {
    $("loading").remove();
    if (BOUNDS.length) drawGroups(archCanvas);
    drawEdges(archCanvas); drawNodes(archCanvas); useCanvas(archCanvas); fit(); archCanvas.ready = true;
    setView(state.view);
  }).catch(function (err) {
    var l = $("loading") || $("stage").appendChild(H("div", { id: "loading" })); l.textContent = "The layout failed: " + err; console.error(err);
  });
  buildSide(); renderPanel();
})();
