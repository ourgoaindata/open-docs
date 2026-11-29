/* Open documents browser: a Drive-style file browser over static indexes, one per collection,
   with files served from Hugging Face datasets. No build step. */
(() => {
  "use strict";

  const cfg = window.SITE_CONFIG || {};
  const COLS = (cfg.collections || []).map((c) => ({
    ...c,
    base: c.fileBase || `https://huggingface.co/datasets/${c.dataset}/resolve/main/`,
    onHf: !c.fileBase,
    docs: [],
    years: [],
  }));
  const colById = new Map(COLS.map((c) => [c.id, c]));
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_LONG = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

  const $ = (s, el = document) => el.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "html") n.innerHTML = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(k));
    return n;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const ICONS = {
    folder: '<path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/>',
    pdf: '<path d="M20 2H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8.5 7.5c0 .83-.67 1.5-1.5 1.5H9v2H7.5V7H10c.83 0 1.5.67 1.5 1.5v1zm5 2c0 .83-.67 1.5-1.5 1.5h-2.5V7H15c.83 0 1.5.67 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5zM9 9.5h1v-1H9v1zM4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm10 5.5h1v-3h-1v3z"/>',
    dl: '<path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/>',
    text: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zM16 18H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>',
    open: '<path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>',
    table: '<path d="M10 10.02h5V21h-5zM17 21h3a2 2 0 0 0 2-2v-9h-5v11zm3-18H5a2 2 0 0 0-2 2v3h19V5a2 2 0 0 0-2-2zM3 19a2 2 0 0 0 2 2h3V10H3v9z"/>',
  };
  const icon = (name, cls = "") => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("class", `ficon ${cls || name}`);
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name];
    return s;
  };

  // ---------- formatting ----------
  const fmtDate = (iso, long = false) => {
    const [y, m, d] = iso.split("-").map(Number);
    return long ? `${d} ${MONTHS_LONG[m - 1][0].toUpperCase()}${MONTHS_LONG[m - 1].slice(1)} ${y}` : `${d} ${MONTHS[m - 1]} ${y}`;
  };
  const fmtSize = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
  const fmtNum = (n) => n.toLocaleString("en-IN");
  const encPath = (path) => path.split("/").map(encodeURIComponent).join("/");
  const fileUrl = (c, path) => c.base + encPath(path);
  const dlUrl = (c, path) => (c.onHf ? fileUrl(c, path) + "?download=true" : fileUrl(c, path));
  const hfBlob = (c, path) => `https://huggingface.co/datasets/${c.dataset}/blob/main/${encPath(path)}`;

  const docName = (d) => {
    const L = d.c.numberLabel || "No.";
    if (d.n == null) return d.t;
    if (d.k === "corrigendum") return `${L} ${d.n} Corrigendum`;
    if (d.k === "revised") return `${L} ${d.n} (updated version)`;
    if (d.k === "minutes") return `${L} ${d.n}`;
    return d.t;
  };
  const docSub = (d) => (d.k === "other" ? d.h || "" : d.h || d.t);
  const fileName = (d, ext) => (ext === "pdf" ? d.pdf : d.md).split("/").pop();

  // ---------- state ----------
  const state = {
    docs: [], // every document of every collection
    byKey: new Map(), // "<collection>/<id>" -> doc
    col: null, // collection being browsed
    sort: localGet("sort") || "d:desc",
    layout: localGet("layout") || "list",
    list: [], // keys in the current view, for prev/next in the viewer
  };

  function localGet(k) { try { return localStorage.getItem("opendocs." + k); } catch { return null; } }
  function localSet(k, v) { try { localStorage.setItem("opendocs." + k, v); } catch { /* private mode */ } }

  // ---------- search index ----------
  const norm = (s) => s.toLowerCase().replace(/&amp;/g, "&").replace(/[^\p{L}\p{N}/.\-&]+/gu, " ").replace(/\s+/g, " ").trim();

  function buildHaystack(d) {
    const [y, m, day] = d.d.split("-");
    const dates = [
      d.d, `${day}/${m}/${y}`, `${+day}/${+m}/${y}`, `${day}-${m}-${y}`, `${day}.${m}.${y}`,
      `${+day} ${MONTHS_LONG[+m - 1]} ${y}`, `${+day} ${MONTHS[+m - 1]} ${y}`,
    ].join(" ");
    const L = (d.c.numberLabel || "no").toLowerCase();
    const num = d.n != null ? `${L} ${d.n} ${L}${d.n} no ${d.n} meeting ${d.n} ${d.n}th` : "";
    d._hay = norm(`${num} ${d.t} ${d.k} ${d.h || ""} ${d.c.title} ${dates}`);
    d._subs = (d.s || []).map(([t, p]) => ({ t, p, n: norm(t) }));
  }

  function quickSearch(q) {
    const toks = norm(q).split(" ").filter(Boolean);
    if (!toks.length) return [];
    const out = [];
    for (const d of state.docs) {
      let score = 0;
      const subHits = [];
      let ok = true;
      for (const t of toks) {
        const inHay = d._hay.includes(t);
        const subs = d._subs.filter((s) => s.n.includes(t));
        if (!inHay && !subs.length) { ok = false; break; }
        if (inHay) score += 2;
        score += Math.min(subs.length, 3);
        for (const s of subs) if (!subHits.includes(s)) subHits.push(s);
      }
      if (!ok) continue;
      if (d.n != null && toks.some((t) => t === String(d.n) || t.endsWith(String(d.n)) && /^[a-z]+\d+$/.test(t))) score += 20;
      // Rank subjects by how many tokens they hold.
      subHits.sort((a, b) => toks.filter((t) => b.n.includes(t)).length - toks.filter((t) => a.n.includes(t)).length);
      out.push({ d, score, subs: subHits.slice(0, 4) });
    }
    out.sort((a, b) => b.score - a.score || b.d.d.localeCompare(a.d.d));
    return out;
  }

  function highlight(text, q) {
    const toks = norm(q).split(" ").filter((t) => t.length > 1);
    let h = esc(text);
    if (!toks.length) return h;
    const re = new RegExp(`(${toks.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
    return h.replace(re, "<mark>$1</mark>");
  }

  function snippet(text, q, width = 220) {
    const clean = text.replace(/<!--.*?-->/g, " ").replace(/[|#*_]+/g, " ").replace(/\s+/g, " ").trim();
    const toks = norm(q).split(" ").filter(Boolean);
    const low = clean.toLowerCase();
    let at = -1;
    for (const t of toks) { at = low.indexOf(t); if (at >= 0) break; }
    if (at < 0) return clean.slice(0, width) + (clean.length > width ? "…" : "");
    const start = Math.max(0, at - width / 2);
    return (start > 0 ? "…" : "") + clean.slice(start, start + width) + (start + width < clean.length ? "…" : "");
  }

  // ---------- routing ----------
  // Routes: #/                       home (collections)
  //         #/<collection>           its year folders
  //         #/<collection>/y/<year>  a year; also /all, /recent, /other
  //         #/search/<query>         search across every collection
  // A document opens over any route with ?c=<collection>&doc=<id>[&view=text][&page=N].
  function parseHash() {
    const raw = location.hash.replace(/^#/, "") || "/";
    const [path, qs] = raw.split("?");
    const params = new URLSearchParams(qs || "");
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
    return { parts, params, path };
  }
  function hashFor(path, params) {
    const qs = params && [...params].length ? "?" + params.toString() : "";
    return "#" + path + qs;
  }
  function setDocParams(d, view, page) {
    const { path, params } = parseHash();
    params.delete("c"); params.delete("doc"); params.delete("view"); params.delete("page");
    if (d) {
      params.set("c", d.c.id);
      params.set("doc", d.id);
      if (view && view !== "pdf") params.set("view", view);
      if (page && page > 1) params.set("page", page);
    }
    return hashFor(path || "/", params);
  }
  const openDocHref = (d, page, view) => setDocParams(d, view, page);

  let lastListKey = null;
  function route() {
    const { parts, params } = parseHash();
    const key = parts.join("/");
    if (key !== lastListKey) {
      lastListKey = key;
      renderList(parts);
    }
    const d = state.byKey.get(`${params.get("c")}/${params.get("doc")}`);
    if (d) viewer.open(d, params.get("view") || "pdf", +params.get("page") || 1);
    else viewer.close(true);
  }

  // ---------- list rendering ----------
  const content = $("#content");
  const crumbs = $("#crumbs");

  function setCrumbs(items) {
    crumbs.replaceChildren(...items.map(([label, href]) => el("li", {}, el("a", { href }, label))));
  }

  function sortDocs(docs) {
    const [key, dir] = state.sort.split(":");
    const m = dir === "asc" ? 1 : -1;
    const val = {
      d: (d) => d.d + String(d.n ?? 0).padStart(4, "0"),
      n: (d) => d.n ?? -1,
      p: (d) => d.p,
      size: (d) => d.pb,
      name: (d) => docName(d).toLowerCase(),
    }[key] || ((d) => d.d);
    return [...docs].sort((a, b) => {
      const x = val(a), y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * m || b.d.localeCompare(a.d);
    });
  }

  function renderList(parts) {
    $("#q").value = parts[0] === "search" ? parts.slice(1).join("/") : $("#q").value;
    closeSidebar();
    $("#notice").hidden = true;
    const [first, second, third] = parts;
    setZip(null);
    if (first === "search") { state.col = null; buildSidebar("search"); return renderSearch(parts.slice(1).join("/")); }
    const c = colById.get(first);
    if (!c) { state.col = null; buildSidebar("home"); return renderHome(); }
    const slug = (s) => `${c.id}-${String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    state.col = c;
    const home = [cfg.title, "#/"];
    const top = [c.title, `#/${c.id}`];
    if (second === "y" && third) {
      buildSidebar("y" + third);
      setCrumbs([home, top, [third, `#/${c.id}/y/${third}`]]);
      const docs = c.docs.filter((d) => d.d.startsWith(third));
      setZip({ c, title: `${c.title}, ${third}`, file: slug(third), docs });
      return renderDocs(docs);
    }
    if (second === "all") {
      buildSidebar("all");
      setCrumbs([home, top, ["All documents", `#/${c.id}/all`]]);
      setZip({ c, title: `${c.title}, all documents`, file: c.id, docs: c.docs });
      return renderDocs(c.docs);
    }
    if (second === "recent") {
      buildSidebar("recent");
      setCrumbs([home, top, ["Latest", `#/${c.id}/recent`]]);
      const docs = [...c.docs].sort((a, b) => b.d.localeCompare(a.d)).slice(0, 25);
      setZip({ c, title: `${c.title}, latest ${docs.length}`, file: slug("latest"), docs });
      return renderDocs(docs, { fixedOrder: true });
    }
    if (second === "other") {
      buildSidebar("other");
      setCrumbs([home, top, [c.otherLabel || "Corrigenda & other", `#/${c.id}/other`]]);
      const docs = c.docs.filter((d) => d.k !== "minutes");
      setZip({ c, title: `${c.title}, ${c.otherLabel || "corrigenda & other"}`, file: slug("other"), docs });
      return renderDocs(docs);
    }
    buildSidebar("root");
    setCrumbs([home, top]);
    setZip({ c, title: `${c.title}, all documents`, file: c.id, docs: c.docs });
    renderCollection(c);
  }

  function statsBox(docs) {
    const totalPages = docs.reduce((s, d) => s + d.p, 0);
    const totalBytes = docs.reduce((s, d) => s + d.pb, 0);
    const first = docs.reduce((a, d) => (d.d < a ? d.d : a), "9999");
    const last = docs.reduce((a, d) => (d.d > a ? d.d : a), "0000");
    return el("div", { class: "stats" },
      el("div", { class: "stat" }, el("b", {}, fmtNum(docs.length)), el("span", {}, "documents")),
      el("div", { class: "stat" }, el("b", {}, fmtNum(totalPages)), el("span", {}, "pages")),
      docs.length ? el("div", { class: "stat" }, el("b", {}, `${fmtDate(first)} to ${fmtDate(last)}`), el("span", {}, "date range")) : null,
      el("div", { class: "stat" }, el("b", {}, fmtSize(totalBytes)), el("span", {}, "of original PDFs")));
  }

  function folderTable(firstCol, folders) {
    const table = el("table", { class: "files" },
      el("colgroup", {}, el("col", { class: "col-name" }), el("col", { class: "col-no" }), el("col", { class: "col-date" }), el("col", { class: "col-pages" }), el("col", { class: "col-size" }), el("col", { class: "col-act" })),
      el("thead", {}, el("tr", {},
        el("th", { class: "col-name" }, firstCol), el("th", { class: "col-no" }, "Items"), el("th", { class: "col-date" }, "Latest"),
        el("th", { class: "col-pages" }, "Pages"), el("th", { class: "col-size" }, ""), el("th", { class: "col-act" }, ""))),
      el("tbody", {}, folders.map((f) => {
        const tr = el("tr", { class: "row", tabindex: "0" },
          el("td", { class: "col-name" }, el("div", { class: "name" }, icon("folder"),
            el("div", { class: "name-text" }, el("div", { class: "name-title" }, String(f.name)),
              f.sub ? el("div", { class: "name-sub" }, f.sub) : null))),
          el("td", { class: "col-no muted" }, fmtNum(f.count)),
          el("td", { class: "col-date muted" }, f.last ? fmtDate(f.last) : ""),
          el("td", { class: "col-pages muted" }, fmtNum(f.pages)),
          el("td", { class: "col-size" }),
          el("td", { class: "col-act" }, f.zip ? el("div", { class: "row-act" },
            el("button", { type: "button", title: `Download folder as ZIP`, "aria-label": `Download ${f.name} as ZIP`,
              onclick: (e) => { e.stopPropagation(); openZip(f.zip); } }, icon("dl", ""))) : null));
        tr.addEventListener("click", () => (location.hash = f.href));
        tr.addEventListener("keydown", (e) => { if (e.key === "Enter") location.hash = f.href; });
        return tr;
      })));
    if (state.layout !== "grid") return table;
    return el("div", { class: "grid" }, folders.map((f) =>
      el("a", { class: "card folder-card", href: f.href, style: "text-decoration:none;color:inherit" },
        icon("folder"), el("span", { class: "t" }, String(f.name)), el("span", { class: "meta" }, fmtNum(f.count)))));
  }

  const folderOf = (name, href, docs, sub, zip) => ({
    name, href, sub, zip, count: docs.length,
    pages: docs.reduce((s, d) => s + d.p, 0),
    last: docs.reduce((a, d) => (d.d > a ? d.d : a), ""),
  });

  function renderHome() {
    setCrumbs([[cfg.title, "#/"]]);
    state.list = [];
    const folders = COLS.map((c) => folderOf(c.title, `#/${c.id}`, c.docs, c.body,
      c.docs.length ? { c, title: `${c.title}, all documents`, file: c.id, docs: c.docs } : null));
    content.replaceChildren(
      el("div", {}, el("p", { class: "intro" }, cfg.intro || ""), statsBox(state.docs)),
      folderTable("Collection", folders));
  }

  function renderCollection(c) {
    state.list = [];
    const [, dir] = state.sort.split(":");
    const years = [...c.years].sort((a, b) => (dir === "asc" ? a.y - b.y : b.y - a.y));
    const others = c.docs.filter((d) => d.k !== "minutes");
    const folders = years.map((y) => {
      const docs = c.docs.filter((d) => d.d.startsWith(String(y.y)));
      const nums = docs.filter((d) => d.k === "minutes" && d.n != null).map((d) => d.n);
      return folderOf(y.y, `#/${c.id}/y/${y.y}`, docs, nums.length ? `${c.numberLabel || "No."} ${Math.min(...nums)}–${Math.max(...nums)}` : "",
        { c, title: `${c.title}, ${y.y}`, file: `${c.id}-${y.y}`, docs });
    });
    if (others.length) folders.push(folderOf(c.otherLabel || "Corrigenda & other documents", `#/${c.id}/other`, others, "",
      { c, title: `${c.title}, ${c.otherLabel || "corrigenda & other"}`, file: `${c.id}-other`, docs: others }));
    const head = el("div", {},
      el("p", { class: "intro" }, c.intro || ""),
      statsBox(c.docs));
    content.replaceChildren(head, folderTable("Name", folders));
  }

  function rowActions(d) {
    return el("div", { class: "row-act" },
      el("a", { href: dlUrl(d.c, d.pdf), download: fileName(d, "pdf"), title: `Download PDF (${fmtSize(d.pb)})`, "aria-label": "Download PDF", onclick: (e) => e.stopPropagation() }, icon("dl", "")),
      el("a", { href: dlUrl(d.c, d.md), download: fileName(d, "md"), title: `Download text, Markdown (${fmtSize(d.mb)})`, "aria-label": "Download text", onclick: (e) => e.stopPropagation() }, "TXT"));
  }

  function renderDocs(docs, opts = {}) {
    const list = opts.fixedOrder ? docs : sortDocs(docs);
    state.list = list.map((d) => d.key);
    if (!list.length) { content.replaceChildren(el("div", { class: "empty" }, "Nothing here.")); return; }
    if (state.layout === "grid") {
      content.replaceChildren(el("div", { class: "grid" }, list.map((d) => {
        const card = el("button", { class: "card", type: "button" },
          el("div", { class: "thumb" }, el("b", {}, docSub(d).slice(0, 160)), (d.s || []).slice(0, 4).map((s) => el("div", {}, "• " + s[0].slice(0, 90)))),
          el("div", { class: "card-head" }, icon("pdf"), el("span", { class: "t" }, docName(d))),
          el("div", { class: "meta" }, `${fmtDate(d.d)} · ${d.p} pages`));
        card.addEventListener("click", () => (location.hash = openDocHref(d)));
        return card;
      })));
      return;
    }
    const [sk, sd] = state.sort.split(":");
    const th = (label, key, cls) => {
      const active = !opts.fixedOrder && sk === key;
      const b = el("button", { type: "button", "aria-sort": active ? (sd === "asc" ? "ascending" : "descending") : null },
        label, el("span", { class: "arrow" }, active ? (sd === "asc" ? " ↑" : " ↓") : ""));
      b.addEventListener("click", () => {
        const dir = active ? (sd === "asc" ? "desc" : "asc") : (key === "name" ? "asc" : "desc");
        setSort(`${key}:${dir}`);
      });
      return el("th", { class: cls }, b);
    };
    const table = el("table", { class: "files" },
      el("colgroup", {}, el("col", { class: "col-name" }), el("col", { class: "col-no" }), el("col", { class: "col-date" }), el("col", { class: "col-pages" }), el("col", { class: "col-size" }), el("col", { class: "col-act" })),
      el("thead", {}, el("tr", {}, th("Name", "name", "col-name"), th("Number", "n", "col-no"), th("Date", "d", "col-date"), th("Pages", "p", "col-pages"), th("Size", "size", "col-size"), el("th", { class: "col-act" }, ""))),
      el("tbody", {}, list.map((d) => {
        const tr = el("tr", { class: "row", tabindex: "0" },
          el("td", { class: "col-name" }, el("div", { class: "name" }, icon("pdf"),
            el("div", { class: "name-text" },
              el("div", { class: "name-title" }, docName(d), d.k !== "minutes" ? el("span", { class: "badge" }, d.k) : null),
              el("div", { class: "name-sub" }, docSub(d))))),
          el("td", { class: "col-no muted" }, d.n != null ? String(d.n) : "–"),
          el("td", { class: "col-date muted" }, fmtDate(d.d)),
          el("td", { class: "col-pages muted" }, String(d.p)),
          el("td", { class: "col-size muted" }, fmtSize(d.pb)),
          el("td", { class: "col-act" }, rowActions(d)));
        tr.addEventListener("click", () => (location.hash = openDocHref(d)));
        tr.addEventListener("keydown", (e) => { if (e.key === "Enter") location.hash = openDocHref(d); });
        return tr;
      })));
    content.replaceChildren(table);
  }

  // ---------- search ----------
  let ftToken = 0;
  function renderSearch(q) {
    setCrumbs([["Search", `#/search/${encodeURIComponent(q)}`]]);
    if (!q.trim()) { content.replaceChildren(el("div", { class: "empty" }, "Type to search.")); return; }
    const hits = quickSearch(q);
    state.list = hits.map((h) => h.d.key);
    const multi = COLS.length > 1;
    const quick = el("section", {},
      el("div", { class: "results-head" },
        el("h2", {}, hits.length ? `${hits.length} document${hits.length === 1 ? "" : "s"} match by number, date or subject` : "No number, date or subject matches"),
      ),
      el("ul", { class: "hit-list" }, hits.slice(0, 60).map(({ d, subs }) => {
        const li = el("li", { class: "hit", tabindex: "0" }, icon("pdf"),
          el("div", { class: "hit-body" },
            el("div", { class: "hit-title", html: `${highlight(docName(d), q)} <span class="muted">· ${multi ? esc(d.c.title) + " · " : ""}${fmtDate(d.d)} · ${d.p} pages</span>` }),
            el("div", { class: "hit-snip", html: highlight(subs.length ? "" : docSub(d), q) }),
            subs.length ? el("div", { class: "hit-pages" }, subs.map((s) =>
              el("div", { class: "hit-snip" },
                el("a", { href: openDocHref(d, s.p), onclick: (e) => e.stopPropagation() }, `p. ${s.p}`), " ",
                el("span", { html: highlight(s.t, q) })))) : null));
        li.addEventListener("click", () => (location.hash = openDocHref(d)));
        li.addEventListener("keydown", (e) => { if (e.key === "Enter") location.hash = openDocHref(d); });
        return li;
      })),
      hits.length > 60 ? el("p", { class: "muted" }, `Showing the first 60. Add another word to narrow it down.`) : null,
    );
    const token = ++ftToken;
    const boxes = COLS.map((c) => {
      const box = el("section", {});
      fullText(c, q, 0, box, token);
      return box;
    });
    content.replaceChildren(...boxes, quick);
  }

  async function fullText(c, q, offset, box, token) {
    const total = c.docs.reduce((s, d) => s + d.p, 0);
    const label = COLS.length > 1 ? ` in ${c.title}` : "";
    if (!c.onHf || !c.pagesConfig) {
      box.replaceChildren(el("div", { class: "ft-box" }, el("p", {}, `Full-text search${label} works once the files are on Hugging Face.`)));
      return;
    }
    box.replaceChildren(el("div", { class: "ft-box" }, el("p", {}, `Searching the full text of ${fmtNum(total)} pages${label}…`)));
    const url = `https://datasets-server.huggingface.co/search?dataset=${encodeURIComponent(c.dataset)}&config=${encodeURIComponent(c.pagesConfig)}&split=train&query=${encodeURIComponent(q)}&offset=${offset}&length=20`;
    let data;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status}`);
      data = await r.json();
    } catch (e) {
      if (token !== ftToken) return;
      box.replaceChildren(el("div", { class: "ft-box" },
        el("p", {}, `Full-text search${label} is not available right now (Hugging Face may still be indexing the dataset). The results below only cover numbers, dates and subjects.`),
        el("a", { class: "btn", href: `https://huggingface.co/datasets/${c.dataset}/viewer/${c.pagesConfig}`, target: "_blank", rel: "noopener" }, icon("open", ""), "Search on Hugging Face")));
      return;
    }
    if (token !== ftToken) return;
    const n = data.num_rows_total || 0;
    const rows = (data.rows || []).map((r) => r.row);
    const head = el("div", { class: "results-head" },
      el("h2", {}, n ? `${fmtNum(n)} page${n === 1 ? "" : "s"}${label} contain “${q}”` : `No page${label} contains “${q}”`),
      n ? el("span", { class: "muted" }, `Showing ${offset + 1}–${offset + rows.length}`) : null);
    const list = el("ul", { class: "hit-list" }, rows.map((r) => {
      const d = state.byKey.get(`${c.id}/${r.id}`);
      const title = d ? docName(d) : r.id;
      const href = d ? openDocHref(d, r.page) : "#";
      const li = el("li", { class: "hit", tabindex: "0" }, icon("pdf"),
        el("div", { class: "hit-body" },
          el("div", { class: "hit-title", html: `${esc(title)} <span class="muted">· ${d ? fmtDate(d.d) : esc(r.date)} · page ${r.page}</span>` }),
          el("div", { class: "hit-snip", html: highlight(snippet(r.text || "", q), q) })));
      li.addEventListener("click", () => (location.hash = href));
      li.addEventListener("keydown", (e) => { if (e.key === "Enter") location.hash = href; });
      return li;
    }));
    const pager = el("div", { class: "pager" },
      offset > 0 ? el("button", { class: "btn", onclick: () => fullText(c, q, Math.max(0, offset - 20), box, token) }, "Previous") : null,
      offset + rows.length < n ? el("button", { class: "btn", onclick: () => fullText(c, q, offset + 20, box, token) }, "Next 20 pages") : null);
    box.replaceChildren(head, list, pager);
  }

  function setSort(v) {
    state.sort = v;
    localSet("sort", v);
    $("#sortSel").value = [...$("#sortSel").options].some((o) => o.value === v) ? v : "";
    lastListKey = null;
    route();
  }
  function setLayout(v) {
    state.layout = v;
    localSet("layout", v);
    $("#listBtn").setAttribute("aria-pressed", v === "list");
    $("#gridBtn").setAttribute("aria-pressed", v === "grid");
    lastListKey = null;
    route();
  }

  // ---------- viewer ----------
  const viewer = (() => {
    const root = $("#viewer");
    const pdfPane = $("#pdfPane"), textPane = $("#textPane");
    const pagesBox = $("#pdfPages"), scroller = $("#pdfScroll");
    const pageIn = $("#pageIn");
    let cur = null; // { d, view, page }
    let pdf = null, pdfFor = null, loadingTask = null;
    let zoom = 1, baseW = 0, ratio = 1.414;
    let renderObs = null, pageObs = null;
    const visible = new Map();
    let mdFor = null;
    let syncing = false;

    function hashUpdate() {
      if (!cur) return;
      history.replaceState(null, "", setDocParams(cur.d, cur.view, cur.page));
    }

    function open(d, view, page) {
      const same = cur && cur.d === d;
      if (same && cur.view === view && Math.abs(cur.page - page) === 0) return;
      cur = { d, view, page };
      root.hidden = false;
      document.body.style.overflow = "hidden";
      $("#vTitle").textContent = `${docName(d)}${d.k === "other" ? "" : " · " + d.t}`;
      $("#vSub").textContent = `${fmtDate(d.d, true)} · ${d.p} pages${d.note ? " · " + d.note : ""}`;
      document.title = `${docName(d)} (${fmtDate(d.d)}) · ${d.c.title}`;
      buildDlMenu(d);
      const i = state.list.indexOf(d.key);
      $("#vPrev").disabled = i <= 0;
      $("#vNext").disabled = i < 0 || i >= state.list.length - 1;
      showView(view, page);
    }

    function close(fromRoute) {
      if (root.hidden) return;
      root.hidden = true;
      document.body.style.overflow = "";
      document.title = cfg.title;
      cur = null;
      $("#vDlMenu").hidden = true;
      if (!fromRoute) location.hash = setDocParams(null);
    }

    function showView(view, page) {
      cur.view = view;
      $("#tabPdf").setAttribute("aria-selected", view === "pdf");
      $("#tabText").setAttribute("aria-selected", view === "text");
      pdfPane.hidden = view !== "pdf";
      textPane.hidden = view !== "text";
      if (view === "pdf") loadPdf(cur.d, page);
      else loadText(cur.d, page);
    }

    function buildDlMenu(d) {
      const m = $("#vDlMenu");
      m.replaceChildren(
        el("a", { href: dlUrl(d.c, d.pdf), download: fileName(d, "pdf") }, icon("pdf"), "Original PDF (scan)", el("small", {}, fmtSize(d.pb))),
        el("a", { href: dlUrl(d.c, d.md), download: fileName(d, "md") }, icon("text", ""), "Text (Markdown)", el("small", {}, fmtSize(d.mb))),
        d.c.onHf ? el("a", { href: hfBlob(d.c, d.pdf), target: "_blank", rel: "noopener" }, icon("open", ""), "Open on Hugging Face") : null,
      );
    }

    // ----- PDF -----
    async function loadPdf(d, page) {
      if (pdfFor === d.key && pdf) { scrollToPage(page); return; }
      teardownPdf();
      pdfFor = d.key;
      pagesBox.replaceChildren(el("div", { class: "pdf-msg" }, `Loading ${fmtSize(d.pb)} PDF…`));
      $("#pageOf").textContent = `of ${d.p}`;
      pageIn.value = page;
      if (!window.pdfjsLib) return pdfFailed(d, "PDF viewer did not load.");
      try {
        pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
        loadingTask = pdfjsLib.getDocument({ url: fileUrl(d.c, d.pdf), disableAutoFetch: true, isEvalSupported: false });
        const doc = await loadingTask.promise;
        if (pdfFor !== d.key) { doc.destroy(); return; }
        pdf = doc;
        const p1 = await pdf.getPage(1);
        const vp = p1.getViewport({ scale: 1 });
        ratio = vp.height / vp.width;
        layoutPages();
        scrollToPage(page, true);
      } catch (e) {
        if (pdfFor === d.key) pdfFailed(d, e && e.message);
      }
    }

    function pdfFailed(d, why) {
      pagesBox.replaceChildren(el("div", { class: "pdf-msg" },
        el("p", {}, "This PDF could not be shown here."),
        why ? el("p", { class: "muted", style: "color:#bdc1c6" }, String(why)) : null,
        el("p", {}, el("a", { href: fileUrl(d.c, d.pdf), target: "_blank", rel: "noopener" }, "Open the PDF in a new tab"), " or ",
          el("a", { href: "#", onclick: (e) => { e.preventDefault(); showView("text", cur.page); } }, "read the text version"), ".")));
    }

    function teardownPdf() {
      if (renderObs) renderObs.disconnect();
      if (pageObs) pageObs.disconnect();
      renderObs = pageObs = null;
      visible.clear();
      if (loadingTask) { try { loadingTask.destroy(); } catch { /* ignore */ } }
      loadingTask = null;
      pdf = null;
      pdfFor = null;
      pagesBox.replaceChildren();
    }

    function pageWidth() {
      const avail = Math.min(scroller.clientWidth - 32, 1000);
      baseW = Math.max(240, avail);
      return Math.round(baseW * zoom);
    }

    function layoutPages() {
      if (renderObs) renderObs.disconnect();
      if (pageObs) pageObs.disconnect();
      const w = pageWidth();
      const h = Math.round(w * ratio);
      const n = pdf.numPages;
      $("#pageOf").textContent = `of ${n}`;
      pageIn.max = n;
      $("#zoomLbl").textContent = `${Math.round(zoom * 100)}%`;
      const frag = document.createDocumentFragment();
      for (let i = 1; i <= n; i++) {
        frag.append(el("div", { class: "pdf-page", "data-page": i, style: `width:${w}px;height:${h}px` }, el("span", { class: "pnum" }, String(i))));
      }
      pagesBox.replaceChildren(frag);
      renderObs = new IntersectionObserver((entries) => {
        for (const en of entries) {
          const box = en.target;
          if (en.isIntersecting) renderPage(box);
          else dropPage(box);
        }
      }, { root: scroller, rootMargin: "1200px 0px" });
      pageObs = new IntersectionObserver((entries) => {
        for (const en of entries) visible.set(+en.target.dataset.page, en.intersectionRatio);
        let best = 0, bestR = 0;
        for (const [p, r] of visible) if (r > bestR) { best = p; bestR = r; }
        if (best && !syncing && cur && best !== cur.page) {
          cur.page = best;
          pageIn.value = best;
          hashUpdate();
        }
      }, { root: scroller, threshold: [0, 0.25, 0.5, 0.75, 1] });
      pagesBox.querySelectorAll(".pdf-page").forEach((b) => { renderObs.observe(b); pageObs.observe(b); });
    }

    async function renderPage(box) {
      if (box._rendering || box.querySelector("canvas")) return;
      box._rendering = true;
      const doc = pdf;
      try {
        const page = await doc.getPage(+box.dataset.page);
        if (doc !== pdf) return;
        const cssW = box.clientWidth;
        const vp1 = page.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const vp = page.getViewport({ scale: (cssW / vp1.width) * dpr });
        const canvas = el("canvas", { width: Math.floor(vp.width), height: Math.floor(vp.height) });
        box.style.height = `${Math.round(cssW * (vp1.height / vp1.width))}px`;
        box._task = page.render({ canvasContext: canvas.getContext("2d"), viewport: vp });
        await box._task.promise;
        if (doc === pdf && box.isConnected) box.append(canvas);
      } catch { /* cancelled or failed page */ }
      finally { box._rendering = false; box._task = null; }
    }
    function dropPage(box) {
      if (box._task) { try { box._task.cancel(); } catch { /* ignore */ } }
      const c = box.querySelector("canvas");
      if (c) { c.width = c.height = 0; c.remove(); }
    }

    function scrollToPage(page, instant) {
      const n = pdf ? pdf.numPages : cur.d.p;
      page = Math.min(Math.max(1, page || 1), n);
      cur.page = page;
      pageIn.value = page;
      const box = pagesBox.querySelector(`.pdf-page[data-page="${page}"]`);
      if (!box) return;
      syncing = true;
      scroller.scrollTop = box.offsetTop - 8;
      setTimeout(() => { syncing = false; }, instant ? 50 : 300);
      hashUpdate();
    }

    function setZoom(z) {
      if (!pdf) return;
      const keep = cur.page;
      zoom = Math.min(3, Math.max(0.5, z));
      layoutPages();
      scrollToPage(keep, true);
    }

    // ----- Text -----
    async function loadText(d, page) {
      const body = $("#mdBody");
      if (mdFor !== d.key) {
        mdFor = d.key;
        body.innerHTML = `<p class="muted">Loading text…</p>`;
        try {
          const r = await fetch(fileUrl(d.c, d.md));
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          let md = await r.text();
          if (mdFor !== d.key) return;
          md = md.replace(/^\[Page (\d+)\]\s*$/gm, (_, n) =>
            `\n<div class="page-mark" id="pm-${n}"><button type="button" class="pg-chip" data-page="${n}" title="Open page ${n} of the original PDF">Page ${n} ↗</button></div>\n`);
          const html = marked.parse(md, { gfm: true, breaks: false });
          body.innerHTML = DOMPurify.sanitize(html, { ADD_ATTR: ["data-page"] });
        } catch (e) {
          mdFor = null;
          body.replaceChildren(el("p", {}, `Could not load the text (${e.message}). `,
            el("a", { href: fileUrl(d.c, d.md), target: "_blank", rel: "noopener" }, "Open it directly"), "."));
          return;
        }
      }
      const mark = page > 1 ? document.getElementById(`pm-${page}`) : null;
      textPane.scrollTop = mark ? mark.offsetTop - 12 : 0;
      cur.page = page;
      hashUpdate();
    }

    function textCurrentPage() {
      const marks = textPane.querySelectorAll(".page-mark");
      let p = 1;
      const top = textPane.scrollTop + 40;
      for (const m of marks) { if (m.offsetTop <= top) p = +m.id.slice(3); else break; }
      return p;
    }

    // ----- events -----
    $("#vClose").addEventListener("click", () => close(false));
    $("#tabPdf").addEventListener("click", () => {
      if (!cur || cur.view === "pdf") return;
      const p = textCurrentPage();
      showView("pdf", p);
      hashUpdate();
    });
    $("#tabText").addEventListener("click", () => {
      if (!cur || cur.view === "text") return;
      showView("text", cur.page);
    });
    $("#mdBody").addEventListener("click", (e) => {
      const b = e.target.closest(".pg-chip[data-page]");
      if (!b) return;
      showView("pdf", +b.dataset.page);
      hashUpdate();
    });
    let textScrollT = 0;
    textPane.addEventListener("scroll", () => {
      clearTimeout(textScrollT);
      textScrollT = setTimeout(() => { if (cur && cur.view === "text") { cur.page = textCurrentPage(); hashUpdate(); } }, 200);
    });
    pageIn.addEventListener("change", () => scrollToPage(+pageIn.value));
    $("#zoomIn").addEventListener("click", () => setZoom(zoom + 0.25));
    $("#zoomOut").addEventListener("click", () => setZoom(zoom - 0.25));
    let resizeT = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeT);
      resizeT = setTimeout(() => { if (pdf && !root.hidden && cur.view === "pdf") setZoom(zoom); }, 250);
    });
    const step = (dir) => {
      if (!cur) return;
      const i = state.list.indexOf(cur.d.key) + dir;
      if (i < 0 || i >= state.list.length) return;
      location.hash = setDocParams(state.byKey.get(state.list[i]), cur.view, 1);
    };
    $("#vPrev").addEventListener("click", () => step(-1));
    $("#vNext").addEventListener("click", () => step(1));
    $("#vCopy").addEventListener("click", async () => {
      hashUpdate();
      try { await navigator.clipboard.writeText(location.href); toast("Link copied. It opens this document at this page."); }
      catch { toast(location.href); }
    });
    $("#vDl").addEventListener("click", (e) => {
      e.stopPropagation();
      const m = $("#vDlMenu");
      m.hidden = !m.hidden;
      $("#vDl").setAttribute("aria-expanded", !m.hidden);
    });
    document.addEventListener("click", () => { $("#vDlMenu").hidden = true; $("#vDl").setAttribute("aria-expanded", "false"); });
    document.addEventListener("keydown", (e) => {
      if (root.hidden) return;
      if (e.key === "Escape") close(false);
    });

    return { open, close };
  })();

  // ---------- bulk download (ZIP built in the browser) ----------
  // Files are fetched one after another (a few in flight) and written into an uncompressed ZIP
  // (PDF scans don't compress). Where the browser can save straight to disk (Chrome, Edge) the ZIP
  // streams to the file, so even the whole collection uses little memory; elsewhere it is assembled
  // as a Blob first.
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  function zipWriter(sink) {
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const central = [];
    let offset = 0;
    const header = (size, fill) => { const b = new Uint8Array(size); fill(new DataView(b.buffer)); return b; };
    return {
      async add(name, data) {
        if (offset + data.length > 0xfffffff0) throw new Error("The ZIP would be over 4 GB; pick a smaller folder.");
        const nb = enc.encode(name), crc = crc32(data), at = offset;
        const local = header(30, (v) => {
          v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
          v.setUint16(10, dosTime, true); v.setUint16(12, dosDate, true); v.setUint32(14, crc, true);
          v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, nb.length, true); v.setUint16(28, 0, true);
        });
        await sink.write(local); await sink.write(nb); await sink.write(data);
        offset += 30 + nb.length + data.length;
        central.push({ nb, crc, size: data.length, at });
      },
      async finish() {
        const start = offset;
        for (const f of central) {
          const h = header(46, (v) => {
            v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(8, 0x0800, true);
            v.setUint16(10, 0, true); v.setUint16(12, dosTime, true); v.setUint16(14, dosDate, true); v.setUint32(16, f.crc, true);
            v.setUint32(20, f.size, true); v.setUint32(24, f.size, true); v.setUint16(28, f.nb.length, true); v.setUint32(42, f.at, true);
          });
          await sink.write(h); await sink.write(f.nb);
          offset += 46 + f.nb.length;
        }
        await sink.write(header(22, (v) => {
          v.setUint32(0, 0x06054b50, true); v.setUint16(8, central.length, true); v.setUint16(10, central.length, true);
          v.setUint32(12, offset - start, true); v.setUint32(16, start, true);
        }));
        await sink.close();
      },
    };
  }

  const canStream = typeof window.showSaveFilePicker === "function";
  async function openSink(fileName) {
    if (canStream) {
      const handle = await window.showSaveFilePicker({ suggestedName: fileName, types: [{ description: "ZIP file", accept: { "application/zip": [".zip"] } }] });
      const w = await handle.createWritable();
      return { write: (b) => w.write(b), close: () => w.close(), abort: () => w.abort().catch(() => {}) };
    }
    const parts = [];
    return {
      write: async (b) => { parts.push(b); },
      close: async () => {
        const url = URL.createObjectURL(new Blob(parts, { type: "application/zip" }));
        parts.length = 0;
        const a = el("a", { href: url, download: fileName });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      },
      abort: async () => { parts.length = 0; },
    };
  }

  let zipCur = null; // folder offered by the toolbar button
  let zipJob = null; // { abort: AbortController } while a download runs
  function setZip(z) {
    zipCur = z && z.docs.length ? z : null;
    $("#zipBtn").hidden = !zipCur;
  }

  function zipFiles(z, what) {
    const files = [];
    for (const d of z.docs) {
      if (what !== "md") files.push({ path: d.pdf, size: d.pb });
      if (what !== "pdf") files.push({ path: d.md, size: d.mb });
    }
    return files;
  }

  function openZip(z) {
    if (zipJob) return $("#zipDlg").showModal();
    const dlg = $("#zipDlg");
    dlg._z = z;
    $("#zipTitle").textContent = "Download folder as ZIP";
    $("#zipSub").textContent = `${z.title}: ${fmtNum(z.docs.length)} document${z.docs.length === 1 ? "" : "s"}, ${fmtNum(z.docs.reduce((s, d) => s + d.p, 0))} pages`;
    const sz = (w) => zipFiles(z, w).reduce((s, f) => s + f.size, 0);
    const big = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : fmtSize(b));
    $("#zipSzBoth").textContent = big(sz("both"));
    $("#zipSzPdf").textContent = big(sz("pdf"));
    $("#zipSzMd").textContent = big(sz("md"));
    const note = () => {
      const what = $("#zipForm").what.value;
      const b = sz(what);
      $("#zipNote").textContent = !canStream && b > 1e9
        ? `This is ${big(b)}. Your browser has to hold the whole ZIP in memory before saving it, which may fail. Chrome or Edge save it straight to disk; or pick one year at a time, or use the command line below.`
        : canStream ? "You'll be asked where to save the file; it is written as it downloads." : "";
    };
    $("#zipForm").what.forEach((r) => (r.onchange = note));
    note();
    $("#zipCmd").textContent = `hf download ${z.c.dataset} --repo-type dataset --local-dir ${z.c.id}`;
    $("#zipProg").hidden = true;
    $("#zipWhat").disabled = false;
    $("#zipGo").disabled = false;
    $("#zipCancel").textContent = "Cancel";
    dlg.showModal();
  }

  async function runZip() {
    const dlg = $("#zipDlg"), z = dlg._z;
    const what = $("#zipForm").what.value;
    const files = zipFiles(z, what);
    const total = files.reduce((s, f) => s + f.size, 0);
    const suffix = what === "both" ? "" : what === "pdf" ? "-pdf" : "-text";
    const fileName = `${z.file}${suffix}.zip`;
    let sink;
    try { sink = await openSink(fileName); } catch (e) { if (e.name !== "AbortError") toast(e.message); return; }
    const ac = new AbortController();
    zipJob = { ac };
    $("#zipWhat").disabled = true;
    $("#zipGo").disabled = true;
    $("#zipCancel").textContent = "Stop";
    $("#zipProg").hidden = false;
    const bar = $("#zipBar"), status = $("#zipStatus");
    bar.value = 0;
    const big = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : fmtSize(b));
    let done = 0, bytes = 0;
    const get = async (f) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const r = await fetch(fileUrl(z.c, f.path), { signal: ac.signal });
          if (!r.ok) throw new Error(`${r.status} for ${f.path}`);
          return new Uint8Array(await r.arrayBuffer());
        } catch (e) {
          if (ac.signal.aborted || attempt >= 2) throw e;
          await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
        }
      }
    };
    try {
      const zw = zipWriter(sink);
      const AHEAD = 4;
      const pending = [];
      let next = 0;
      const fill = () => { while (next < files.length && pending.length < AHEAD) { const f = files[next++]; const p = get(f); p.catch(() => {}); pending.push({ f, p }); } };
      fill();
      while (pending.length) {
        const { f, p } = pending.shift();
        const data = await p;
        fill();
        await zw.add(`${z.file}/${f.path}`, data);
        done++; bytes += data.length;
        bar.value = total ? bytes / total : done / files.length;
        status.textContent = `${fmtNum(done)} of ${fmtNum(files.length)} files · ${big(bytes)} of ${big(total)}`;
      }
      status.textContent = canStream ? "Finishing…" : "Preparing the file…";
      await zw.finish();
      zipJob = null;
      dlg.close();
      toast(`Saved ${fileName} (${fmtNum(files.length)} files)`);
    } catch (e) {
      ac.abort();
      await sink.abort();
      zipJob = null;
      $("#zipWhat").disabled = false;
      $("#zipGo").disabled = false;
      $("#zipCancel").textContent = "Cancel";
      status.textContent = e.name === "AbortError" ? "Stopped. Nothing was saved." : `Download failed: ${e.message}. Nothing was saved; try again.`;
    }
  }

  function wireZip() {
    const dlg = $("#zipDlg");
    $("#zipBtn").addEventListener("click", () => zipCur && openZip(zipCur));
    $("#zipGo").addEventListener("click", runZip);
    $("#zipCancel").addEventListener("click", () => { if (zipJob) zipJob.ac.abort(); else dlg.close(); });
    dlg.addEventListener("cancel", (e) => { if (zipJob) e.preventDefault(); });
    window.addEventListener("beforeunload", (e) => { if (zipJob) e.preventDefault(); });
  }

  // ---------- chrome ----------
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), 3500);
  }
  function closeSidebar() { $("#sidebar").classList.remove("open"); $("#scrim").classList.remove("open"); }

  const NAV_ICONS = {
    home: '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>',
    all: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm4 18H6V4h7v5h5v11z"/>',
    recent: '<path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/>',
    other: '<path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/>',
    folder: ICONS.folder,
  };
  function navItem(href, label, iconName, active, count) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.innerHTML = NAV_ICONS[iconName];
    return el("a", { class: "nav-item" + (active ? " active" : ""), href }, s, el("span", {}, label),
      count != null ? el("span", { class: "count" }, String(count)) : null);
  }

  function buildSidebar(active) {
    const c = state.col;
    const items = [navItem("#/", "Home", "home", active === "home")];
    items.push(el("div", { class: "nav-label" }, "Collections"));
    for (const col of COLS) items.push(navItem(`#/${col.id}`, col.title, "folder", c === col && active === "root", col.docs.length));
    if (c) {
      items.push(el("div", { class: "nav-label" }, c.title));
      items.push(navItem(`#/${c.id}/all`, "All documents", "all", active === "all"));
      items.push(navItem(`#/${c.id}/recent`, "Latest", "recent", active === "recent"));
      if (c.docs.some((d) => d.k !== "minutes")) items.push(navItem(`#/${c.id}/other`, c.otherLabel || "Corrigenda & other", "other", active === "other"));
      items.push(el("div", { class: "nav-label" }, "Years"));
      for (const y of [...c.years].sort((a, b) => b.y - a.y)) items.push(navItem(`#/${c.id}/y/${y.y}`, String(y.y), "folder", active === "y" + y.y, y.count));
    }
    $("#nav").replaceChildren(...items);
    const foot = $("#navFoot");
    const links = [];
    if (c) {
      links.push(el("a", { href: `https://huggingface.co/datasets/${c.dataset}`, target: "_blank", rel: "noopener" }, "Dataset on Hugging Face"));
      links.push(el("a", { href: dlUrl(c, "documents.csv") }, "Download the list (CSV)"));
      if (c.source) links.push(el("a", { href: c.source.url, target: "_blank", rel: "noopener" }, `Source: ${c.source.label}`));
      if (c.generated) links.push(el("span", {}, `Index updated ${fmtDate(c.generated.slice(0, 10))}`));
    }
    if (cfg.repo) links.push(el("a", { href: cfg.repo, target: "_blank", rel: "noopener" }, "Code on GitHub"));
    foot.replaceChildren(...links);
  }

  function wire() {
    $("#brandTitle").textContent = cfg.title || "Documents";
    document.title = cfg.title || "Documents";
    $("#sortSel").value = state.sort;
    $("#sortSel").addEventListener("change", (e) => setSort(e.target.value));
    $("#listBtn").addEventListener("click", () => setLayout("list"));
    $("#gridBtn").addEventListener("click", () => setLayout("grid"));
    $("#listBtn").setAttribute("aria-pressed", state.layout === "list");
    $("#gridBtn").setAttribute("aria-pressed", state.layout === "grid");
    $("#menuBtn").addEventListener("click", () => { $("#sidebar").classList.add("open"); $("#scrim").classList.add("open"); });
    $("#scrim").addEventListener("click", closeSidebar);

    const q = $("#q");
    let t = 0;
    let before = "#/";
    const runSearch = (replace) => {
      const v = q.value.trim();
      const cur = parseHash();
      if (!v) { if (cur.parts[0] === "search") location.hash = before; return; }
      if (cur.parts[0] !== "search") before = location.hash || "#/";
      const h = `#/search/${encodeURIComponent(v)}`;
      if (replace && cur.parts[0] === "search") { history.replaceState(null, "", h); route(); }
      else location.hash = h;
    };
    q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => runSearch(true), 450); });
    $("#searchForm").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(t); runSearch(true); q.blur(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== q && !/input|textarea|select/i.test(document.activeElement.tagName) && $("#viewer").hidden) {
        e.preventDefault();
        q.focus();
        q.select();
      }
    });
    window.addEventListener("hashchange", route);
    wireZip();
  }

  async function loadCollection(c) {
    const r = await fetch(c.index, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${c.title}: HTTP ${r.status}`);
    const data = await r.json();
    c.generated = data.generated || "";
    c.docs = data.docs;
    const years = new Map();
    for (const d of c.docs) {
      d.c = c;
      d.key = `${c.id}/${d.id}`;
      buildHaystack(d);
      state.byKey.set(d.key, d);
      const y = +d.d.slice(0, 4);
      const e = years.get(y) || { y, count: 0 };
      e.count++;
      years.set(y, e);
    }
    c.years = [...years.values()];
  }

  async function init() {
    wire();
    const failed = [];
    await Promise.all(COLS.map((c) => loadCollection(c).catch((e) => { c.docs = []; c.years = []; failed.push(e.message); })));
    state.docs = COLS.flatMap((c) => c.docs);
    if (failed.length) {
      const n = $("#notice");
      n.textContent = `Could not load: ${failed.join("; ")}.`;
      n.hidden = false;
    }
    route();
  }

  init();
})();
