// Spinnen-Pilot: Karte je Spinne, Übersicht, Tagebuch und die Seite „Spinnen“.
// Aufbau der Seite nach Aquaterra Pilot von Teschler193 (MIT, siehe LICENSE).

const REFRESH_MS = 5000;
const DAY = 86400000;
const KIND = {
  feeding: ["Gefüttert", "🪰"], refused: ["Futter verweigert", "🚫"], skipped: ["Nicht gefüttert", "⏭️"], spray: ["Besprüht", "💧"], moult: ["Gehäutet", "✨"],
  premoult: ["Häutungsruhe", "💤"], mating: ["Verpaart", "❤️"], cocoon: ["Kokon", "🥚"], hatch: ["Geschlüpft", "🐣"], split: ["Vereinzelt", "🫙"], breed_end: ["Zucht beendet", "🏁"],
  cleaning: ["Gereinigt", "🧹"], substrate: ["Substrat geprüft", "🪴"], check: ["Kontrolliert", "✅"], photo: ["Foto", "📷"], note: ["Notiz", "📝"],
};
const STATE = { ok: "Alles gut", hungry: "Futter fällig", premoult: "Häutungsruhe", warning: "Warnung", empty: "Leer" };
const SEX = { female: "Weibchen", male: "Männchen" };
const STAGE = { spiderling: "Spiderling", juvenile: "Jungtier", subadult: "Subadult", adult: "Adult" };
const AGES = [["unknown", "Noch nicht eingetragen"], ["spiderling", "Spiderling (bis FH 3)"], ["juvenile", "Jungtier (FH 4–6)"], ["subadult", "Subadult (ab FH 7)"], ["adult", "Adult (ausgewachsen)"]];
const REASONS = [["Futter verweigert", "refused"], ["Häutet sich bald", "skipped"], ["Noch satt", "skipped"], ["Kein Futter da", "skipped"], ["Keine Zeit", "skipped"]];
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
const every = (days) => (days === 1 ? "täglich" : `alle ${days} Tage`);
const isDue = (s) => Boolean(s.next_feeding) && dayDiff(toDate(s.next_feeding)) <= 0;
const isNight = (hass) => {
  const sun = hass?.states?.["sun.sun"]?.state;
  const h = new Date().getHours();
  return sun ? sun === "below_horizon" : h >= 21 || h < 6;
};
const BELLY = { thin: "Hinterleib dünn", full: "Hinterleib prall, Futter kann warten" };
const checkedToday = (s) => Boolean(s.check) && dayDiff(toDate(s.check.ts)) === 0;
// Tiefst- und Höchstwert: der laufende und der letzte Abschnitt
const rangeFacts = (sp) => {
  if (!sp.temp_entity || !sp.phase) return [];
  const [date, now] = sp.phase.split(" ");
  const before = new Date(toDate(date)); before.setDate(before.getDate() - 1);
  const keys = now === "day" ? [["Heute", date, "day"], ["Letzte Nacht", before.toLocaleDateString("sv"), "night"]] : [["Diese Nacht", date, "night"], ["Tag davor", date, "day"]];
  return keys.map(([label, d, kind]) => {
    const r = sp.ranges.find((x) => x.date === d && x.kind === kind);
    return [label, r ? `${num(r.low)} bis ${num(r.high)} °C` : "keine Messwerte"];
  });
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
const changed = () => { cache.at = 0; window.dispatchEvent(new CustomEvent("spinnen-pilot-changed")); };

// Meldung von außerhalb der Karten: beim nächsten Mal neu fragen
window.addEventListener("spinnen-pilot-changed", () => { if (Date.now() - cache.at > 50) cache.at = 0; });
const hasSensor = (sp) => Boolean(sp.temp_entity || sp.hum_entity);

const colorsOf = (sp) => COLORS[sp.look] || COLORS.grey; // Auswahl: look() in logic.py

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
  .badge.hungry{background:#b35c00}.badge.premoult{background:#5e4b9c}.badge.warning{background:#b3261e}.badge.empty{background:#5f6368}
  svg{display:block;width:100%;height:auto}
  .night,.web,.zzz,.fly,.drops{opacity:0;transition:opacity 1s}
  .is-night .night,.sleep .web,.sleep .zzz,.hungry .fly,.wet .drops{opacity:1}
  .pos{transform:translate(320px,214px);transition:transform 1.4s ease-in-out}
  .sleep .pos{transform:translate(320px,142px) scale(.66)}
  .sleep .shadow{opacity:0}
  .empty .pos{display:none}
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
    const sleep = !sp.empty && (sp.premoult || (isNight(this._hass) && sp.state !== "hungry"));
    $.scene.className = ["scene", isNight(this._hass) && "is-night", sleep && "sleep", sp.state === "hungry" && "hungry", sp.paused_until && "wet", sp.empty && "empty"].filter(Boolean).join(" ");
    $.name.textContent = shortName(sp.name);
    $.sub.textContent = sp.empty ? "Kein Tier eingezogen" : [sp.species, SEX[sp.sex], STAGE[sp.stage], sp.instar && `FH ${sp.instar}`].filter(Boolean).join(" · ");
    $.badge.className = `badge ${sp.state}`;
    $.badge.textContent = STATE[sp.state];
    $.vals.hidden = !hasSensor(sp);
    $.temp.textContent = `${sp.frozen ? "zuletzt " : ""}${num(sp.temp)} °C`;
    $.hum.textContent = `${sp.frozen ? "zuletzt " : ""}${num(sp.hum, 0)} %`;
    $.warn.replaceChildren(...sp.warnings.map((w) => el("div", { textContent: `⚠ ${w}` })));
    $.warn.hidden = !sp.warnings.length;
    $.facts.hidden = sp.empty;
    for (const b of $.animal) b.hidden = sp.empty;
    $.pause.hidden = !sp.paused_until;
    if (sp.paused_until) $.pause.textContent = `💧 Frisch besprüht: Feuchte-Warnungen ruhen bis ${clock(toDate(sp.paused_until))}`;
    const facts = [
      ["Fütterungsabstand", `${every(sp.feed_days)}${sp.stage === "unknown" ? " (Alter fehlt)" : ""}`],
      ["Gefüttert", sp.last_fed ? relative(sp.last_fed) : "noch nicht eingetragen"],
      ["Nächstes Futter", sp.premoult ? "nach der Häutung" : sp.next_feeding && dayDiff(toDate(sp.next_feeding)) < 0 ? `überfällig (${relative(sp.next_feeding)})` : relative(sp.next_feeding)],
      ["Gehäutet", sp.last_moult ? relative(sp.last_moult) : "noch nicht eingetragen"],
      ["Besprüht", sp.last_spray ? relative(sp.last_spray) : "noch nicht eingetragen"],
    ];
    if (sp.check) facts.push(["Kontrolliert", [relative(sp.check.ts), BELLY[sp.check.belly]].filter(Boolean).join(" · ")]);
    if (sp.goal_low && sp.temp_entity) facts.push(["Ziel tagsüber", `${num(sp.goal_low, 0)}–${num(sp.goal_high, 0)} °C${{ cool: " · gerade etwas kühl", warm: " · gerade etwas warm" }[sp.goal] || ""}`]);
    facts.push(...rangeFacts(sp));
    if (sp.moult_gaps?.length) facts.push(["Zwischen den Häutungen", `${sp.moult_gaps.join(", ")} Tage`]);
    if (sp.breeding) facts.push(["Zucht", `${STEP[sp.breeding.step]} ${relative(sp.breeding.since)}`]);
    $.hint.hidden = !sp.premoult_hint;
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
    $.hint = el("div", { className: "hint" }, el("span", { textContent: "Zweimal nacheinander Futter verweigert. Vielleicht steht eine Häutung an." }),
      el("button", { textContent: "💤 Häutungsruhe einschalten", onclick: (ev) => this._run(ev.currentTarget, () => this._hass.callWS({ type: "spinnen_pilot/premoult", entry_id: this._sp.entry_id, on: true })) }));
    $.facts = el("div", { className: "facts" });
    $.premoult = el("button", { textContent: "💤 Häutungsruhe", onclick: (ev) => this._run(ev.currentTarget, () => this._hass.callWS({ type: "spinnen_pilot/premoult", entry_id: this._sp.entry_id, on: !this._sp.premoult })) });
    $.toast = el("div", { className: "toast", hidden: true, role: "status" });
    $.animal = [el("button", { textContent: "🪰 Gefüttert?", onclick: () => openCard(this.shadowRoot, this._hass, "feeding", { spider: this._sp.entry_id }) }), ...["spray", "moult"].map(quick), $.premoult];
    const style = `${STYLE}
      .top{position:relative}.vals{position:absolute;left:12px;top:12px;display:flex;gap:8px}
      .vals[hidden]{display:none}.vals button{background:rgba(20,16,24,.78);color:#fff;font-weight:600}
      .head{display:flex;justify-content:space-between;align-items:start;gap:12px}
      .warn{margin-top:10px;color:var(--error-color,#b3261e);font-weight:500}
      .facts{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;margin:12px 0;font-size:14px}
      .btns{display:flex;flex-wrap:wrap;gap:8px}
      .toast{margin-top:12px;display:flex;gap:12px;align-items:center}.hint{display:grid;gap:8px;justify-items:start;margin:12px 0;padding:12px;border-radius:12px;border:1px solid var(--divider-color,#ccc)}
      .hint[hidden],.toast[hidden],.facts[hidden],.btns [hidden]{display:none}`;
    this.shadowRoot.replaceChildren(el("style", { textContent: style }), el("ha-card", {},
      el("div", { className: "top" }, $.scene, $.vals = el("div", { className: "vals" }, $.temp, $.hum)),
      el("div", { className: "pad" },
        el("div", { className: "head" }, el("div", {}, $.name, $.sub), $.badge),
        $.warn, $.hint, $.facts, $.pause,
        el("div", { className: "btns", style: "margin-top:12px" }, ...$.animal, quick("cleaning"), quick("substrate"),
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
  const kind = el("select", {}, ...Object.entries(KIND).filter(([k]) => !["premoult", "check", "photo"].includes(k)).map(([k, [label, icon]]) => el("option", { value: k, textContent: `${icon} ${label}` })));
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

  async _show(list) {
    if (!list.length) return this._missing(list);
    this._hass.callWS({ type: "spinnen_pilot/stock" }).then((s) => { this._stock.textContent = s.text && `🪰 ${s.text}`; this._stock.hidden = !s.text; }, () => {});
    this._hass.callWS({ type: "spinnen_pilot/holiday" }).then((h) => {
      this._away.hidden = !["active", "over"].includes(h.phase);
      this._away.textContent = h.phase === "over" ? "🧳 Urlaub vorbei. Wurde nach Plan gefüttert?" : `🧳 Urlaub bis ${h.to ? longDay(h.to) : ""}: Es wird nicht nach dem Füttern gefragt.`;
    }, () => {});
    const sig = JSON.stringify(list.map((s) => [s.name, s.look, s.empty]));
    if (this._built !== sig) this._build(list, sig);
    const due = list.filter(isDue);
    const warn = list.filter((s) => s.warnings.length);
    const moult = list.filter((s) => s.premoult);
    this._head.textContent = [
      warn.length ? `${warn.length} mit Warnung` : "Keine Warnungen",
      due.length ? `Füttern: ${due.map((s) => shortName(s.name)).join(", ")}` : "Kein Futter fällig",
      moult.length ? `In Häutung: ${moult.map((s) => shortName(s.name)).join(", ")}` : null,
    ].filter(Boolean).join(" · ");
    this._hass.callWS({ type: "spinnen_pilot/care" }).then((tasks) => {
      const due = tasks.filter((t) => t.is_due);
      this._care.hidden = !due.length;
      this._care.textContent = `🧰 Pflege fällig: ${due.map((t) => t.name + (t.due.length > 1 ? ` (${t.due.length})` : "")).join(", ")}`;
    }, () => {});
    const open = list.filter((s) => !s.empty && !checkedToday(s));
    this._round.textContent = `✅ Rundgang · heute ${open.length ? "offen" : "erledigt"}`;
    for (const s of list) {
      const t = this._tiles.get(s.entry_id);
      if (!t) { this._built = null; continue; }
      t.badge.className = `badge ${s.state}`;
      t.badge.textContent = STATE[s.state];
      t.vals.hidden = !hasSensor(s);
      t.vals.textContent = `${s.frozen ? "zuletzt " : ""}${num(s.temp)} °C · ${num(s.hum, 0)} %`;
      t.food.textContent = s.empty ? "Kein Tier eingezogen" : s.warnings[0] || (s.premoult ? "Häutung: nicht füttern" : s.premoult_hint ? "2× verweigert: Häutung möglich" : s.next_feeding ? (dayDiff(toDate(s.next_feeding)) < 0 ? "Futter überfällig" : `Futter ${relative(s.next_feeding)}`) : "Futter noch nicht eingetragen");
      if (s.breeding) t.food.textContent += ` · 🥚 ${s.breeding.todo || STEP[s.breeding.step]}`;
    }
  }

  _build(list, sig) {
    this._built = sig;
    this._tiles = new Map();
    this._head = el("div", { className: "muted", style: "margin-bottom:12px" });
    this._stock = el("div", { className: "low", hidden: true });
    this._away = el("button", { hidden: true, style: "display:block;width:100%;text-align:left;margin-bottom:12px", onclick: () => go("urlaub") });
    this._care = el("button", { hidden: true, style: "text-align:left", onclick: () => openCard(this.shadowRoot, this._hass, "care", {}) });
    this._round = el("button", { onclick: () => openCard(this.shadowRoot, this._hass, "round", {}) });
    const grid = el("div", { className: "grid" });
    for (const s of list) {
      const pic = el("div", { className: "pic", style: s.empty ? "visibility:hidden" : "" });
      pic.innerHTML = `<svg viewBox="-122 -96 244 170" aria-hidden="true">${spiderSvg(colorsOf(s))}</svg>`;
      const t = { badge: el("span", { className: "badge" }), vals: el("div", { className: "vals" }), food: el("div", { className: "muted small" }) };
      this._tiles.set(s.entry_id, t);
      grid.append(el("button", { className: "tile", onclick: () => this._open(s) }, pic,
        el("div", { className: "info" }, el("div", { className: "name", textContent: shortName(s.name) }), t.vals, t.food, t.badge)));
    }
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE}
      .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
      .tile{display:grid;grid-template-columns:104px 1fr;gap:12px;align-items:center;text-align:left;border-radius:14px;padding:12px}
      .name{font-weight:600;font-size:16px}.vals{font-size:15px;margin:2px 0}.small{font-size:13px;margin-bottom:6px}.info{min-width:0;overflow-wrap:anywhere}.low{margin-bottom:12px;font-weight:600;color:var(--error-color,#b3261e)}[hidden]{display:none!important}` }),
    el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Meine Spinnen" }), this._head, this._away, this._stock,
      el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px" }, el("button", { textContent: "🪰 Gefüttert?", onclick: () => openCard(this.shadowRoot, this._hass, "feeding", {}) }), this._round, this._care), grid)));
  }

  _open(s) {
    go(viewPath(s));
  }
}

// ------------------------------------------------------------------ Gefüttert? Ja: was, Nein: warum
// config: spider = nur diese Spinne, answer = "ja" oder "nein" schon gewählt (aus der Handymeldung)
class SpiderFeedingCard extends SpiderBase {
  _show(list) {
    this._list = list.filter((s) => !s.empty && !s.premoult && (!this._config.spider || s.entry_id === this._config.spider));
    if (!this._built) {
      this._built = true;
      this._picked = new Set(this._list.filter((s) => this._config.spider || isDue(s)).map((s) => s.entry_id));
      this._answer = this._config.answer || null;
      this._build();
    }
    this._draw();
  }

  _build() {
    const $ = (this._$ = {});
    $.who = el("div", { className: "chips", role: "group", ariaLabel: "Spinnen" });
    $.hint = el("p", { className: "muted" });
    $.yes = el("button", { className: "big", textContent: "Ja", onclick: () => this._choose("ja") });
    $.no = el("button", { className: "big", textContent: "Nein", onclick: () => this._choose("nein") });
    $.ask = el("div", { className: "ask" });
    $.question = el("h3");
    $.what = el("div", { className: "chips" });
    $.other = el("input", { type: "text", maxLength: 200, ariaLabel: "Etwas anderes" });
    $.save = el("button", { type: "submit", textContent: "Speichern" });
    const form = el("form", { onsubmit: (ev) => { ev.preventDefault(); const t = $.other.value.trim(); if (t) this._save(this._answer === "ja" ? "feeding" : this._refused ? "refused" : "skipped", t); } }, $.other, $.save);
    $.ask.append($.question, $.what, form);
    $.done = el("div", { className: "done", role: "status" });
    $.late = el("div", { className: "late" });
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE}
      .chips{display:flex;flex-wrap:wrap;gap:8px}.chips button{min-height:44px;border-radius:22px}
      .big{min-height:52px;border-radius:26px;font-weight:600;font-size:17px}.yn{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0 0}
      .ask{margin-top:18px}.ask[hidden]{display:none}form{display:flex;gap:8px;margin-top:12px}
      input{font:inherit;font-size:16px;flex:1;min-width:0;padding:8px 12px;border-radius:10px;border:1px solid var(--divider-color,#ccc);background:var(--primary-background-color,#fff);color:inherit}
      .late{display:grid;gap:10px;margin-bottom:18px}.late:empty{display:none}
      .done{margin-top:14px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.done:empty{display:none}p{margin:0 0 10px}` }),
    el("ha-card", {}, el("div", { className: "pad" }, $.late, el("h3", { textContent: "Gefüttert?" }), $.hint, $.who, el("div", { className: "yn" }, $.yes, $.no), $.ask, $.done)));
  }

  // In der Handymeldung beantwortet: Futter oder Grund nachtragen.
  _drawLate() {
    const names = (group) => group.map((s) => shortName(s.name)).join(", ");
    const fed = this._list.filter((s) => s.followup?.kind === "feeding"), not = this._list.filter((s) => s.followup && s.followup.kind !== "feeding");
    const block = (group, question, options) => group.length ? [el("h3", { textContent: question, style: "margin:0" }),
      el("div", { className: "chips" }, ...options.map(([label, kind, text = label]) => el("button", { textContent: label, disabled: Boolean(this._busy), onclick: () => this._fill(group, label, kind, text) })))] : [];
    this._$.late.replaceChildren(
      ...block(fed, `Was haben ${names(fed)} bekommen?`.replace("haben", fed.length > 1 ? "haben" : "hat"), [...[...new Set(fed.flatMap((s) => s.foods))].map((f) => [f, "feeding"]), ["Weiß ich nicht", "feeding", ""]]),
      ...block(not, `Warum ${not.length > 1 ? "wurden" : "wurde"} ${names(not)} nicht gefüttert?`, REASONS));
  }

  async _fill(group, label, kind, text) {
    this._busy = true;
    this._draw();
    let note = `✓ ${group.map((s) => shortName(s.name)).join(", ")}: ${label} nachgetragen.`;
    try {
      for (const s of group) await this._hass.callWS({ type: "spinnen_pilot/log_edit", entry_id: s.entry_id, log_id: s.followup.id, kind, text: kind === "refused" ? "" : text });
    } catch (e) { note = `Das ging nicht: ${errorText(e)}`; }
    this._busy = false;
    this._$.done.replaceChildren(el("span", { textContent: note }), ...(label === "Häutet sich bald" ? [this._rest(group)] : []));
    this._draw();
    changed();
  }

  _rest(spiders) {
    return this._action("💤 Häutungsruhe einschalten", async () => {
      for (const s of spiders) await this._hass.callWS({ type: "spinnen_pilot/premoult", entry_id: s.entry_id, on: true });
      return "Häutungsruhe ist an. Bis zur Häutung wird nicht mehr gefragt.";
    });
  }

  _draw() {
    this._drawLate();
    const $ = this._$;
    const due = this._list.filter(isDue);
    const one = this._config.spider && this._list[0];
    $.hint.textContent = one ? shortName(one.name) : !this._list.length ? (this._config.spider ? "Häutungsruhe: jetzt nicht füttern." : "Keine Spinne zum Füttern.")
      : due.length ? "Fällige Spinnen sind schon ausgewählt." : "Heute ist kein Futter fällig. Du kannst trotzdem etwas eintragen.";
    $.who.hidden = Boolean(one);
    $.who.replaceChildren(...(one ? [] : this._list.map((s) => {
      const on = this._picked.has(s.entry_id);
      const when = isDue(s) ? "fällig" : s.next_feeding ? relative(s.next_feeding) : "noch nie eingetragen";
      return el("button", { textContent: `${on ? "✓ " : ""}${shortName(s.name)} · ${when}`, className: on ? "on" : "", ariaPressed: String(on), disabled: Boolean(this._busy),
        onclick: () => { on ? this._picked.delete(s.entry_id) : this._picked.add(s.entry_id); this._draw(); } });
    })));
    const ready = this._picked.size > 0 && !this._busy;
    for (const [b, a] of [[$.yes, "ja"], [$.no, "nein"]]) {
      b.disabled = !ready;
      b.classList.toggle("on", this._answer === a);
      b.ariaPressed = String(this._answer === a);
    }
    $.save.disabled = !ready;
    $.ask.hidden = !this._answer || !this._picked.size;
    if ($.ask.hidden) return;
    const yes = this._answer === "ja";
    const refused = !yes && this._refused;
    $.question.textContent = yes ? "Was wurde gefüttert?" : refused ? "Welches Futter wurde verweigert?" : "Warum nicht?";
    $.other.placeholder = yes || refused ? "Anderes Futtertier" : "Anderer Grund";
    const chosen = this._list.filter((s) => this._picked.has(s.entry_id));
    const eaten = yes ? "feeding" : "refused";
    const options = yes || refused ? [...[...new Set(chosen.flatMap((s) => s.foods))].map((f) => [f, eaten]), ["Weiß ich nicht", eaten, ""]] : REASONS;
    $.what.replaceChildren(...options.map(([label, kind, text = label]) => el("button", { textContent: label, disabled: !ready, onclick: () => {
      if (kind === "refused" && !refused) { this._refused = true; this._draw(); } else this._save(kind, text);
    } })));
  }

  _choose(answer) { this._refused = false; this._answer = this._answer === answer ? null : answer; this._draw(); }

  async _save(kind, text) {
    if (this._busy || !this._picked.size) return;
    this._busy = true;
    this._draw();
    const saved = [];
    let problem = "";
    for (const s of this._list.filter((x) => this._picked.has(x.entry_id))) {
      try {
        const e = await this._hass.callWS({ type: "spinnen_pilot/log_add", entry_id: s.entry_id, kind, text });
        saved.push({ s, id: e.id, due: isDue(s) });
        this._picked.delete(s.entry_id);
      } catch (e) { problem = `Nicht gespeichert bei ${shortName(s.name)}: ${errorText(e)}`; break; }
    }
    this._busy = false;
    this._$.other.value = "";
    if (!problem) { this._answer = null; this._refused = false; }
    if (!problem) { // weiter mit den übrigen fälligen Spinnen
      const rest = this._list.filter((s) => (this._config.spider ? true : isDue(s) && !saved.some((x) => x.s === s)));
      this._picked = new Set(rest.map((s) => s.entry_id));
    }
    const names = saved.map((x) => shortName(x.s.name)).join(", ");
    const done = [];
    if (saved.length) {
      const next = kind !== "feeding" && saved.some((x) => x.due) ? " Morgen wird wieder gefragt." : "";
      done.push(el("span", { textContent: `✓ ${names}: ${[KIND[kind][0], text].filter(Boolean).join(", ")}.${next}` }));
      done.push(this._action("Rückgängig", async () => {
        while (saved.length) {
          await this._hass.callWS({ type: "spinnen_pilot/log_delete", entry_id: saved[0].s.entry_id, log_id: saved[0].id });
          this._picked.add(saved.shift().s.entry_id);
        }
        return "Rückgängig gemacht.";
      }));
      if (text === "Häutet sich bald") done.push(this._rest(saved.map((x) => x.s)));
      if (kind === "refused") { // zum zweiten Mal hintereinander?
        const fresh = await loadSpiders(this._hass, true).catch(() => []);
        const hint = saved.map((x) => x.s).filter((s) => fresh.find((f) => f.entry_id === s.entry_id)?.premoult_hint);
        if (hint.length) done.push(el("span", { textContent: `${hint.map((s) => shortName(s.name)).join(", ")}: zweimal nacheinander verweigert, vielleicht steht eine Häutung an.` }), this._rest(hint));
      }
    }
    if (problem) done.push(el("span", { textContent: problem, style: "color:var(--error-color,#b3261e)" }));
    this._$.done.replaceChildren(...done);
    this._draw();
    changed();
  }

  _action(label, run) {
    return el("button", { textContent: label, onclick: async () => {
      const box = this._$.done;
      for (const b of box.querySelectorAll("button")) b.disabled = true;
      let text;
      try { text = await run(); } catch (e) { text = `Das ging nicht: ${errorText(e)}`; }
      box.replaceChildren(el("span", { textContent: text }));
      this._draw();
      changed();
    } });
  }
}

// ------------------------------------------------------------------ Täglicher Rundgang
class SpiderRoundCard extends SpiderBase {
  _show(list) {
    if (this._built) return;
    this._built = true;
    const spiders = list.filter((s) => !s.empty);
    const done = spiders.length > 0 && spiders.every(checkedToday);
    const picks = new Map(spiders.map((s) => [s.entry_id, { belly: "", water: false, leftovers: false, ...(checkedToday(s) ? { belly: s.check.belly || "", water: Boolean(s.check.water), leftovers: Boolean(s.check.leftovers) } : {}) }]));
    const note = el("div", { role: "status", style: "margin-top:12px" });
    const save = el("button", { className: "on", textContent: done ? "Rundgang ändern" : "Rundgang eintragen", disabled: !spiders.length, onclick: async () => {
      save.disabled = true;
      note.textContent = "";
      try {
        await this._hass.callWS({ type: "spinnen_pilot/round", checks: [...picks].map(([entry_id, p]) => ({ entry_id, ...p })) });
        const thin = spiders.filter((s) => picks.get(s.entry_id).belly === "thin");
        const names = (group) => group.map((s) => shortName(s.name)).join(", ");
        const feed = thin.filter((s) => !s.premoult), rest = thin.filter((s) => s.premoult);
        note.textContent = ["✓ Rundgang eingetragen.", feed.length && `Bald füttern: ${names(feed)}.`, rest.length && `In Häutungsruhe, nur Wasser anbieten: ${names(rest)}.`].filter(Boolean).join(" ");
        save.textContent = "Rundgang ändern";
        changed();
      } catch (e) { note.textContent = `Nicht gespeichert: ${errorText(e)}`; }
      save.disabled = false;
    } });
    const row = (s) => {
      const p = picks.get(s.entry_id), buttons = [];
      const chip = (label, is, toggle) => {
        const b = el("button", { onclick: () => { toggle(); buttons.forEach((f) => f()); } });
        buttons.push(() => { const on = is(); b.textContent = `${on ? "✓ " : ""}${label}`; b.classList.toggle("on", on); b.ariaPressed = String(on); });
        return b;
      };
      const flag = (key, label) => chip(label, () => p[key], () => { p[key] = !p[key]; });
      const belly = (value, label) => chip(label, () => p.belly === value, () => { p.belly = p.belly === value ? "" : value; });
      const chips = el("div", { className: "chips", role: "group", ariaLabel: shortName(s.name) }, flag("water", "Wasser gegeben"), flag("leftovers", "Futterreste entfernt"), belly("thin", "Hinterleib dünn"), belly("full", "Hinterleib prall"));
      buttons.forEach((f) => f());
      return el("div", { className: "one" }, el("div", { style: "font-weight:600", textContent: shortName(s.name) }), s.premoult ? el("div", { className: "muted", textContent: "Häutungsruhe: nur schauen, Gespinst nicht öffnen" }) : null, chips);
    };
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE}.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.chips button,.save button{min-height:44px;border-radius:22px}.one{padding:12px 0;border-bottom:1px solid var(--divider-color,#ddd)}.save{margin-top:14px}` }),
      el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Rundgang" }),
        el("div", { className: "muted", textContent: spiders.length ? "Nur antippen, was du gemacht hast oder was auffällt. Alles andere gilt als in Ordnung." : "Noch keine Spinne eingezogen." }), ...spiders.map(row), el("div", { className: "save" }, save), note)));
  }
}

function openCard(root, hass, name, config) {
  const card = document.createElement(`spinnen-pilot-${name}-card`);
  card.setConfig(config);
  card.hass = hass;
  const dialog = el("dialog", {}, el("style", { textContent: `
    dialog{border:0;border-radius:16px;padding:0 0 16px;width:min(520px,calc(100vw - 24px));max-height:85vh;box-sizing:border-box;overflow:auto;color:var(--primary-text-color);background:var(--card-background-color,#fff)}
    dialog::backdrop{background:rgba(0,0,0,.5)}.close{margin:0 16px}` }), card, el("button", { className: "close", textContent: "Schließen", onclick: () => dialog.close() }));
  dialog.addEventListener("close", () => dialog.remove());
  root.append(dialog);
  dialog.showModal();
}

// ------------------------------------------------------------------ Alter und Fütterungsabstand
class SpiderAgeCard extends SpiderBase {
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  _show(list) {
    const spiders = list.filter((s) => !s.empty);
    const sig = JSON.stringify(spiders.map((s) => [s.entry_id, s.name, s.stage, s.feed_days, s.feed_auto]));
    if (this._built === sig) return;
    this._built = sig;
    const note = el("div", { className: "warn", role: "alert" });
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE}
      .rows{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px 24px;margin-top:12px}label{display:grid;gap:4px}
      select{font:inherit;font-size:16px;min-height:44px;width:100%;padding:8px;border-radius:10px;border:1px solid var(--divider-color,#ccc);background:var(--primary-background-color,#fff);color:inherit}
      .line{display:flex;justify-content:space-between;gap:8px}.warn{color:var(--error-color,#b3261e)}` }),
    el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Alter und Fütterungsabstand" }),
      el("div", { className: "muted", textContent: "Jüngere Spinnen brauchen öfter Futter. Ohne Alter gilt der fest eingestellte Abstand." }), note,
      el("div", { className: "rows" }, ...spiders.map((s) => {
        const pick = el("select", {}, ...AGES.map(([v, t]) => el("option", { value: v, textContent: t, selected: v === s.stage })));
        pick.onchange = async () => {
          pick.disabled = true;
          note.textContent = "";
          try { await this._hass.callWS({ type: "spinnen_pilot/stage", entry_id: s.entry_id, stage: pick.value }); changed(); }
          catch (e) { pick.value = s.stage; note.textContent = `Nicht gespeichert: ${errorText(e)}`; }
          pick.disabled = false;
        };
        return el("label", {}, el("span", { className: "line" }, el("span", { textContent: shortName(s.name) }), el("span", { className: "muted", textContent: `${every(s.feed_days)}${s.feed_auto ? "" : " (fest)"}` })), pick);
      })))));
  }
}

// ------------------------------------------------------------------ Futtervorrat
class SpiderStockCard extends SpiderBase {
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  async _show(list) {
    this._foods = [...new Set(list.flatMap((s) => s.foods))];
    if (!this._built) { this._built = true; this._build(); }
    let stock;
    try { stock = await this._hass.callWS({ type: "spinnen_pilot/stock" }); } catch { return; }
    const $ = this._$;
    const date = (iso) => toDate(iso).toLocaleDateString("de", { day: "numeric", month: "long" });
    const week = Math.round(stock.week);
    const need = `Bedarf: etwa ${week} ${week === 1 ? "Portion" : "Portionen"} pro Woche.`;
    $.sum.className = stock.low ? "low" : "";
    $.sum.textContent = stock.items.length && stock.days != null ? stock.text || (stock.days >= 120 ? "Reicht noch über 4 Monate." : `Reicht noch etwa ${stock.days} Tage.`) : "";
    $.need.textContent = stock.items.length ? need : `Trag ein, was du da hast. Dann meldet sich die App, bevor das Futter ausgeht. ${need}`;
    $.list.replaceChildren(...stock.items.map((i) => {
      const facts = [i.left == null ? "Zuchtansatz" : `noch ${i.left} von ${i.count}`, i.per > 1 && `${i.per} pro Fütterung`, i.until && (i.over ? `abgelaufen am ${date(i.until)}` : `hält bis ${date(i.until)}`)];
      const del = el("button", { textContent: "✕", ariaLabel: `${i.food} löschen`, onclick: () => {
        if (del.textContent === "✕") { del.textContent = "Löschen?"; setTimeout(() => { del.textContent = "✕"; }, 4000); return; }
        this._send({ type: "spinnen_pilot/stock_delete", food: i.food });
      } });
      return el("div", { className: "row" }, el("div", {}, el("div", { textContent: i.food, style: "font-weight:600" }), el("div", { className: "muted", textContent: facts.filter(Boolean).join(" · ") })),
        el("button", { textContent: "Ändern", ariaLabel: `${i.food} ändern`, onclick: () => this._edit(i) }), del);
    }));
  }

  _build() {
    const $ = (this._$ = {});
    const field = (label, input) => el("label", {}, el("span", { className: "muted", textContent: label }), input);
    $.sum = el("div");
    $.need = el("div", { className: "muted" });
    $.list = el("div");
    $.add = el("button", { textContent: "＋ Futter eintragen", onclick: () => this._edit(null) });
    $.food = el("input", { type: "text", required: true, maxLength: 60, pattern: "[^,]+" });
    $.foods = el("datalist", { id: "foods" });
    $.food.setAttribute("list", "foods");
    $.count = el("input", { type: "number", min: 0, max: 100000, step: 1, inputMode: "numeric", placeholder: "leer = Zuchtansatz" });
    $.per = el("input", { type: "number", min: 1, max: 1000, step: 1, inputMode: "numeric", required: true });
    $.bought = el("input", { type: "date", required: true });
    $.keep = el("input", { type: "number", min: 1, max: 365, step: 1, inputMode: "numeric", placeholder: "z. B. 14" });
    $.error = el("div", { className: "low", role: "alert" });
    $.form = el("form", { hidden: true, onsubmit: async (ev) => {
      ev.preventDefault();
      const n = (input) => (input.value === "" ? null : Number(input.value));
      if (n($.count) == null && n($.keep) == null) { $.error.textContent = "Bitte die Stückzahl oder die Haltbarkeit angeben."; return; }
      if (await this._send({ type: "spinnen_pilot/stock_set", food: $.food.value.trim(), count: n($.count), per: n($.per), bought: $.bought.value, keep_days: n($.keep) })) this._edit();
    } }, field("Futtertier", $.food), $.foods, field("Stück jetzt da", $.count), field("Stück pro Fütterung und Spinne", $.per), field("Gekauft oder angesetzt am", $.bought), field("Hält ungefähr (Tage)", $.keep),
    el("div", { className: "btns" }, el("button", { type: "submit", className: "on", textContent: "Speichern" }), el("button", { type: "button", textContent: "Abbrechen", onclick: () => this._edit() })));
    this.shadowRoot.replaceChildren(el("style", { textContent: `${STYLE}
      .row{display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid var(--divider-color,#ddd);overflow-wrap:anywhere}
      .low{color:var(--error-color,#b3261e);font-weight:600}form{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:12px;align-items:end}[hidden]{display:none!important}
      label{display:grid;gap:4px}.btns{display:flex;gap:8px}button{min-height:44px;border-radius:22px}
      input{font:inherit;font-size:16px;min-width:0;width:100%;min-height:44px;box-sizing:border-box;padding:8px;border-radius:10px;border:1px solid var(--divider-color,#ccc);background:var(--primary-background-color,#fff);color:inherit}` }),
    el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Futtervorrat" }), $.sum, $.need, $.list, $.error, el("div", { style: "margin-top:12px" }, $.add), $.form)));
  }

  // undefined = schließen, null = neu, sonst Eintrag ändern
  _edit(item) {
    const $ = this._$;
    const open = item !== undefined;
    $.form.hidden = !open;
    $.add.hidden = open;
    $.error.textContent = "";
    if (!open) return;
    $.food.value = item?.food || "";
    $.food.readOnly = Boolean(item);
    $.count.value = item?.left ?? "";
    $.per.value = item?.per || 1;
    $.bought.value = item?.bought || new Date().toLocaleDateString("sv");
    $.keep.value = item?.keep_days || "";
    $.foods.replaceChildren(...this._foods.map((f) => el("option", { value: f })));
    (item ? $.count : $.food).focus();
  }

  async _send(msg) {
    this._$.error.textContent = "";
    try { await this._hass.callWS(msg); changed(); return true; } catch (e) { this._$.error.textContent = `Nicht gespeichert: ${errorText(e)}`; return false; }
  }
}

// ------------------------------------------------------------------ Urlaub und Zucht: gemeinsame Teile
const FORM_STYLE = `
  form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px;align-items:end}label{display:grid;gap:4px}
  input,select,textarea{font:inherit;font-size:16px;min-width:0;width:100%;min-height:44px;box-sizing:border-box;padding:8px;border-radius:10px;border:1px solid var(--divider-color,#ccc);background:var(--primary-background-color,#fff);color:inherit}
  .btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.btns button{min-height:44px;border-radius:22px}.wide{grid-column:1/-1}
  .low{color:var(--error-color,#b3261e);font-weight:600}.todo{font-weight:600;margin-top:4px}.box{padding:12px 0;border-bottom:1px solid var(--divider-color,#ddd);overflow-wrap:anywhere}
  h4{margin:18px 0 4px;font-size:15px}[hidden]{display:none!important}`;
const labeled = (label, input, className = "") => el("label", { className }, el("span", { className: "muted", textContent: label }), input);
const localDay = (d = new Date()) => d.toLocaleDateString("sv");
const longDay = (iso) => toDate(iso).toLocaleDateString("de", { day: "numeric", month: "long" });
const go = (page) => {
  history.pushState(null, "", `/spinnen-pilot/${page}`);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
};

// Grundgerüst: _draw(list) füllt $.body neu, ein offenes Formular in $.form bleibt dabei stehen.
class SpiderPlanner extends SpiderBase {
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  async _show(list) {
    this._list = list;
    if (!this._built) {
      this._built = true;
      const $ = (this._$ = { body: el("div"), form: el("div"), note: el("div", { role: "status", style: "margin-top:12px" }) });
      this.shadowRoot.replaceChildren(el("style", { textContent: STYLE + FORM_STYLE }), el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: this._title }), $.note, $.body, $.form)));
    }
    await this._draw();
  }

  _say(text, bad = false) { this._$.note.className = bad ? "low" : ""; this._$.note.textContent = text; }

  async _do(run, done = "") {
    if (this._busy) return false;
    this._busy = true;
    this._say("");
    try {
      const text = await run();
      this._say(typeof text === "string" ? text : done);
      return true;
    } catch (e) {
      this._say(`Nicht gespeichert: ${errorText(e)}`, true);
      return false;
    } finally {
      this._busy = false;
      changed();
    }
  }

  // Formular öffnen; submit gibt false zurück, wenn es offen bleiben soll
  _open(fields, label, submit) {
    const form = el("form", { onsubmit: async (ev) => { ev.preventDefault(); if (await submit() !== false) this._close(); } }, ...fields,
      el("div", { className: "btns wide" }, el("button", { type: "submit", className: "on", textContent: label }), el("button", { type: "button", textContent: "Abbrechen", onclick: () => this._close() })));
    this._$.form.replaceChildren(form);
    this._$.body.hidden = true;
    form.querySelector("input,select").focus();
  }

  _close() { this._$.form.replaceChildren(); this._$.body.hidden = false; }

  _name(id) { return shortName(this._list.find((s) => s.entry_id === id)?.name || "?"); }
}

