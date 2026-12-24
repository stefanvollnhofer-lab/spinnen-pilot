// Spinnen-Pilot: Karte je Spinne, Übersicht, Tagebuch und die Seite „Spinnen“.
// Aufbau der Seite nach Aquaterra Pilot von Teschler193 (MIT, siehe LICENSE).

const REFRESH_MS = 5000;
const DAY = 86400000;
const KIND = {
  feeding: ["Gefüttert", "🪰"], refused: ["Futter verweigert", "🚫"], spray: ["Besprüht", "💧"], moult: ["Gehäutet", "✨"],
  premoult: ["Häutungsruhe", "💤"], cocoon: ["Kokon", "🥚"], cleaning: ["Gereinigt", "🧹"], note: ["Notiz", "📝"],
};
const STATE = { ok: "Alles gut", hungry: "Futter fällig", premoult: "Häutungsruhe", warning: "Warnung" };
const SEX = { female: "Weibchen", male: "Männchen" };
const STAGE = { spiderling: "Spiderling", juvenile: "Jungtier", subadult: "Subadult", adult: "Adult" };
const COLORS = { // Beine, Schatten, Muster, Kieferklauen; bei Lokalformen auch Kopf, Hinterleib, Kappe
  grey: ["#8d8a86", "#5f5c59", "#f4efe6", "#c65ba8"],
  orange: ["#e08a3c", "#a9591f", "#fdf0d8", "#d2558f"],
  brown: ["#8a5a3a", "#5b3822", "#f1dfc4", "#b65a9c"],
  black: ["#34323a", "#17161b", "#ffffff", "#2fc59a"],
  bahama: ["#c9c4bb", "#7b746c", "#ffffff", "#d0488e", "#efebe3", "#e6e0d6", "#2b2729"],
  soroa: ["#8d7b70", "#4d3f38", "#f0d3b8", "#b0576f", "#d9822f", "#c56a2c", "#1f1a1a"],
  northFlorida: ["#7f7e84", "#3f3e45", "#f2f1f4", "#b44bb0", "#a5a4aa", "#2e2d33", "#19181c"],
  apalachicola: ["#a9a9b4", "#5c5b68", "#ffffff", "#5b7f8a", "#d5d5dd", "#b7b7c2", "#1b1a20"],
  bahoruco: ["#9b8f84", "#4f443d", "#ef8a4a", "#8a3a4a", "#cdbba6", "#3b2620", "#1f1a1a"],
};
// Typische Weibchen je Lokalform, erkannt am Namen. Männchen sind bei allen Formen schwarz-weiß.
const FORMS = [[/apalachicola/i, "apalachicola"], [/bah?oru[ck]o/i, "bahoruco"], [/soroa/i, "soroa"], [/florida/i, "northFlorida"], [/bahama|andros/i, "bahama"]];

