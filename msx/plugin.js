/* TSM Player - plugin de interação MSX (ES5, compatível com TVs antigas)
   Preto, branco e cinza. Aceita qualquer lista M3U/M3U8 ou servidor Xtream Codes.
   Sem restrição de provedor parceiro. Configuração guardada só na TV (localStorage). */
(function () {
"use strict";
/* Endereço do próprio plugin, descoberto sozinho: funciona em qualquer
   hospedagem/domínio sem precisar editar este arquivo. */
var PLUGIN_URL = (typeof window !== "undefined" && window.location &&
  /^https?:/.test(window.location.href))
  ? window.location.href.split(/[?#]/)[0]
  : "https://thainanmontecio.github.io/msx/plugin.html?v=2";
var CFG_KEY = "manoplayer_config_v1";
var FAV_KEY = "manoplayer_favorites_v1";
var cache = { live: null, vod: null, series: null, all: null };
var kb = { field: null, value: "", secret: false };

function load(key, def) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
function cfg() { return load(CFG_KEY, { type: "xtream", host: "", user: "", pass: "", m3u: "" }); }
var BG = "https://thainanmontecio.github.io/msx/bg5.jpg";
function underlay() { return { items: [{ type: "space", layout: "0,0,12,6", image: BG, imageFiller: "cover", imageScreenFiller: "cover", imageOverlay: 0, color: "transparent" }] }; }
function favs() { return load(FAV_KEY, []); }
function isFav(url) { var f = favs(); for (var i = 0; i < f.length; i++) if (f[i].url === url) return true; return false; }
function toggleFav(item) {
  var f = favs(), out = [], found = false;
  for (var i = 0; i < f.length; i++) { if (f[i].url === item.url) found = true; else out.push(f[i]); }
  if (!found) out.push(item);
  save(FAV_KEY, out); return !found;
}
function trim(s) { return (s || "").replace(/^\s+|\s+$/g, ""); }
function hostBase(c) {
  var h = trim(c.host);
  if (h && h.indexOf("http://") !== 0 && h.indexOf("https://") !== 0) h = "http://" + h;
  return h.replace(/\/+$/, "");
}
function configured(c) { return c.type === "m3u" ? !!trim(c.m3u) : !!(trim(c.host) && trim(c.user)); }

function xhr(url, cb) {
  var x = new XMLHttpRequest();
  x.open("GET", url, true);
  x.onreadystatechange = function () {
    if (x.readyState === 4) {
      if (x.status >= 200 && x.status < 300) cb(null, x.responseText);
      else cb("HTTP " + x.status, null);
    }
  };
  x.onerror = function () { cb("rede/CORS", null); };
  try { x.send(); } catch (e) { cb(String(e), null); }
}
function xtream(c, action, extra, cb) {
  var url = hostBase(c) + "/player_api.php?username=" + encodeURIComponent(c.user) +
    "&password=" + encodeURIComponent(c.pass) + (action ? "&action=" + action : "") + (extra || "");
  xhr(url, function (err, txt) {
    if (err) return cb(err, null);
    try { cb(null, JSON.parse(txt)); } catch (e) { cb("resposta inválida do servidor", null); }
  });
}

/* ---------- M3U ---------- */
function parseM3U(txt) {
  var lines = txt.split(/\r?\n/), items = [], cur = null;
  for (var i = 0; i < lines.length; i++) {
    var l = trim(lines[i]);
    if (l.indexOf("#EXTINF") === 0) {
      var name = l.substring(l.lastIndexOf(",") + 1);
      var logo = (l.match(/tvg-logo="([^"]*)"/) || [])[1] || "";
      var group = (l.match(/group-title="([^"]*)"/) || [])[1] || "Sem categoria";
      cur = { name: trim(name), image: logo, category: group };
    } else if (l && l.charAt(0) !== "#" && cur) {
      cur.url = l; items.push(cur); cur = null;
    }
  }
  return items;
}
function guessKind(it) {
  var g = (it.category || "").toLowerCase(), u = (it.url || "").toLowerCase();
  if (u.indexOf("/series/") >= 0 || /s[ée]rie/.test(g)) return "series";
  if (u.indexOf("/movie/") >= 0 || /filme|movie|vod/.test(g)) return "vod";
  return "live";
}

/* ---------- Carregar dados ---------- */
function loadKind(kind, cb) {
  if (cache[kind]) return cb(null, cache[kind]);
  var c = cfg();
  if (!configured(c)) return cb("sem-lista", null);
  if (c.type === "m3u") {
    if (cache.all) { cache[kind] = filterKind(cache.all, kind); return cb(null, cache[kind]); }
    xhr(trim(c.m3u), function (err, txt) {
      if (err) return cb(err, null);
      cache.all = parseM3U(txt);
      cache[kind] = filterKind(cache.all, kind);
      cb(null, cache[kind]);
    });
    return;
  }
  var action = kind === "live" ? "get_live_streams" : kind === "vod" ? "get_vod_streams" : "get_series";
  var catAction = kind === "live" ? "get_live_categories" : kind === "vod" ? "get_vod_categories" : "get_series_categories";
  xtream(c, catAction, "", function (err, cats) {
    var catMap = {};
    if (!err && cats && cats.length) for (var i = 0; i < cats.length; i++) catMap[cats[i].category_id] = cats[i].category_name;
    xtream(c, action, "", function (err2, rows) {
      if (err2) return cb(err2, null);
      var base = hostBase(c), items = [];
      rows = rows || [];
      for (var j = 0; j < rows.length; j++) {
        var r = rows[j], url = "";
        if (kind === "live") url = base + "/live/" + c.user + "/" + c.pass + "/" + r.stream_id + ".m3u8";
        else if (kind === "vod") url = base + "/movie/" + c.user + "/" + c.pass + "/" + r.stream_id + "." + (r.container_extension || "mp4");
        else url = ""; /* séries abrem episódios */
        items.push({ name: r.name || "Sem nome", image: r.stream_icon || r.cover || "", category: catMap[r.category_id] || "Sem categoria", url: url, seriesId: r.series_id || null, kind: kind });
      }
      cache[kind] = items; cb(null, items);
    });
  });
}
function filterKind(all, kind) {
  var out = [];
  for (var i = 0; i < all.length; i++) if (guessKind(all[i]) === kind) { all[i].kind = kind; out.push(all[i]); }
  return out;
}

/* ---------- Telas MSX (preto/branco/cinza) ---------- */
function msg(headline, text, icon) {
  return { cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages", headline: headline, pages: [{ items: [
    { type: "default", layout: "2,1,8,4", color: "msx-glass", icon: icon || "info", iconSize: "medium",
      label: "{col:msx-white}" + headline, titleFooter: "{col:msx-white-soft}" + text, action: "back" }
  ] }] };
}
function needList() {
  return msg("Nenhuma lista configurada", "Vá em Configurações e adicione sua lista M3U ou servidor, usuário e senha.", "playlist-add");
}
function itemTile(it) {
  var fav = isFav(it.url || ("series:" + it.seriesId));
  var action = it.kind === "series" && it.seriesId
    ? "content:request:interaction:episodes:" + it.seriesId + "@" + PLUGIN_URL
    : "video:" + it.url;
  return {
    type: "default", layout: "0,0,3,2", color: "msx-glass",
    image: it.image || undefined, icon: it.image ? undefined : "play-circle-outline", iconSize: "medium",
    label: "{col:msx-white}" + it.name,
    titleFooter: "{col:msx-white-soft}" + (it.category || "") + (fav ? "  {ico:msx-white:favorite}" : ""),
    action: action,
    options: { headline: it.name, template: { type: "control", layout: "0,0,8,1", action: "[back|interaction:commit]",
      data: { action: "fav:toggle", item: { name: it.name, image: it.image || "", category: it.category || "", url: it.url || ("series:" + it.seriesId), kind: it.kind, seriesId: it.seriesId || null } } },
      items: [{ label: fav ? "Remover dos favoritos" : "Adicionar aos favoritos", icon: "favorite" }] }
  };
}
function grid(headline, items) {
  if (!items.length) return msg(headline, "Nada encontrado aqui.", "search-off");
  var tiles = [], max = 600;
  for (var i = 0; i < items.length && i < max; i++) tiles.push(itemTile(items[i]));
  return { cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages", headline: headline, template: { type: "default", layout: "0,0,3,2", color: "msx-glass" }, items: tiles };
}
function categories(kind, items) {
  var seen = {}, cats = [];
  for (var i = 0; i < items.length; i++) {
    var cat = items[i].category || "Sem categoria";
    if (!seen[cat]) { seen[cat] = 0; cats.push(cat); }
    seen[cat]++;
  }
  cats.sort();
  var tiles = [{ type: "default", layout: "0,0,3,2", color: "msx-white", icon: "apps", iconSize: "medium",
    label: "{col:msx-black}Todos", titleFooter: "{col:msx-glass}" + items.length + " itens",
    action: "content:request:interaction:list:" + kind + ":*@ " .replace(" ", "") + PLUGIN_URL }];
  for (var j = 0; j < cats.length && j < 300; j++) {
    tiles.push({ type: "default", layout: "0,0,3,2", color: "msx-glass", icon: "folder", iconSize: "medium",
      label: "{col:msx-white}" + cats[j], titleFooter: "{col:msx-white-soft}" + seen[cats[j]] + " itens",
      action: "content:request:interaction:list:" + kind + ":" + encodeURIComponent(cats[j]) + "@" + PLUGIN_URL });
  }
  var titles = { live: "TV ao vivo", vod: "Filmes", series: "Séries" };
  return { cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages", headline: titles[kind], template: { type: "default", layout: "0,0,3,2", color: "msx-glass" }, items: tiles };
}
function home() {
  var c = cfg();
  var cards = [
    ["live-tv", "TV ao vivo", "cats:live"], ["movie", "Filmes", "cats:vod"],
    ["video-library", "Séries", "cats:series"], ["favorite", "Favoritos", "favorites"],
    ["search", "Busca", "search"], ["settings", "Configurações", "settings"]
  ];
  var items = [];
  for (var i = 0; i < cards.length; i++) {
    items.push({ type: "default", layout: (i % 3) * 4 + "," + (2 + Math.floor(i / 3) * 2) + ",4,2",
      color: ["msx-blue","msx-red","msx-yellow","msx-glass","msx-glass","msx-glass"][i], icon: cards[i][0], iconSize: "medium",
      label: "{col:msx-white}" + cards[i][1],
      extensionLabel: "{col:msx-white-soft}" + ["Canais, esportes, notícias e muito mais","Os maiores sucessos em 4K","Temporadas completas e lançamentos","Seus canais e filmes salvos","Encontre filmes, séries e canais","Conta, aparência e reprodução"][i],
      action: "content:request:interaction:" + cards[i][2] + "@" + PLUGIN_URL });
  }
  return { cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages", extension: configured(c) ? "Lista configurada" : "Sem lista — vá em Configurações",
    pages: [{ items: items }] };
}

/* ---------- Configurações + teclado ---------- */
var FIELDS = [
  ["type", "Tipo de lista (xtream ou m3u)"],
  ["host", "Servidor / IP (ex.: http://exemplo.com:8080)"],
  ["user", "Usuário"], ["pass", "Senha"], ["m3u", "Link da lista M3U/M3U8"]
];
function settings() {
  var c = cfg(), items = [];
  for (var i = 0; i < FIELDS.length; i++) {
    var key = FIELDS[i][0], val = c[key] || "";
    if (key === "pass" && val) val = "••••••••";
    items.push({ type: "control", layout: "0," + i + ",12,1", color: "msx-glass", icon: "edit",
      label: "{col:msx-white}" + FIELDS[i][1], extensionLabel: "{col:msx-white-soft}" + (val || "toque para digitar"),
      action: key === "type" ? "content:request:interaction:type@" + PLUGIN_URL : "content:request:interaction:kb:" + key + "@" + PLUGIN_URL });
  }
  items.push({ type: "control", layout: "4,5,4,1", color: "msx-white", icon: "check-circle",
    label: "{col:msx-black}SALVAR CONFIGURAÇÕES", action: "interaction:commit", data: { action: "cfg:test" } });
  return { cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages", headline: "Configurações",
    pages: [{ items: items }] };
}
function keyboard() {
  var items = [];
  var shown = kb.secret ? kb.value.replace(/./g, "\u2022") : kb.value;
  items.push({ type: "space", layout: "0,1,9,1", color: "msx-glass",
    headline: "{col:msx-white}" + (shown || "Digite aqui...") });
  function key(ch, x, y, w, label) {
    items.push({ type: "button", layout: x + "," + y + "," + (w || 1) + ",1", color: "msx-glass",
      label: label || ch, action: "interaction:commit", data: { action: "kb:char:" + ch } });
  }
  function row(str, y) { for (var i = 0; i < str.length && i < 9; i++) key(str.charAt(i), i, y); }
  row("12345678", 2); key("9", 8, 2);
  row("qwertyuio", 3);
  row("asdfghjkl", 4);
  row("zxcvbnm", 5); key(".", 7, 5); key(":", 8, 5);
  items.push({ type: "button", layout: "9,2,3,1", color: "msx-glass", label: "Apagar",
    action: "interaction:commit", data: { action: "kb:back" } });
  items.push({ type: "button", layout: "9,3,3,1", color: "msx-glass", label: "Eliminar Tudo",
    action: "interaction:commit", data: { action: "kb:clear" } });
  items.push({ type: "button", layout: "9,4,3,1", color: "msx-white", label: "{col:msx-black}Concluído",
    action: "interaction:commit", data: { action: "kb:done" } });
  items.push({ type: "button", layout: "9,5,3,1", color: "msx-glass", label: "Cancelar",
    action: "content:request:interaction:settings@" + PLUGIN_URL });
  key("p", 9, 1); key("-", 10, 1); key("/", 11, 1);
  key("@", 10, 0); key("_", 11, 0);
  items.push({ type: "button", layout: "9,0,1,1", color: upper ? "msx-white" : "msx-glass",
    label: (upper ? "{col:msx-black}" : "") + "ABC", action: "interaction:commit", data: { action: "kb:case" } });
  items.push({ type: "button", layout: "0,0,3,1", color: "msx-glass", label: "espaço",
    action: "interaction:commit", data: { action: "kb:char: " } });
  key("www.", 3, 0, 3, "www."); key(".com", 6, 0, 3, ".com");
  return { cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages",
    headline: "Digitar", pages: [{ items: items }] };
}
var upper = false;

/* ---------- Handler ---------- */
function Handler() {
  this.init = function () {};
  this.ready = function () {};
  this.handleData = function (data) {
    if (!data || !data.data || !data.data.action) return;
    var a = data.data.action;
    if (a === "fav:toggle") { toggleFav(data.data.item); TVXInteractionPlugin.executeAction("reload:content"); }
    else if (a.indexOf("kb:char:") === 0) { var ch = a.substr(8); kb.value += upper ? ch.toUpperCase() : ch; TVXInteractionPlugin.executeAction("reload:content"); }
    else if (a === "kb:clear") { kb.value = ""; TVXInteractionPlugin.executeAction("reload:content"); }
    else if (a === "kb:back") { kb.value = kb.value.substr(0, kb.value.length - 1); TVXInteractionPlugin.executeAction("reload:content"); }
    else if (a === "kb:case") { upper = !upper; TVXInteractionPlugin.executeAction("reload:content"); }
    else if (a === "kb:done") {
      var c = cfg(); c[kb.field] = trim(kb.value);
      if (kb.field === "type") c.type = (c.type.toLowerCase() === "m3u") ? "m3u" : "xtream";
      save(CFG_KEY, c); cache = { live: null, vod: null, series: null, all: null };
      TVXInteractionPlugin.executeAction("content:request:interaction:settings@" + PLUGIN_URL);
    } else if (a === "cfg:test") {
      cache = { live: null, vod: null, series: null, all: null };
      TVXInteractionPlugin.executeAction("content:request:interaction:test@" + PLUGIN_URL);
    }
  };
  this.handleRequest = function (dataId, data, callback) {
    var c = cfg(), parts = dataId.split(":");
    if (dataId === "home") return callback(home());
    if (dataId.indexOf("settype:") === 0) { var ct = cfg(); ct.type = dataId.substr(8); save(CFG_KEY, ct); return callback(settings()); }
    if (dataId === "settings") return callback(settings());
    if (dataId === "type") return callback({ cache: false, transparent: 1, background: BG, underlay: underlay(), type: "pages", headline: "Tipo de lista",
      pages: [{ items: [
        { type: "button", layout: "2,2,4,2", color: c.type !== "m3u" ? "msx-white" : "msx-glass", label: (c.type !== "m3u" ? "{col:msx-black}" : "{col:msx-white}") + "XTREAM", action: "content:request:interaction:settype:xtream@" + PLUGIN_URL },
        { type: "button", layout: "6,2,4,2", color: c.type === "m3u" ? "msx-white" : "msx-glass", label: (c.type === "m3u" ? "{col:msx-black}" : "{col:msx-white}") + "M3U", action: "content:request:interaction:settype:m3u@" + PLUGIN_URL }
      ] }] });
    if (dataId === "favorites") return callback(grid("Favoritos", favs()));
    if (dataId === "search") { kb = { field: "__search", value: "", secret: false }; return callback(keyboard()); }
    if (parts[0] === "kb") {
      kb.field = parts[1]; kb.value = c[kb.field] || ""; kb.secret = kb.field === "pass";
      return callback(keyboard());
    }
    if (dataId === "test") {
      if (!configured(c)) return callback(needList());
      return loadKind("live", function (err, items) {
        callback(err ? msg("Não consegui carregar a lista", "Erro: " + err + ". Confira servidor, usuário e senha. Se o servidor bloquear leitura pelo navegador (CORS), será preciso um intermediário.", "error")
                     : msg("Lista funcionando", items.length + " canais ao vivo encontrados. Volte e escolha TV ao vivo.", "check-circle"));
      });
    }
    if (parts[0] === "cats") {
      if (!configured(c)) return callback(needList());
      return loadKind(parts[1], function (err, items) {
        callback(err ? msg("Erro ao carregar", String(err), "error") : categories(parts[1], items));
      });
    }
    if (parts[0] === "list") {
      var kind = parts[1], cat = decodeURIComponent(parts.slice(2).join(":"));
      return loadKind(kind, function (err, items) {
        if (err) return callback(msg("Erro ao carregar", String(err), "error"));
        var out = [];
        for (var i = 0; i < items.length; i++) if (cat === "*" || items[i].category === cat) out.push(items[i]);
        callback(grid(cat === "*" ? "Todos" : cat, out));
      });
    }
    if (parts[0] === "episodes") {
      return xtream(c, "get_series_info", "&series_id=" + encodeURIComponent(parts[1]), function (err, info) {
        if (err || !info || !info.episodes) return callback(msg("Episódios", "Não consegui carregar os episódios.", "error"));
        var eps = [], base = hostBase(c);
        for (var season in info.episodes) {
          var list = info.episodes[season];
          for (var i = 0; i < list.length; i++) {
            var ep = list[i];
            eps.push({ name: "T" + season + " E" + ep.episode_num + " — " + (ep.title || ""), image: (ep.info && ep.info.movie_image) || "",
              category: "Temporada " + season, kind: "vod",
              url: base + "/series/" + c.user + "/" + c.pass + "/" + ep.id + "." + (ep.container_extension || "mp4") });
          }
        }
        callback(grid("Episódios", eps));
      });
    }
    callback(msg("TSM Player", "Tela não encontrada.", "info"));
  };
}
/* Busca: ao concluir o teclado de busca, filtra tudo */
var origDone = null;
TVXPluginTools.onReady(function () {
  var h = new Handler();
  var hd = h.handleData;
  h.handleData = function (data) {
    if (data && data.data && data.data.action === "kb:done" && kb.field === "__search") {
      var q = trim(kb.value).toLowerCase();
      loadKind("live", function (e1, live) {
        loadKind("vod", function (e2, vod) {
          loadKind("series", function (e3, ser) {
            var all = (live || []).concat(vod || []).concat(ser || []), out = [];
            for (var i = 0; i < all.length; i++) if (all[i].name.toLowerCase().indexOf(q) >= 0) out.push(all[i]);
            window.__manoSearch = out;
            TVXInteractionPlugin.executeAction("content:request:interaction:searchresults@" + PLUGIN_URL);
          });
        });
      });
      return;
    }
    hd(data);
  };
  var hr = h.handleRequest;
  h.handleRequest = function (dataId, data, callback) {
    if (dataId === "searchresults") return callback(grid("Busca", window.__manoSearch || []));
    hr(dataId, data, callback);
  };
  TVXInteractionPlugin.setupHandler(h);
  TVXInteractionPlugin.init();
});
})();