// ------------------------------------------------------------------ Urlaub
const NEXT_TEXT = { cocoon: "Kokon möglich", hatch: "Jungtiere können schlüpfen", split: "Jungtiere einzeln setzen" };

class SpiderHolidayCard extends SpiderPlanner {
  _title = "Urlaub";

  async _draw() {
    let h, stock;
    try { [h, stock] = await Promise.all(["holiday", "stock"].map((t) => this._hass.callWS({ type: `spinnen_pilot/${t}` }))); } catch { return; }
    const button = (textContent, onclick, className = "") => el("button", { textContent, onclick, className });
    const finish = (fed) => this._do(async () => {
      const { count } = await this._hass.callWS({ type: "spinnen_pilot/holiday_finish", fed });
      return fed ? `Urlaub beendet, ${count} ${count === 1 ? "Fütterung" : "Fütterungen"} eingetragen.` : "Urlaub beendet.";
    });
    const calendar = h.calendar === undefined ? [] : [el("label", { style: "display:flex;gap:10px;align-items:center;min-height:44px;margin-top:12px" },
      el("input", { type: "checkbox", checked: h.calendar, style: "width:22px;min-height:22px;flex:none;margin:0", onchange: (ev) => { const on = ev.currentTarget.checked; this._do(() => this._hass.callWS({ type: "spinnen_pilot/holiday_calendar", on })); } }),
      el("span", { textContent: "Reisen aus dem Kalender übernehmen" }))];
    if (h.phase === "none") {
      const flight = h.flights?.[0];
      const help = !h.calendar ? [] : [el("div", { className: "muted", textContent: "Erkannt werden Termine über mehrere Tage mit Wörtern wie Urlaub, Reise oder Hotel sowie Hin- und Rückflug." }),
        flight ? el("div", { className: "low", style: "margin-top:8px", textContent: `„${flight.title}“ am ${longDay(flight.date)}: Im Kalender fehlt die Rückkehr. Trag sie dort ein oder plane den Urlaub hier.` }) : null];
      this._$.body.replaceChildren(el("div", { className: "muted", textContent: `Erstellt eine Liste für deine Vertretung: wer wann Futter bekommt und wann gesprüht wird. Solange du weg bist, fragt die App nicht nach dem Füttern.${h.calendar === undefined ? "" : " Klima-Warnungen kommen weiter."}` }),
        el("div", { className: "btns" }, button("🧳 Urlaub planen", () => this._edit(h), "on")), ...calendar, ...help.filter(Boolean));
      return;
    }
    const kids = [], span = `${longDay(h.from)} bis ${longDay(h.to)}`;
    kids.push(el("div", { style: "font-weight:600", textContent: { planned: `Geplant: ${span}`, active: `Läuft: ${span}`, over: `Vorbei: ${span}` }[h.phase] }));
    if (h.auto) kids.push(el("div", { className: "muted", textContent: `Aus dem Kalender: „${h.title}“.${h.phase === "over" ? "" : " Ändert sich der Termin, ändert sich der Plan mit."}` }));
    if (h.phase !== "planned") {
      const ask = this._ending || h.phase === "over";
      if (ask && h.missing) {
        kids.push(el("div", { style: "margin-top:8px", textContent: `Bis heute ${h.missing === 1 ? "war 1 Fütterung" : `waren ${h.missing} Fütterungen`} geplant, die noch nicht im Tagebuch ${h.missing === 1 ? "steht" : "stehen"}. Wurde nach Plan gefüttert?` }),
          el("div", { className: "btns" }, button("Ja, alle eintragen", () => finish(true), "on"), button("Nein, nichts eintragen", () => finish(false))));
      } else if (ask) kids.push(el("div", { className: "btns" }, button("Urlaub abschließen", () => finish(false), "on")));
    }
    if (h.phase !== "over") {
      if (h.unknown.length) kids.push(el("div", { className: "low", style: "margin-top:8px", textContent: `Nicht im Plan: ${h.unknown.map((k) => this._name(k)).join(", ")}. Dort fehlt die letzte Fütterung im Tagebuch.` }));
      if (stock.days != null && stock.days < 120 && stock.days <= dayDiff(toDate(h.to))) kids.push(el("div", { className: "low", style: "margin-top:8px", textContent: stock.days ? `Das Futter reicht nur noch etwa ${stock.days} ${stock.days === 1 ? "Tag" : "Tage"}, also nicht bis zum Ende.` : stock.text }));
      const text = this._text(h, stock);
      const secure = window.spinnenShare || navigator.share;
      kids.push(el("div", { style: "white-space:pre-line;margin:12px 0;padding:12px;border-radius:12px;background:var(--secondary-background-color,#eee);overflow-wrap:anywhere", textContent: text }),
        el("div", { className: "btns" }, button(secure ? "Liste senden" : "Liste kopieren", () => this._share(text), "on"), button("Ändern", () => this._edit(h)),
          h.phase === "planned" ? button("Löschen", (ev) => { const b = ev.currentTarget; if (b.dataset.sure) finish(false); else { b.dataset.sure = 1; b.textContent = "Wirklich löschen?"; } })
            : this._ending ? null : button("Urlaub beenden", () => { this._ending = true; this._draw(); })));
    }
    if (h.phase === "planned") this._ending = false;
    this._$.body.replaceChildren(...kids, ...calendar);
  }