// ------------------------------------------------------------------ Helfer
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter((k) => k != null));
  return node;
};
const num = (v, digits = 1) => (v == null ? "–" : v.toLocaleString("de", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayDiff = (d) => Math.round((midnight(d) - midnight(new Date())) / DAY);
const toDate = (iso) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
const clock = (d) => d.toLocaleTimeString("de", { hour: "2-digit", minute: "2-digit" });
function relative(iso) {
  if (!iso) return "–";
  const d = toDate(iso);
  const n = dayDiff(d);
  if (n === 0) return iso.length === 10 ? "heute" : `heute ${clock(d)}`;
  if (n === -1) return "gestern";
  if (n === 1) return "morgen";
  return n < 0 ? `vor ${-n} Tagen` : `in ${n} Tagen`;
}
const shortName = (name) => name.replace(/^Terrarium\s+/i, "");
const isNight = (hass) => {
  const sun = hass?.states?.["sun.sun"]?.state;
  const h = new Date().getHours();
  return sun ? sun === "below_horizon" : h >= 21 || h < 6;
};
const errorText = (e) => e?.message || "Keine Verbindung";

// Alle Karten teilen sich eine Abfrage.
let cache = { at: 0, answer: null };
function loadSpiders(hass, force = false) {
  if (!force && cache.answer && Date.now() - cache.at < REFRESH_MS - 500) return cache.answer;
  const answer = hass.callWS({ type: "spinnen_pilot/list" });
  cache = { at: Date.now(), answer };
  answer.catch(() => { cache.at = 0; });
  return answer;
}
const changed = () => window.dispatchEvent(new CustomEvent("spinnen-pilot-changed"));

function colorsOf(sp) {
  if (COLORS[sp.color]) return COLORS[sp.color];
  if (sp.sex === "male") return COLORS.black;
  const form = FORMS.find(([pattern]) => pattern.test(sp.name));
  if (form) return COLORS[form[1]];
  const list = [COLORS.grey, COLORS.orange, COLORS.brown];
  let sum = 0;
  for (const ch of sp.name) sum = (sum + ch.charCodeAt(0)) % 997;
  return list[sum % 3];
}

// ------------------------------------------------------------------ Zeichnung
// Nur feste Texte und Farben, nie Namen oder Eingaben: darf als HTML eingesetzt werden.
function spiderSvg([fur, shade, mark, fang, head = fur, belly = fur, cap = ""]) {
  const leg = (d, w = 11) => `<path d="${d}" stroke="${shade}" stroke-width="${w + 4}"/><path d="${d}" stroke="${fur}" stroke-width="${w}"/>`
    + `<path d="${d}" stroke="${mark}" stroke-width="${w - 3}" stroke-dasharray="5 21" opacity=".55"/>`;
  const side = `
    ${leg("M-34 8 Q-78 -36 -98 4 T-112 42")}
    ${leg("M-34 16 Q-86 -4 -92 30 T-98 56")}
    ${leg("M-28 22 Q-62 14 -66 40 T-70 62", 12)}
    ${leg("M-20 24 Q-40 26 -40 46 T-42 64", 13)}`;
  return `
    <g class="legs" fill="none" stroke-linecap="round" stroke-linejoin="round">${side}<g transform="scale(-1 1)">${side}</g></g>
    <g class="belly">
      <ellipse cx="0" cy="-42" rx="42" ry="38" fill="${belly}" stroke="${shade}" stroke-width="4"/>
      <path d="M-24 -62 Q0 -78 24 -62" stroke="${mark}" stroke-width="6" fill="none" stroke-linecap="round"/>
      <path d="M0 -58 l9 12 h-18 z" fill="${mark}"/><circle cx="-20" cy="-42" r="5" fill="${mark}"/><circle cx="20" cy="-42" r="5" fill="${mark}"/>
    </g>
    <path d="M-46 2 Q-48 -34 0 -36 Q48 -34 46 2 Q44 34 0 36 Q-44 34 -46 2Z" fill="${head}" stroke="${shade}" stroke-width="4"/>
    ${cap && `<path d="M-43 -9 Q-41 -33 0 -34 Q41 -33 43 -9 Q22 -15 0 -13 Q-22 -15 -43 -9Z" fill="${cap}"/>`}
    <g stroke="${shade}" stroke-width="3" stroke-linecap="round">
      <path d="M-34 -28 l-7 -9 M-24 -33 l-4 -11 M34 -28 l7 -9 M24 -33 l4 -11 M-9 -36 l-2 -10 M9 -36 l2 -10"/></g>
    <circle cx="-28" cy="-18" r="4" fill="#111"/><circle cx="28" cy="-18" r="4" fill="#111"/>
    <path d="M-15 20 Q-17 42 -8 44 Q-1 42 -2 20Z" fill="${fang}" stroke="${shade}" stroke-width="2"/>
    <path d="M15 20 Q17 42 8 44 Q1 42 2 20Z" fill="${fang}" stroke="${shade}" stroke-width="2"/>
    <path d="M-40 17 Q0 31 40 17 L38 24 Q0 38 -38 24Z" fill="${mark}" opacity=".85"/>
    <g class="palps" fill="${mark}" stroke="${shade}" stroke-width="2">
      <ellipse cx="-24" cy="36" rx="7" ry="13" transform="rotate(14 -24 36)"/><ellipse cx="24" cy="36" rx="7" ry="13" transform="rotate(-14 24 36)"/></g>
    <g class="eyes">
      <circle cx="-15" cy="4" r="14.5" fill="#0c0c12"/><circle cx="15" cy="4" r="14.5" fill="#0c0c12"/>
      <circle cx="-37" cy="0" r="7.5" fill="#0c0c12"/><circle cx="37" cy="0" r="7.5" fill="#0c0c12"/>
      <g class="shine" fill="#fff"><circle cx="-19" cy="-2" r="4.5"/><circle cx="11" cy="-2" r="4.5"/><circle cx="-10" cy="9" r="2" opacity=".7"/>
        <circle cx="20" cy="9" r="2" opacity=".7"/><circle cx="-39" cy="-3" r="2.2"/><circle cx="35" cy="-3" r="2.2"/></g>
    </g>`;
}

const LEAF = `<path d="M0 0 C18 -26 52 -30 70 -10 C48 8 20 12 0 0Z" fill="#4f9d55" stroke="#2c6536" stroke-width="3"/><path d="M4 -1 Q34 -14 62 -10" stroke="#2c6536" stroke-width="2" fill="none"/>`;
const leaf = (x, y, r, s = 1) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${LEAF}</g>`;
const DROPS = [[120, 120], [168, 210], [214, 96], [262, 250], [330, 130], [382, 226], [452, 104], [498, 260], [540, 170], [96, 290], [300, 320], [424, 318]]
  .map(([x, y], i) => `<path class="drop" style="animation-delay:${(i % 5) * 0.7}s" d="M${x} ${y} q-7 11 0 15 q7 -4 0 -15Z"/>`).join("");
const STARS = [[40, 40], [90, 24], [180, 46], [300, 22], [420, 44], [540, 26], [602, 60], [24, 120], [616, 150]]
  .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#fff"/>`).join("");

function sceneSvg(colors) {
  return `<svg viewBox="0 0 640 430" role="img" aria-label="Terrarium">
    <defs>
      <linearGradient id="day" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe7bd"/><stop offset="1" stop-color="#f3a97b"/></linearGradient>
      <linearGradient id="dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#131a3a"/><stop offset="1" stop-color="#3a2f5c"/></linearGradient>
      <linearGradient id="back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe6c4"/><stop offset="1" stop-color="#93b98a"/></linearGradient>
    </defs>
    <rect width="640" height="430" fill="url(#day)"/>
    <g class="night"><rect width="640" height="430" fill="url(#dark)"/>${STARS}</g>
    <rect x="66" y="58" width="508" height="336" rx="8" fill="url(#back)"/>
    <path d="M66 372 Q150 334 250 356 T440 350 T574 362 V394 H66Z" fill="#6b4a30"/>
    <path d="M66 380 Q180 356 300 374 T574 374 V394 H66Z" fill="#51371f"/>
    <g fill="#5f9b4a"><circle cx="100" cy="364" r="13"/><circle cx="120" cy="358" r="16"/><circle cx="142" cy="362" r="11"/><circle cx="524" cy="362" r="15"/><circle cx="546" cy="366" r="11"/></g>
    <path d="M574 300 C500 292 440 306 370 288 C290 268 200 300 66 262" stroke="#5a3a22" stroke-width="26" fill="none"/>
    <path d="M574 296 C500 288 440 302 370 284 C290 264 200 296 66 258" stroke="#8a5f3b" stroke-width="15" fill="none"/>
    <path d="M430 294 C452 220 500 180 574 160" stroke="#6f4a2d" stroke-width="13" fill="none"/>
    <path d="M70 372 C96 300 84 220 112 150" stroke="#3f7f45" stroke-width="6" fill="none"/>
    ${leaf(104, 178, -20)}${leaf(92, 232, 200, 0.55)}${leaf(92, 292, 10, 0.8)}${leaf(112, 150, -70, 0.8)}${leaf(520, 178, -100, 0.75)}${leaf(474, 214, 180, 0.7)}
    <g class="web">
      <g stroke="#fff" stroke-width="1.6" fill="none" opacity=".8"><path d="M192 58 L250 104 M448 58 L392 104 M206 58 L262 172 M434 58 L380 172 M320 58 V90"/></g>
      <path d="M232 104 Q320 66 408 104 Q420 172 320 190 Q220 172 232 104Z" fill="#fff" opacity=".45"/>
    </g>
    <g class="pos"><g class="bob"><ellipse class="shadow" cx="0" cy="66" rx="70" ry="8" fill="#000" opacity=".18"/>${spiderSvg(colors)}</g></g>
    <g class="web front"><path d="M236 122 Q320 100 404 122 Q412 176 320 190 Q228 176 236 122Z" fill="#fff" opacity=".5"/>
      <g stroke="#fff" stroke-width="1.5" fill="none" opacity=".9"><path d="M238 128 Q320 156 402 128 M240 146 Q320 176 400 146 M262 112 Q300 150 290 188 M378 112 Q340 150 350 188 M320 106 V190"/></g></g>
    <text class="zzz" x="414" y="96" fill="#fff" font-size="30" font-weight="700">z z</text>
    <g class="fly"><g class="wing"><ellipse cx="-7" cy="-8" rx="8" ry="5" fill="#fff" opacity=".8"/><ellipse cx="7" cy="-8" rx="8" ry="5" fill="#fff" opacity=".8"/></g>
      <ellipse rx="9" ry="7" fill="#2f7f52"/><circle cx="9" cy="-1" r="4.5" fill="#a02c2c"/></g>
    <g class="drops" fill="#dff3ff" stroke="#8fc6e8" stroke-width="1.5">${DROPS}</g>
    <g class="night"><rect x="66" y="58" width="508" height="336" rx="8" fill="#0d1230" opacity=".42"/></g>
    <path d="M112 66 L196 66 L104 250 L78 250 V140Z M214 66 h20 L118 318 h-22Z" fill="#fff" opacity=".16"/>
    <rect x="62" y="54" width="516" height="344" rx="10" fill="none" stroke="#2f2a2b" stroke-width="10"/>
    <path d="M62 58 H578" stroke="#2f2a2b" stroke-width="16"/><g fill="#8d8a8a"><circle cx="150" cy="58" r="3"/><circle cx="170" cy="58" r="3"/><circle cx="190" cy="58" r="3"/><circle cx="450" cy="58" r="3"/><circle cx="470" cy="58" r="3"/><circle cx="490" cy="58" r="3"/></g>
    <rect x="40" y="398" width="560" height="32" fill="#7a5233"/><rect x="40" y="398" width="560" height="6" fill="#a0754c"/>
  </svg>`;
}

const STYLE = `
  :host{display:block}
  ha-card{overflow:hidden;height:100%;box-sizing:border-box}
  .pad{padding:12px 16px 16px}
  .muted{color:var(--secondary-text-color)}
  h2{font-size:18px;font-weight:600;margin:0}
  h3{font-size:16px;font-weight:600;margin:0 0 8px}
  button{font:inherit;color:inherit;cursor:pointer;border:0;border-radius:18px;min-height:36px;padding:6px 14px;background:var(--secondary-background-color,#eee)}
  button:focus-visible,.tile:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
  button.on{background:var(--primary-color);color:var(--text-primary-color,#fff)}
  button:disabled{opacity:.5}
  .badge{display:inline-block;border-radius:12px;padding:2px 10px;font-size:13px;font-weight:600;white-space:nowrap;color:#fff;background:#2e7d4f}
  .badge.hungry{background:#b35c00}.badge.premoult{background:#5e4b9c}.badge.warning{background:#b3261e}
  svg{display:block;width:100%;height:auto}
  .night,.web,.zzz,.fly,.drops{opacity:0;transition:opacity 1s}
  .is-night .night,.sleep .web,.sleep .zzz,.hungry .fly,.wet .drops{opacity:1}
  .pos{transform:translate(320px,214px);transition:transform 1.4s ease-in-out}
  .sleep .pos{transform:translate(320px,142px) scale(.66)}
  .sleep .shadow{opacity:0}
  .bob{animation:bob 3.6s ease-in-out infinite}
  .sleep .bob{animation-duration:6s}
  .eyes{animation:look 9s ease-in-out infinite}
  .palps{animation:palps 1.9s ease-in-out infinite}
  .sleep .eyes,.sleep .palps{animation:none}
  .sleep .shine{opacity:.25}
  .fly{transform:translate(470px,130px);animation:fly 7s ease-in-out infinite}
  .wing{animation:wing .12s linear infinite}
  .wet .drop{animation:drop 4s ease-in infinite}
  .zzz{animation:bob 4s ease-in-out infinite}
  @keyframes bob{50%{transform:translateY(-4px)}}
  @keyframes look{0%,30%,100%{transform:none}38%,55%{transform:translateX(-4px)}63%,82%{transform:translateX(4px)}}
  @keyframes palps{50%{transform:translateY(3px)}}
  @keyframes fly{0%,100%{transform:translate(470px,130px)}25%{transform:translate(400px,100px)}50%{transform:translate(500px,220px)}75%{transform:translate(180px,120px)}}
  @keyframes wing{50%{transform:scaleY(.4)}}
  @keyframes drop{70%{transform:none;opacity:1}100%{transform:translateY(26px);opacity:0}}
  @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;

// ------------------------------------------------------------------ Basis aller Karten
class SpiderBase extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this._reset();
    if (this._hass) this._refresh();
  }

  _reset() { this._built = null; }

  set hass(hass) {
    this._hass = hass;
    if (this._config && Date.now() - (this._last || 0) >= REFRESH_MS) this._refresh();
  }

  connectedCallback() {
    this._onChange ||= () => this._refresh(true);
    window.addEventListener("spinnen-pilot-changed", this._onChange);
    this._timer = setInterval(() => this._refresh(), 30000);
    if (this._hass && this._config) this._refresh();
  }

  disconnectedCallback() {
    window.removeEventListener("spinnen-pilot-changed", this._onChange);
    clearInterval(this._timer);
  }

  async _refresh(force = false) {
    if (!this._hass || !this._config) return;
    this._last = Date.now();
    let list;
    try {
      // eine Änderung meldet sich bei allen Karten gleichzeitig: nur die erste fragt neu
      list = await loadSpiders(this._hass, force && Date.now() - cache.at > 50);
    } catch {
      return; // Verbindung weg: Anzeige behalten, der nächste Takt versucht es wieder
    }
    await this._show(list);
  }

  _find(list) {
    const want = this._config.spider;
    return want ? list.find((s) => s.entry_id === want || s.name === want) : list[0];
  }

  _message(text) {
    this._reset();
    this.shadowRoot.replaceChildren(el("style", { textContent: STYLE }), el("ha-card", {}, el("div", { className: "pad muted", textContent: text })));
  }

  _missing(list) {
    this._message(list.length ? "Spinne nicht gefunden. Bitte in der Karte neu auswählen."
      : "Noch keine Spinne angelegt: Einstellungen → Geräte & Dienste → Integration hinzufügen → Spinnen-Pilot.");
  }

  static getConfigElement() { return document.createElement("spinnen-pilot-editor"); }
  static getStubConfig() { return {}; }
  getCardSize() { return 4; }
}

// ------------------------------------------------------------------ Karte einer Spinne
class SpiderCard extends SpiderBase {
  getCardSize() { return 9; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  async _show(list) {
    const sp = this._find(list);
    if (!sp) return this._missing(list);
    this._sp = sp;
    const look = colorsOf(sp).join();
    if (this._built !== look) this._build(look);
    const $ = this._$;
    const sleep = sp.premoult || (isNight(this._hass) && sp.state !== "hungry");
    $.scene.className = ["scene", isNight(this._hass) && "is-night", sleep && "sleep", sp.state === "hungry" && "hungry", sp.paused_until && "wet"].filter(Boolean).join(" ");
    $.name.textContent = shortName(sp.name);
    $.sub.textContent = [sp.species, SEX[sp.sex], STAGE[sp.stage], sp.instar && `FH ${sp.instar}`].filter(Boolean).join(" · ");
    $.badge.className = `badge ${sp.state}`;
    $.badge.textContent = STATE[sp.state];
    $.temp.textContent = `${num(sp.temp)} °C`;
    $.hum.textContent = `${num(sp.hum, 0)} %`;
    $.warn.replaceChildren(...sp.warnings.map((w) => el("div", { textContent: `⚠ ${w}` })));
    $.warn.hidden = !sp.warnings.length;
    $.pause.hidden = !sp.paused_until;
    if (sp.paused_until) $.pause.textContent = `💧 Frisch besprüht: Feuchte-Warnungen ruhen bis ${clock(toDate(sp.paused_until))}`;
    const facts = [
      ["Gefüttert", sp.last_fed ? relative(sp.last_fed) : "noch nicht eingetragen"],
      ["Nächstes Futter", sp.premoult ? "nach der Häutung" : sp.next_feeding && dayDiff(toDate(sp.next_feeding)) < 0 ? `überfällig (${relative(sp.next_feeding)})` : relative(sp.next_feeding)],
      ["Gehäutet", sp.last_moult ? relative(sp.last_moult) : "noch nicht eingetragen"],
      ["Besprüht", sp.last_spray ? relative(sp.last_spray) : "noch nicht eingetragen"],
    ];
    $.facts.replaceChildren(...facts.map(([k, v]) => el("div", {}, el("div", { className: "muted", textContent: k }), el("div", { textContent: v }))));
    $.premoult.classList.toggle("on", sp.premoult);
    $.premoult.setAttribute("aria-pressed", String(sp.premoult));
  }

  _build(look) {
    this._built = look;
    const $ = (this._$ = {});
    const quick = (kind) => el("button", { textContent: `${KIND[kind][1]} ${KIND[kind][0]}`, onclick: (ev) => this._quick(kind, ev.currentTarget) });
    const more = (id) => { if (id) this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: id }, bubbles: true, composed: true })); };
    $.scene = el("div", { className: "scene" });
    $.scene.innerHTML = sceneSvg(look.split(","));
    $.temp = el("button", { title: "Verlauf der Temperatur", onclick: () => more(this._sp.temp_entity) });
    $.hum = el("button", { title: "Verlauf der Luftfeuchte", onclick: () => more(this._sp.hum_entity) });
    $.name = el("h2");
    $.sub = el("div", { className: "muted" });
    $.badge = el("span", { className: "badge" });
    $.warn = el("div", { className: "warn", role: "alert" });
    $.pause = el("div", { className: "muted" });
    $.facts = el("div", { className: "facts" });
    $.premoult = el("button", { textContent: "💤 Häutungsruhe", onclick: (ev) => this._run(ev.currentTarget, () => this._hass.callWS({ type: "spinnen_pilot/premoult", entry_id: this._sp.entry_id, on: !this._sp.premoult })) });
    $.toast = el("div", { className: "toast", hidden: true, role: "status" });
    const style = `${STYLE}
      .top{position:relative}.vals{position:absolute;left:12px;top:12px;display:flex;gap:8px}
      .vals button{background:rgba(20,16,24,.78);color:#fff;font-weight:600}
      .head{display:flex;justify-content:space-between;align-items:start;gap:12px}
      .warn{margin-top:10px;color:var(--error-color,#b3261e);font-weight:500}
      .facts{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;margin:12px 0;font-size:14px}
      .btns{display:flex;flex-wrap:wrap;gap:8px}
      .toast{margin-top:12px;display:flex;gap:12px;align-items:center}.toast[hidden]{display:none}`;
    this.shadowRoot.replaceChildren(el("style", { textContent: style }), el("ha-card", {},
      el("div", { className: "top" }, $.scene, el("div", { className: "vals" }, $.temp, $.hum)),
      el("div", { className: "pad" },
        el("div", { className: "head" }, el("div", {}, $.name, $.sub), $.badge),
        $.warn, $.facts, $.pause,
        el("div", { className: "btns", style: "margin-top:12px" }, quick("feeding"), quick("refused"), quick("spray"), quick("moult"), $.premoult,
          el("button", { textContent: "📖 Tagebuch", onclick: () => openDiary(this.shadowRoot, this._hass, this._sp) })),
        $.toast)));
  }

  async _run(button, action) {
    button.disabled = true;
    try {
      const result = await action();
      changed();
      return result;
    } catch (e) {
      this._toast(`Nicht gespeichert: ${errorText(e)}`);
      return null;
    } finally {
      button.disabled = false;
    }
  }

  async _quick(kind, button) {
    const id = this._sp.entry_id;
    const entry = await this._run(button, () => this._hass.callWS({ type: "spinnen_pilot/log_add", entry_id: id, kind }));
    if (!entry) return;
    this._toast(`${KIND[kind][0]} eingetragen.`, () => this._hass.callWS({ type: "spinnen_pilot/log_delete", entry_id: id, log_id: entry.id }));
  }

  _toast(text, undo) {
    const t = this._$.toast;
    clearTimeout(this._toastTimer);
    t.replaceChildren(el("span", { textContent: text }));
    if (undo) t.append(el("button", { textContent: "Rückgängig", onclick: async (ev) => { if ((await this._run(ev.currentTarget, async () => { await undo(); return true; }))) t.hidden = true; } }));
    t.hidden = false;
    this._toastTimer = setTimeout(() => { t.hidden = true; }, 10000);
  }
}

// ------------------------------------------------------------------ Tagebuch
async function openDiary(root, hass, sp) {
  const dialog = el("dialog");
  const list = el("div", { className: "list" });
  const error = el("div", { className: "err", role: "alert" });
  const now = new Date();
  const local = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const kind = el("select", {}, ...Object.entries(KIND).filter(([k]) => k !== "premoult").map(([k, [label, icon]]) => el("option", { value: k, textContent: `${icon} ${label}` })));
  const when = el("input", { type: "datetime-local", value: local, max: local });
  const food = el("select", {}, el("option", { value: "", textContent: "–" }), ...sp.foods.map((f) => el("option", { value: f, textContent: f })));
  const skin = el("input", { type: "number", min: 1, max: 20, placeholder: sp.instar ? String(sp.instar + 1) : "z. B. 6" });
  const text = el("input", { type: "text", maxLength: 400, placeholder: "Notiz (optional)" });
  const field = (label, input) => el("label", {}, el("span", { className: "muted", textContent: label }), input);
  const foodField = field("Futtertier", food);
  const skinField = field("Fresshaut (FH)", skin);
  const fit = () => { foodField.hidden = !["feeding", "refused"].includes(kind.value); skinField.hidden = kind.value !== "moult"; };
  kind.onchange = fit;
  fit();

  const load = async () => {
    const entries = await hass.callWS({ type: "spinnen_pilot/log", entry_id: sp.entry_id, limit: 300 });
    list.replaceChildren(...(entries.length ? entries.map((e) => {
      const d = new Date(e.ts);
      const del = el("button", { textContent: "✕", title: "Löschen", ariaLabel: "Eintrag löschen" });
      del.onclick = async () => {
        if (!del.classList.contains("sure")) {
          del.classList.add("sure");
          del.textContent = "Löschen?";
          setTimeout(() => { del.classList.remove("sure"); del.textContent = "✕"; }, 4000);
          return;
        }
        await attempt(() => hass.callWS({ type: "spinnen_pilot/log_delete", entry_id: sp.entry_id, log_id: e.id }));
      };
      const fh = e.data?.instar ? `FH ${e.data.instar}` : "";
      return el("div", { className: "row" },
        el("span", { textContent: KIND[e.kind]?.[1] || "•" }),
        el("div", {}, el("div", { textContent: [e.label, fh, e.text].filter(Boolean).join(" · ") }),
          el("div", { className: "muted small", textContent: d.toLocaleString("de", { dateStyle: "medium", timeStyle: "short" }) })), del);
    }) : [el("div", { className: "muted", textContent: "Noch keine Einträge." })]));
  };
  const attempt = async (action) => {
    error.textContent = "";
    try {
      await action();
      changed();
      await load();
      return true;
    } catch (e) {
      error.textContent = `Das ging nicht: ${errorText(e)}`;
      return false;
    }
  };
  const save = el("button", { type: "submit", className: "on", textContent: "Eintragen" });
  const form = el("form", {}, field("Was", kind), field("Wann", when), foodField, skinField, field("Text", text), save);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    save.disabled = true;
    const msg = { type: "spinnen_pilot/log_add", entry_id: sp.entry_id, kind: kind.value };
    msg.text = [foodField.hidden ? "" : food.value, text.value.trim()].filter(Boolean).join(", ");
    if (when.value && when.value !== local) msg.ts = new Date(when.value).toISOString().replace("Z", "+00:00");
    if (!skinField.hidden && skin.value) msg.instar = Number(skin.value);
    if (await attempt(() => hass.callWS(msg))) { text.value = ""; skin.value = ""; }
    save.disabled = false;
  };
  dialog.append(el("style", { textContent: `
    dialog{border:0;border-radius:16px;padding:16px;width:min(560px,calc(100vw - 24px));max-height:85vh;box-sizing:border-box;overflow:auto;color:var(--primary-text-color);background:var(--card-background-color,#fff)}
    dialog::backdrop{background:rgba(0,0,0,.5)}
    .bar{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
    form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;align-items:end;margin-bottom:12px}
    label{display:grid;gap:4px;font-size:13px}label[hidden]{display:none}
    input,select{font:inherit;font-size:16px;min-width:0;width:100%;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid var(--divider-color,#ccc);background:var(--primary-background-color,#fff);color:inherit}
    .row{display:grid;grid-template-columns:28px 1fr auto;gap:8px;align-items:center;padding:8px 0;border-top:1px solid var(--divider-color,#ddd);overflow-wrap:anywhere}
    .row button{background:none}.row button.sure{background:#b3261e;color:#fff}.small{font-size:13px}.err{color:var(--error-color,#b3261e)}` }),
  el("div", { className: "bar" }, el("h2", { textContent: `Tagebuch ${shortName(sp.name)}` }), el("button", { textContent: "Schließen", onclick: () => dialog.close() })),
  form, error, list);
  dialog.addEventListener("close", () => dialog.remove());
  root.append(dialog);
  dialog.showModal();
  try { await load(); } catch (e) { error.textContent = errorText(e); }
}

// ------------------------------------------------------------------ Übersicht
class SpiderOverviewCard extends SpiderBase {
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  _show(list) {
    if (!list.length) return this._missing(list);
    const sig = JSON.stringify(list.map((s) => [s.name, s.color, s.sex]));
    if (this._built !== sig) this._build(list, sig);
    const due = list.filter((s) => s.next_feeding && dayDiff(toDate(s.next_feeding)) <= 0);
    const warn = list.filter((s) => s.warnings.length);
    const moult = list.filter((s) => s.premoult);
    this._head.textContent = [
      warn.length ? `${warn.length} mit Warnung` : "Keine Warnungen",
      due.length ? `Füttern: ${due.map((s) => shortName(s.name)).join(", ")}` : "Kein Futter fällig",
      moult.length ? `In Häutung: ${moult.map((s) => shortName(s.name)).join(", ")}` : null,
    ].filter(Boolean).join(" · ");
    for (const s of list) {
      const t = this._tiles.get(s.entry_id);
      if (!t) { this._built = null; continue; }
      t.badge.className = `badge ${s.state}`;
      t.badge.textContent = STATE[s.state];
      t.vals.textContent = `${num(s.temp)} °C · ${num(s.hum, 0)} %`;
      t.food.textContent = s.warnings[0] || (s.premoult ? "Häutung: nicht füttern" : s.next_feeding ? (dayDiff(toDate(s.next_feeding)) < 0 ? "Futter überfällig" : `Futter ${relative(s.next_feeding)}`) : "Futter noch nicht eingetragen");
    }
  }

  _build(list, sig) {
    this._built = sig;
    this._tiles = new Map();
    this._head = el("div", { className: "muted", style: "margin-bottom:12px" });
    const grid = el("div", { className: "grid" });
    for (const s of list) {
      const pic = el("div", { className: "pic" });
      pic.innerHTML = `<svg viewBox="-122 -96 244 170" aria-hidden="true">${spiderSvg(colorsOf(s))}</svg>`;
      const t = { badge: el("span", { className: "badge" }), vals: el("div", { className: "vals" }), food: el("div", { className: "muted small" }) };
      this._tiles.set(s.entry_id, t);
      grid.append(el("button", { className: "tile", onclick: () => this._open(s) }, pic,
        el("div", { className: "info" }, el("div", { className: "name", textContent: shortName(s.name) }), t.vals, t.food, t.badge)));
    }
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE}
      .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
      .tile{display:grid;grid-template-columns:104px 1fr;gap:12px;align-items:center;text-align:left;border-radius:14px;padding:12px}
      .name{font-weight:600;font-size:16px}.vals{font-size:15px;margin:2px 0}.small{font-size:13px;margin-bottom:6px}.info{min-width:0;overflow-wrap:anywhere}` }),
    el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Meine Spinnen" }), this._head, grid)));
  }

  _open(s) {
    const base = location.pathname.split("/")[1];
    history.pushState(null, "", `/${base === "spinnen-pilot" ? base : "spinnen-pilot"}/${viewPath(s)}`);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
}

// ------------------------------------------------------------------ Letzte Einträge
class SpiderLogCard extends SpiderBase {
  async _show(list) {
    const sp = this._find(list);
    if (!sp) return this._missing(list);
    let entries;
    try {
      entries = await this._hass.callWS({ type: "spinnen_pilot/log", entry_id: sp.entry_id, limit: Number(this._config.count) || 12 });
    } catch { return undefined; }
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE} .e{display:flex;gap:8px;margin:6px 0;overflow-wrap:anywhere}` }),
      el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Letzte Einträge" }),
        ...(entries.length ? entries.map((e) => el("div", { className: "e" }, el("span", { textContent: KIND[e.kind]?.[1] || "•" }),
          el("div", {}, el("div", { textContent: [e.label, e.text].filter(Boolean).join(" · ") }), el("div", { className: "muted", style: "font-size:13px", textContent: relative(e.ts) }))))
          : [el("div", { className: "muted", textContent: "Noch keine Einträge." })]))));
    return undefined;
  }
}

// ------------------------------------------------------------------ Auswahl im Karten-Editor
class SpiderEditor extends HTMLElement {
  setConfig(config) { this._config = config || {}; this._draw(); }
  set hass(hass) {
    this._hass = hass;
    if (!this._list) {
      this._list = [];
      loadSpiders(hass).then((l) => { this._list = l; this._draw(); }, () => { this._list = null; });
    }
    this._draw();
  }
  _draw() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = () => "Spinne";
      this._form.addEventListener("value-changed", (ev) => this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: { ...this._config, ...ev.detail.value } }, bubbles: true, composed: true })));
      this.append(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = [{ name: "spider", selector: { select: { mode: "dropdown", options: (this._list || []).map((s) => ({ value: s.entry_id, label: s.name })) } } }];
    this._form.data = this._config;
  }
}