  _text(h, stock) {
    const names = (keys) => keys.map((k) => this._name(k)).join(", ");
    const day = (iso) => toDate(iso).toLocaleDateString("de", { weekday: "short", day: "numeric", month: "numeric" });
    const food = stock.items.filter((i) => !i.over && i.left !== 0).map((i) => (i.per > 1 ? `${i.food} (${i.per} pro Spinne)` : i.food)).join(", ");
    return [`Spinnen-Plan ${day(h.from)} bis ${day(h.to)}`, food && `Futter: ${food}`,
      ...h.days.map((d) => [`\n${day(d.date)}`, d.feed.length && `  🪰 Füttern: ${names(d.feed)}`, d.spray && "  💧 Besprühen: alle Terrarien mit Spinne", ...d.breed.map((b) => `  🥚 ${this._name(b.key)}: ab jetzt ${NEXT_TEXT[b.next]}`)].filter(Boolean).join("\n")),
      !h.days.length && "\nNichts zu tun.", h.rest.length && `\nNicht füttern (Häutungsruhe): ${names(h.rest)}`, h.unknown.length && `\nFütterung bitte absprechen: ${names(h.unknown)}`,
      "\nSitzt eine Spinne im Gespinst, nicht stören.", h.note && `\n${h.note}`].filter(Boolean).join("\n");
  }

  async _share(text) {
    try {
      if (window.spinnenShare) { await window.spinnenShare(text); return; }
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (e) { if (e?.name === "AbortError") return; }
    const box = el("textarea", { value: text, style: "position:fixed;opacity:0" }); // geht auch ohne https
    this.shadowRoot.append(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    this._say(ok ? "Liste kopiert. Jetzt in eine Nachricht einfügen." : "Kopieren ging nicht. Bitte den Text von Hand markieren.", !ok);
  }

  _edit(h) {
    const soon = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };
    const known = h.phase !== "none";
    const from = el("input", { type: "date", required: true, value: known ? h.from : soon(1) });
    const to = el("input", { type: "date", required: true, value: known ? h.to : soon(8), min: localDay() });
    const spray = el("input", { type: "number", required: true, min: 0, max: 14, step: 1, inputMode: "numeric", value: known ? h.spray : h.spray_usual || 2 });
    const note = el("textarea", { rows: 3, maxLength: 1000, value: h.note || "", placeholder: "z. B. Futter steht im Regal, bei Fragen anrufen" });
    this._open([labeled("Erster Tag ohne dich", from), labeled("Letzter Tag ohne dich", to),
      labeled(h.spray_usual ? `Besprühen alle … Tage (sonst etwa ${every(h.spray_usual)}, 0 = nie)` : "Besprühen alle … Tage (0 = nie)", spray), labeled("Notiz für die Vertretung", note, "wide")],
    known ? "Speichern" : "Plan erstellen", () => {
      if (to.value < from.value) { this._say("Der letzte Tag liegt vor dem ersten.", true); return false; }
      return this._do(() => this._hass.callWS({ type: "spinnen_pilot/holiday_set", from: from.value, to: to.value, spray: Number(spray.value), note: note.value }), "Gespeichert.");
    });
  }
}

// ------------------------------------------------------------------ Pflege
class SpiderCareCard extends SpiderPlanner {
  _title = "Pflege";