// ------------------------------------------------------------------ Seite „Spinnen“
const viewPath = (s) => `spinne-${s.entry_id.toLowerCase()}`;

class SpiderStrategy extends HTMLElement {
  static noEditor = true;
  static async generate(_config, hass) {
    const list = await loadSpiders(hass, true);
    const full = { grid_options: { columns: "full" } };
    return {
      views: [
        { type: "sections", title: "Alle", path: "alle", max_columns: 3, sections: [{ type: "grid", column_span: 3, cards: [{ type: "custom:spinnen-pilot-overview-card", ...full }] }] },
        ...list.map((s) => ({
          type: "sections", title: shortName(s.name), path: viewPath(s), max_columns: 3,
          sections: [
            { type: "grid", column_span: 2, cards: [{ type: "custom:spinnen-pilot-card", spider: s.entry_id, ...full }] },
            { type: "grid", cards: [
              { type: "custom:spinnen-pilot-log-card", spider: s.entry_id, ...full },
              ...(s.temp_entity || s.hum_entity ? [{ type: "history-graph", title: "Klima, letzte 48 Stunden", hours_to_show: 48, entities: [s.temp_entity, s.hum_entity].filter(Boolean), ...full }] : []),
            ] },
          ],
        })),
      ],
    };
  }
}

const define = (tag, cls) => customElements.get(tag) || customElements.define(tag, cls);
define("spinnen-pilot-editor", SpiderEditor);
define("spinnen-pilot-card", SpiderCard);
define("spinnen-pilot-overview-card", SpiderOverviewCard);
define("spinnen-pilot-log-card", SpiderLogCard);
define("ll-strategy-dashboard-spinnen-pilot", SpiderStrategy);

window.customCards = window.customCards || [];
window.customCards.push(
  { type: "spinnen-pilot-card", name: "Spinne", description: "Terrarium mit Klima, Fütterung und Häutung." },
  { type: "spinnen-pilot-overview-card", name: "Alle Spinnen", description: "Übersicht aller Spinnen." },
  { type: "spinnen-pilot-log-card", name: "Spinnen-Tagebuch", description: "Letzte Einträge einer Spinne." },
);