  async _draw() {
    let tasks;
    try { tasks = await this._hass.callWS({ type: "spinnen_pilot/care" }); } catch { return; }
    const button = (textContent, onclick, className = "") => el("button", { textContent, onclick, className });
    this._$.body.replaceChildren(el("div", { className: "muted", textContent: "Häutungsruhe und bewachte Kokons haben Pause: Dort wird nicht gestört." }),
      ...tasks.map((t) => {
        const when = !t.days ? "ausgeschaltet" : t.due.length ? `fällig: ${t.due.map((k) => this._name(k)).join(", ")}` : t.is_due ? "fällig" : t.next ? `wieder ${relative(t.next)}` : "gerade nicht nötig";
        const done = () => this._do(async () => {
          const { count } = await this._hass.callWS({ type: "spinnen_pilot/care_done", task_id: t.id });
          return t.kind ? `${t.name}: bei ${count} ${count === 1 ? "Terrarium" : "Terrarien"} eingetragen.` : `${t.name}: erledigt.`;
        });
        const remove = (ev) => {
          const b = ev.currentTarget;
          if (b.dataset.sure) this._do(() => this._hass.callWS({ type: "spinnen_pilot/care_delete", task_id: t.id }), "Gelöscht.");
          else { b.dataset.sure = 1; b.textContent = "Wirklich löschen?"; }
        };
        return el("div", { className: "box" }, el("div", { style: "font-weight:600", textContent: t.name }),
          el("div", { className: t.is_due ? "low" : "muted", textContent: [t.days && every(t.days), when].filter(Boolean).join(" · ") }),
          el("div", { className: "btns" }, t.is_due || (!t.kind && t.days) ? button("✓ Erledigt", done, t.is_due ? "on" : "") : null,
            button("Ändern", () => this._edit(t)), t.kind ? null : button("Löschen", remove)));
      }), el("div", { className: "btns" }, button("＋ Eigene Aufgabe", () => this._edit(null))));
  }

  _edit(t) {
    const name = el("input", { type: "text", required: true, maxLength: 60, value: t?.name || "", disabled: Boolean(t?.kind), placeholder: "z. B. Lampe abstauben" });
    const days = el("input", { type: "number", required: true, min: t ? 0 : 1, max: 365, step: 1, inputMode: "numeric", value: t ? t.days : 30 });
    this._open([labeled("Aufgabe", name), labeled(t ? "Alle … Tage (0 = aus)" : "Alle … Tage", days)], "Speichern",
      () => this._do(() => this._hass.callWS({ type: "spinnen_pilot/care_set", ...(t ? { task_id: t.id } : {}), name: name.value.trim(), days: Number(days.value) }), "Gespeichert."));
  }
}

// ------------------------------------------------------------------ Fotos
const photoCache = new Map();
function loadPhoto(hass, entry_id, log_id, thumb = false) {
  const key = `${log_id}${thumb}`;
  if (!photoCache.has(key)) {
    const answer = hass.callWS({ type: "spinnen_pilot/photo", entry_id, log_id, thumb }).then((b) => `data:image/jpeg;base64,${b}`);
    answer.catch(() => photoCache.delete(key));
    photoCache.set(key, answer);
    if (!thumb) for (const k of [...photoCache.keys()].filter((x) => x.endsWith("false")).slice(0, -6)) photoCache.delete(k); // große Bilder nicht alle behalten
  }
  return photoCache.get(key);
}
// Verkleinern und als JPEG neu speichern. Dabei fallen Ort und Kameradaten weg.
function shrink(bitmap, size, quality) {
  const f = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.max(1, Math.round(bitmap.width * f)), height: Math.max(1, Math.round(bitmap.height * f)) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}
const photoDay = (p) => toDate(p.ts).toLocaleDateString("de", { day: "numeric", month: "long", year: "numeric" });

class SpiderPhotosCard extends SpiderPlanner {
  _title = "Fotos";

  _reset() { super._reset(); this._sig = null; }

  _draw() {
    const sp = this._find(this._list);
    if (!sp) return;
    this._sp = sp;
    const photos = sp.photos || [];
    const sig = JSON.stringify([sp.entry_id, photos]);
    if (this._sig === sig) return;
    this._sig = sig;
    const grid = el("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px" }, ...[...photos].reverse().map((p) => {
      const img = el("img", { alt: `Foto vom ${photoDay(p)}`, style: "width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;display:block;background:var(--secondary-background-color,#eee)" });
      loadPhoto(this._hass, sp.entry_id, p.id, true).then((src) => { img.src = src; }, () => {});
      return el("button", { style: "padding:0;border-radius:10px;background:none;font-size:13px", onclick: () => this._view(p.id) }, img,
        el("div", { className: "muted", style: "padding:4px 0", textContent: toDate(p.ts).toLocaleDateString("de", { day: "numeric", month: "numeric", year: "2-digit" }) }));
    }));
    const file = el("input", { type: "file", accept: "image/*", hidden: true, onchange: () => { if (file.files[0]) this._pick(file.files[0]); file.value = ""; } });
    this._$.body.replaceChildren(photos.length ? grid : el("div", { className: "muted", textContent: "Noch keine Fotos. Mit einem Foto vor und nach jeder Häutung siehst du, wie sich Größe und Farbe ändern." }), file,
      el("div", { className: "btns" }, el("button", { textContent: "📷 Foto hinzufügen", className: photos.length ? "" : "on", onclick: () => file.click() }),
        photos.length > 1 ? el("button", { textContent: "Vergleichen", onclick: () => this._compare() }) : null));
  }

  async _pick(file) {
    this._say("");
    let image, thumb;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      image = shrink(bitmap, 1600, 0.82);
      if (image.length > 2_500_000) image = shrink(bitmap, 1200, 0.7);
      thumb = shrink(bitmap, 320, 0.75);
      bitmap.close();
    } catch { this._say("Dieses Bild lässt sich nicht öffnen.", true); return; }
    const taken = localDay(new Date(file.lastModified || Date.now()));
    const day = el("input", { type: "date", required: true, max: localDay(), value: taken <= localDay() ? taken : localDay() });
    const text = el("input", { type: "text", maxLength: 200, placeholder: "z. B. frisch gehäutet" });
    const raw = (url) => url.slice(url.indexOf(",") + 1);
    this._open([el("img", { src: thumb, alt: "Ausgewähltes Foto", className: "wide", style: "max-width:220px;border-radius:12px" }), labeled("Aufgenommen am", day), labeled("Notiz (optional)", text)], "Foto speichern",
      () => this._do(() => this._hass.callWS({ type: "spinnen_pilot/photo_add", entry_id: this._sp.entry_id, image: raw(image), thumb: raw(thumb), day: day.value, text: text.value.trim() }), "Foto gespeichert."));
  }

  _dialog(...kids) {
    const dialog = el("dialog", {}, el("style", { textContent: `
      dialog{border:0;border-radius:16px;padding:16px;width:min(760px,calc(100vw - 24px));max-height:90vh;box-sizing:border-box;overflow:auto;color:var(--primary-text-color);background:var(--card-background-color,#fff)}
      dialog::backdrop{background:rgba(0,0,0,.7)}` }), ...kids);
    dialog.addEventListener("close", () => dialog.remove());
    this.shadowRoot.append(dialog);
    dialog.showModal();
    return dialog;
  }

  _view(id) {
    const list = this._sp.photos, entry = this._sp.entry_id;
    let i = list.findIndex((p) => p.id === id);
    const img = el("img", { style: "display:block;width:100%;max-height:65vh;object-fit:contain;border-radius:12px" });
    const date = el("div", { style: "font-weight:600;margin:10px 0" }), error = el("div", { className: "low", role: "alert" });
    const back = el("button", { textContent: "‹ Älter", onclick: () => show(i - 1) }), next = el("button", { textContent: "Neuer ›", onclick: () => show(i + 1) });
    const del = el("button", { textContent: "Löschen", onclick: async () => {
      if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = "Wirklich löschen?"; return; }
      try { await this._hass.callWS({ type: "spinnen_pilot/log_delete", entry_id: entry, log_id: list[i].id }); dialog.close(); changed(); } catch (e) { error.textContent = `Das ging nicht: ${errorText(e)}`; }
    } });
    const show = async (n) => {
      i = n;
      const p = list[n];
      delete del.dataset.sure;
      del.textContent = "Löschen";
      back.disabled = n === 0;
      next.disabled = n === list.length - 1;
      date.textContent = photoDay(p);
      img.alt = `Foto vom ${photoDay(p)}`;
      error.textContent = "";
      try { const src = await loadPhoto(this._hass, entry, p.id); if (i === n) img.src = src; } catch (e) { if (i === n) error.textContent = errorText(e); }
    };
    const dialog = this._dialog(img, date, error, el("div", { className: "btns" }, back, next, del, el("button", { textContent: "Schließen", onclick: () => dialog.close() })));
    show(i);
  }

  // Vorschlag: letztes Foto vor und erstes nach der letzten Häutung, sonst das älteste und das neueste
  _compare() {
    const list = this._sp.photos, moult = this._sp.last_moult && toDate(this._sp.last_moult);
    const before = moult && list.filter((p) => toDate(p.ts) < moult).at(-1), after = moult && list.find((p) => toDate(p.ts) >= moult);
    const start = before && after ? [before, after] : [list[0], list.at(-1)];
    const side = (p, label) => {
      const img = el("img", { style: "display:block;width:100%;max-height:60vh;object-fit:contain;border-radius:12px" });
      const pick = el("select", { ariaLabel: label }, ...list.map((x) => el("option", { value: x.id, textContent: toDate(x.ts).toLocaleDateString("de"), selected: x.id === p.id })));
      const load = async () => {
        const id = pick.value;
        img.alt = `${label}: ${pick.selectedOptions[0].textContent}`;
        try { const src = await loadPhoto(this._hass, this._sp.entry_id, id); if (pick.value === id) img.src = src; } catch { img.removeAttribute("src"); }
      };
      pick.onchange = load;
      load();
      return el("div", { style: "display:grid;gap:8px;align-content:start;min-width:0" }, pick, img);
    };
    const dialog = this._dialog(el("h3", { textContent: before && after ? "Vor und nach der Häutung" : "Vergleich" }),
      el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:12px" }, side(start[0], "Links"), side(start[1], "Rechts")),
      el("div", { className: "btns" }, el("button", { textContent: "Schließen", onclick: () => dialog.close() })));
  }
}

// ------------------------------------------------------------------ Fress-Statistik
class SpiderStatsCard extends SpiderBase {
  _show(list) {
    const sp = this._find(list);
    if (!sp) return this._missing(list);
    const { fed, refused, gap, foods } = sp.food_stats, all = fed + refused;
    const line = (left, right) => el("div", { style: "display:flex;justify-content:space-between;gap:12px;padding:6px 0" }, el("span", { textContent: left, style: "min-width:0;overflow-wrap:anywhere" }), el("span", { textContent: right, style: "white-space:nowrap" }));
    this.shadowRoot.replaceChildren(el("style", { textContent: STYLE }), el("ha-card", {}, el("div", { className: "pad" }, el("h3", { textContent: "Futter in den letzten 90 Tagen" }),
      ...(all ? [el("div", { style: "font-weight:600", textContent: `${fed} von ${all} angenommen (${Math.round(fed / all * 100)} %)` }),
        gap ? el("div", { className: "muted", textContent: `Im Schnitt alle ${num(gap)} Tage gefüttert` }) : null,
        ...foods.map((f) => line(f.food, `${f.fed} von ${f.fed + f.refused}`))] : [el("div", { className: "muted", textContent: "Noch keine Fütterungen eingetragen." })]))));
    return undefined;
  }
}

// ------------------------------------------------------------------ Export für Excel
async function saveFile(name, text) {
  if (window.spinnenSave) return window.spinnenSave(name, text);
  const link = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return `${name} gespeichert.`;
}
// Text, der mit = + - @ beginnt, würde Excel sonst als Formel ausführen
const cell = (v) => {
  const t = String(v ?? ""), safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

class SpiderExportCard extends SpiderPlanner {
  _title = "Tagebuch exportieren";

  _reset() { super._reset(); this._who = null; }

  _draw() {
    if (this._who) return;
    this._who = el("select", {}, el("option", { value: "", textContent: "Alle Spinnen" }), ...this._list.map((s) => el("option", { value: s.entry_id, textContent: shortName(s.name) })));
    this._$.body.replaceChildren(el("div", { className: "muted", textContent: "Speichert alle Einträge als Tabelle für Excel. Fotos sind nicht dabei." }), el("div", { style: "margin-top:12px" }, labeled("Welche?", this._who)),
      el("div", { className: "btns" }, el("button", { textContent: "Als Datei speichern", className: "on", onclick: () => this._do(() => this._export()) })));
  }

  async _export() {
    const rows = [["Spinne", "Art", "Geschlecht", "Datum", "Uhrzeit", "Eintrag", "Fresshaut", "Text"]];
    const chosen = this._list.filter((s) => !this._who.value || s.entry_id === this._who.value);
    for (const s of chosen) {
      const log = await this._hass.callWS({ type: "spinnen_pilot/log", entry_id: s.entry_id, limit: 5000 });
      for (const e of log.reverse()) {
        const d = new Date(e.ts);
        rows.push([shortName(s.name), s.species, SEX[s.sex] || "", d.toLocaleDateString("de", { day: "2-digit", month: "2-digit", year: "numeric" }), clock(d), e.label, e.data?.instar || "", e.text]);
      }
    }
    const who = chosen.length === 1 ? shortName(chosen[0].name).replace(/[^\wäöüÄÖÜß.-]+/g, "-") : "alle";
    return saveFile(`spinnen-${who}-${localDay()}.csv`, `\ufeff${rows.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`);
  }
}

// ------------------------------------------------------------------ Zucht
const STEP = { mating: "Verpaart", cocoon: "Kokon", hatch: "Jungtiere geschlüpft", split: "Jungtiere vereinzelt" };
const STEP_BUTTON = { cocoon: "🥚 Kokon ist da", hatch: "🐣 Jungtiere geschlüpft", split: "🫙 Jungtiere vereinzelt" };
const origin = (s) => shortName(s.name).replace(/^[\d.]+\s*/, "").trim();

class SpiderBreedingCard extends SpiderPlanner {
  _title = "Zucht";

  _draw() {
    const animals = this._list.filter((s) => !s.empty);
    const running = animals.filter((s) => s.breeding);
    const button = (textContent, onclick, className = "") => el("button", { textContent, onclick, className });
    const kids = running.map((s) => {
      const b = s.breeding;
      const line = { mating: b.text && `mit ${b.text}`, hatch: b.text }[b.step];
      return el("div", { className: "box" }, el("div", { style: "font-weight:600", textContent: shortName(s.name) }),
        el("div", { textContent: [STEP[b.step], line, relative(b.since)].filter(Boolean).join(" · ") }),
        b.step !== "mating" && b.partner ? el("div", { className: "muted", textContent: `Vater: ${b.partner}` }) : null,
        b.step === "cocoon" && !b.mated ? el("div", { className: "muted", textContent: "Keine Paarung eingetragen. War das Weibchen nie bei einem Männchen, ist der Kokon unbefruchtet." }) : null,
        b.next ? el("div", { className: "muted", textContent: `Nächster Schritt: ${{ cocoon: "Kokon", hatch: "Schlupf", split: "Vereinzeln" }[b.next]}, etwa ${longDay(b.from)} bis ${longDay(b.to)}` })
          : el("div", { className: "muted", textContent: "Ein weiterer Kokon ist auch ohne neue Paarung möglich." }),
        b.todo ? el("div", { className: "todo", textContent: b.todo }) : null,
        el("div", { className: "btns" }, ...[b.next || "cocoon"].map((k) => button(STEP_BUTTON[k], () => this._step(s, k), "on")), b.next && b.step === "hatch" ? button(STEP_BUTTON.cocoon, () => this._step(s, "cocoon")) : null,
          button("Zucht beenden", (ev) => { const x = ev.currentTarget; if (x.dataset.sure) this._log(s, "breed_end", "", localDay(), `${shortName(s.name)}: Zucht beendet.`); else { x.dataset.sure = 1; x.textContent = "Wirklich beenden?"; } })));
    });
    if (!running.length) kids.push(el("div", { className: "muted", textContent: "Noch keine Verpaarung eingetragen. Danach zeigt der Planer, wann Kokon und Schlupf ungefähr zu erwarten sind, und erinnert an die nächsten Schritte." }));
    const adult = animals.filter((s) => s.stage === "adult"), young = animals.filter((s) => s.stage !== "adult");
    const mature = (s) => `${shortName(s.name)}${SEX[s.sex] ? `, ${SEX[s.sex]}` : ""}${s.last_moult ? `, letzte Häutung ${relative(s.last_moult)}` : ""}`;
    kids.push(el("div", { className: "btns" }, button("❤️ Verpaarung eintragen", () => this._pair(animals), running.length ? "" : "on"), young.length ? button("✨ Reifehäutung eintragen", () => this._mature(young)) : null),
      el("h4", { textContent: "Ausgewachsen" }), el("div", { className: "muted", textContent: adult.length ? adult.map(mature).join(" · ") : "Noch keine Spinne ist als Adult eingetragen." }),
      el("h4", { textContent: "Beim Verpaaren" }), el("div", { className: "muted", textContent: "Das Weibchen vorher gut füttern, dabeibleiben und das Männchen gleich danach wieder herausnehmen. Sonst wird es leicht gefressen. Alle Zeiten sind grobe Werte, Wärme beschleunigt." }));
    this._$.body.replaceChildren(...kids);
  }

  // Eintrag im Tagebuch; vergangene Tage zählen ab Mittag
  _log(s, kind, text, day, done) {
    return this._do(async () => {
      const msg = { type: "spinnen_pilot/log_add", entry_id: s.entry_id, kind, text };
      if (day !== localDay()) msg.ts = new Date(`${day}T12:00:00`).toISOString().replace("Z", "+00:00");
      await this._hass.callWS(msg);
    }, done);
  }

  _day(min) { return el("input", { type: "date", required: true, value: localDay(), max: localDay(), min: min || "" }); }

  _step(s, kind) {
    const day = this._day(s.breeding.since);
    const count = el("input", { type: "number", min: 1, max: 1000, step: 1, inputMode: "numeric", placeholder: "wenn bekannt" });
    this._open([labeled(`${shortName(s.name)}: ${STEP[kind]} am`, day), ...(kind === "cocoon" ? [] : [labeled("Anzahl Jungtiere", count)])], "Eintragen",
      () => this._log(s, kind, count.value ? `${count.value} Jungtiere` : "", day.value, `${shortName(s.name)}: „${STEP[kind]}“ eingetragen.`));
  }

  _pair(animals) {
    const options = (list) => list.map((s) => el("option", { value: s.entry_id, textContent: shortName(s.name) }));
    const females = animals.filter((s) => s.sex !== "male"), males = animals.filter((s) => s.sex !== "female");
    const she = el("select", { required: true }, ...options(females));
    const he = el("select", {}, ...options(males), el("option", { value: "", textContent: "Anderes Männchen" }));
    const other = el("input", { type: "text", maxLength: 100, placeholder: "z. B. von einem Züchter, Bahama" });
    const otherField = labeled("Welches?", other);
    const hints = el("div", { className: "wide low", role: "status" });
    const day = this._day();
    const check = () => {
      const f = females.find((s) => s.entry_id === she.value), m = males.find((s) => s.entry_id === he.value);
      otherField.hidden = Boolean(m);
      const out = [];
      for (const s of [f, m]) if (s && s.stage !== "adult") out.push(`${shortName(s.name)} ist nicht als Adult eingetragen.`);
      if (f && isDue(f)) out.push(`${shortName(f.name)} hat Futter fällig: vorher füttern.`);
      if (f && m && f.species !== m.species) out.push(`Verschiedene Arten: ${f.species} und ${m.species}.`);
      else if (f && m && origin(f) && origin(m) && origin(f).toLowerCase() !== origin(m).toLowerCase()) out.push(`Verschiedene Herkunft: ${origin(f)} und ${origin(m)}. Die Jungtiere wären Mischlinge.`);
      if (f && f === m) out.push("Bitte zwei verschiedene Spinnen wählen.");
      hints.replaceChildren(...out.map((t) => el("div", { textContent: `⚠ ${t}` })));
    };
    // passendes Paar vorschlagen: gleiche Herkunft, sonst das erste
    const match = females.map((f) => [f, males.find((m) => m !== f && origin(m) && origin(m).toLowerCase() === origin(f).toLowerCase())]).find(([, m]) => m);
    if (match) { she.value = match[0].entry_id; he.value = match[1].entry_id; }
    she.onchange = he.onchange = check;
    check();
    this._open([labeled("Weibchen", she), labeled("Männchen", he), otherField, labeled("Verpaart am", day), hints], "Eintragen", () => {
      if (!she.value || she.value === he.value) return false;
      const f = females.find((s) => s.entry_id === she.value), m = males.find((s) => s.entry_id === he.value);
      return this._log(f, "mating", m ? shortName(m.name) : other.value.trim() || "anderem Männchen", day.value, `${shortName(f.name)}: Verpaarung eingetragen.`);
    });
  }

  _mature(young) {
    const who = el("select", {}, ...young.map((s) => el("option", { value: s.entry_id, textContent: shortName(s.name) })));
    const day = this._day();
    this._open([labeled("Spinne", who), labeled("Reifehäutung am", day), el("div", { className: "wide muted", textContent: "Trägt die Häutung ins Tagebuch ein und stellt das Alter auf Adult." })], "Eintragen", async () => {
      const s = young.find((x) => x.entry_id === who.value);
      if (!await this._log(s, "moult", "Reifehäutung", day.value, "")) return false;
      return this._do(() => this._hass.callWS({ type: "spinnen_pilot/stage", entry_id: s.entry_id, stage: "adult" }), `${shortName(s.name)}: jetzt Adult.`);
    });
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
            { type: "grid", column_span: 2, cards: [{ type: "custom:spinnen-pilot-card", spider: s.entry_id, ...full }, { type: "custom:spinnen-pilot-photos-card", spider: s.entry_id, ...full }] },
            { type: "grid", cards: [
              { type: "custom:spinnen-pilot-log-card", spider: s.entry_id, ...full },
              { type: "custom:spinnen-pilot-stats-card", spider: s.entry_id, ...full },
              ...(s.temp_entity || s.hum_entity ? [{ type: "history-graph", title: "Klima, letzte 48 Stunden", hours_to_show: 48, entities: [s.temp_entity, s.hum_entity].filter(Boolean), ...full }] : []),
            ] },
          ],
        })),
        ...[["Zucht", "breeding"], ["Urlaub", "holiday"]].map(([title, card]) => ({ type: "sections", title, path: title.toLowerCase(), max_columns: 3, sections: [{ type: "grid", column_span: 3, cards: [{ type: `custom:spinnen-pilot-${card}-card`, ...full }] }] })),
        { type: "sections", title: "Einstellungen", path: "einstellungen", max_columns: 3, sections: [{ type: "grid", column_span: 3, cards: [{ type: "custom:spinnen-pilot-age-card", ...full }, { type: "custom:spinnen-pilot-stock-card", ...full }, { type: "custom:spinnen-pilot-care-card", ...full }, { type: "custom:spinnen-pilot-export-card", ...full }] }] },
      ],
    };
  }
}

const define = (tag, cls) => customElements.get(tag) || customElements.define(tag, cls);
define("spinnen-pilot-editor", SpiderEditor);
define("spinnen-pilot-card", SpiderCard);
define("spinnen-pilot-overview-card", SpiderOverviewCard);
define("spinnen-pilot-log-card", SpiderLogCard);
define("spinnen-pilot-feeding-card", SpiderFeedingCard);
define("spinnen-pilot-round-card", SpiderRoundCard);
define("spinnen-pilot-age-card", SpiderAgeCard);
define("spinnen-pilot-stock-card", SpiderStockCard);
define("spinnen-pilot-holiday-card", SpiderHolidayCard);
define("spinnen-pilot-breeding-card", SpiderBreedingCard);
define("spinnen-pilot-care-card", SpiderCareCard);
define("spinnen-pilot-photos-card", SpiderPhotosCard);
define("spinnen-pilot-stats-card", SpiderStatsCard);
define("spinnen-pilot-export-card", SpiderExportCard);
define("ll-strategy-dashboard-spinnen-pilot", SpiderStrategy);

window.customCards = window.customCards || [];
window.customCards.push(
  { type: "spinnen-pilot-card", name: "Spinne", description: "Terrarium mit Klima, Fütterung und Häutung." },
  { type: "spinnen-pilot-overview-card", name: "Alle Spinnen", description: "Übersicht aller Spinnen." },
  { type: "spinnen-pilot-feeding-card", name: "Gefüttert?", description: "Fütterung für mehrere Spinnen auf einmal eintragen." },
  { type: "spinnen-pilot-round-card", name: "Rundgang", description: "Tägliche Kontrolle aller Terrarien." },
  { type: "spinnen-pilot-age-card", name: "Alter der Spinnen", description: "Alter und Fütterungsabstand." },
  { type: "spinnen-pilot-stock-card", name: "Futtervorrat", description: "Was ist da und wie lange reicht es?" },
  { type: "spinnen-pilot-holiday-card", name: "Spinnen-Urlaub", description: "Liste für die Vertretung." },
  { type: "spinnen-pilot-breeding-card", name: "Spinnen-Zucht", description: "Verpaarung, Kokon und Schlupf." },
  { type: "spinnen-pilot-care-card", name: "Spinnen-Pflege", description: "Reinigung, Substrat und eigene Aufgaben." },
  { type: "spinnen-pilot-photos-card", name: "Spinnen-Fotos", description: "Fotos einer Spinne mit Vergleich." },
  { type: "spinnen-pilot-stats-card", name: "Fress-Statistik", description: "Was wurde angenommen, was verweigert?" },
  { type: "spinnen-pilot-export-card", name: "Tagebuch exportieren", description: "Alle Einträge als Tabelle." },
  { type: "spinnen-pilot-log-card", name: "Spinnen-Tagebuch", description: "Letzte Einträge einer Spinne." },
);
