/**
 * Precipitation Card for Home Assistant
 *
 * A rain-drop gauge that fills with today's rainfall. The drop's scale follows
 * the forecast, the layout reflows to the card's width, and each "Additional
 * Info" tile can be switched on or off.
 *
 * Drop-fill idea after t1gr0u/rain-gauge-card (MIT).
 * Single ES module, no dependencies.
 */

const VERSION = '1.0.0';
const TAG = 'precipitation-card';

/* ------------------------------------------------------------------ config */

const DEFAULTS = {
  title: 'Precipitation',
  layout: 'auto',
  decimals: 1,
  min_scale: 5,
  headroom: 1.25,
  show_header: true,
  show_expected: true,
  show_rate: true,
  show_peak: true,
  show_history: true,
  show_footer: true,
  show_yesterday: true,
  show_week: true,
  show_month: true,
  show_year: true,
  show_last_rain: true,
  show_probability: true,
};

const TILES = [
  { key: 'yesterday', label: 'Yesterday', entityKey: 'yesterday_entity' },
  { key: 'week', label: 'This Week', entityKey: 'week_entity' },
  { key: 'month', label: 'This Month', entityKey: 'month_entity' },
  { key: 'year', label: 'This Year', entityKey: 'year_entity' },
  { key: 'last_rain', label: 'Last Rain', entityKey: 'last_rain_entity' },
  { key: 'probability', label: 'Probability', entityKey: 'probability_entity' },
];

const STATS_REFRESH_MS = 5 * 60 * 1000;
const STATS_MIN_GAP_MS = 60 * 1000;
const COMPACT_MAX_HEIGHT = 260; // auto layout goes compact when the card is given less height than this

/* ---------------------------------------------------------------- geometry */
// The drop lives in a 360-wide SVG coordinate space. Tip at (170,14), round
// body centred at (170,200) with radius 95, so the bottom sits at y=295.

const G = { CX: 170, CY: 200, R: 95, TIP: 14, BOTTOM: 295, FULL: 30 };
const VIEWBOX_FULL = '0 -24 360 360';
const VIEWBOX_COMPACT = '18 -24 272 360';
const DROP_PATH = 'M170,14 C150,45 75,140 75,200 A95,95 0 0 0 265,200 C265,140 190,45 170,14 Z';
const WAVE_PERIOD = 80;
const WAVE_AMP = 5;

const cubic = (a, b, c, d, t) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

// Sampled left edge of the upper (bezier) part of the drop: [x, y] pairs, y increasing.
const UPPER_EDGE = Array.from({ length: 401 }, (_, i) => {
  const t = i / 400;
  return [cubic(170, 150, 75, 75, t), cubic(14, 45, 140, 200, t)];
});

function edgeX(y) {
  if (y >= G.CY) {
    const d = Math.min(G.R, y - G.CY);
    return G.CX - Math.sqrt(G.R * G.R - d * d);
  }
  if (y <= G.TIP) return G.CX;
  for (let i = 1; i < UPPER_EDGE.length; i++) {
    const [x1, y1] = UPPER_EDGE[i];
    if (y1 >= y) {
      const [x0, y0] = UPPER_EDGE[i - 1];
      const f = (y - y0) / (y1 - y0 || 1);
      return x0 + (x1 - x0) * f;
    }
  }
  return G.CX - G.R;
}

// Outward (left-pointing) unit normal of the left edge at y, angle clamped so
// labels near the tip and the bottom don't swing too far round.
function edgeNormal(y) {
  const slope = edgeX(y + 0.5) - edgeX(y - 0.5);
  const a = Math.max(-0.95, Math.min(0.95, Math.atan(slope)));
  return [-Math.cos(a), Math.sin(a)];
}

const levelToY = (frac) => G.BOTTOM - frac * (G.BOTTOM - G.FULL);

function wavePath(closed) {
  const half = WAVE_PERIOD / 2;
  let d = `M${-WAVE_PERIOD},0 Q${-WAVE_PERIOD + half / 2},${-WAVE_AMP} ${-half},0`;
  for (let x = -half + half; x <= 360 + WAVE_PERIOD * 2; x += half) d += ` T${x},0`;
  if (closed) d += ` L${360 + WAVE_PERIOD * 2},420 L${-WAVE_PERIOD},420 Z`;
  return d;
}

/* ------------------------------------------------------------------ maths */

function niceCeil(v) {
  if (!(v > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= v - 1e-9) return m * base;
  return 10 * base;
}

const niceStep = (range, target = 5) => niceCeil(range / target);

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const toMs = (t) => (typeof t === 'number' ? t : Date.parse(t));

function relTime(ts, now = Date.now()) {
  if (!Number.isFinite(ts)) return '—';
  const s = Math.max(0, (now - ts) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function intensity(rate, unit) {
  if (!(rate > 0)) return 'Dry';
  const mmh = /in/i.test(unit || '') ? rate * 25.4 : rate;
  if (mmh < 2.5) return 'Light';
  if (mmh < 10) return 'Moderate';
  if (mmh < 50) return 'Heavy';
  return 'Violent';
}

/* ------------------------------------------------------------------ icons */

const ICON_DROP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.7c-.2.3-6.5 7.4-6.5 11.8a6.5 6.5 0 0 0 13 0C18.5 10.1 12.2 3 12 2.7z"/><path d="M8.6 14.6a3.4 3.4 0 0 0 3.4 3.4"/></svg>`;
const ICON_DROPS = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 6.5S4.5 11.6 4.5 14.6a4.5 4.5 0 0 0 9 0C13.5 11.6 9 6.5 9 6.5z"/><path d="M16.5 3s-3 3.4-3 5.4a3 3 0 0 0 6 0c0-2-3-5.4-3-5.4z" opacity=".7"/></svg>`;

/* ------------------------------------------------------------------- style */

const STYLE = `
:host { display: block; height: 100%; --precip-accent: #4fc3f7; }
ha-card { display: block; height: 100%; overflow: hidden; box-sizing: border-box; }
.pc { container-type: inline-size; color: var(--primary-text-color); }
.ctitle { display: none; }
.hidden { display: none !important; }

.header {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 16px; border-bottom: 1px solid var(--divider-color);
}
.title { display: flex; align-items: center; gap: 12px; min-width: 0;
  font-size: clamp(1rem, 2.6cqi, 1.3rem); font-weight: 600; cursor: pointer; }
.title svg { width: 1.25em; height: 1.25em; flex: none; color: var(--precip-accent); }
.title span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; flex: none;
  border-radius: 10px; border: 1px solid var(--divider-color); background: rgba(127,127,127,.08);
  color: var(--secondary-text-color); font-size: .72rem; letter-spacing: .04em; white-space: nowrap; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--precip-accent); }
.raining .dot { animation: pulse 1.6s ease-in-out infinite; }

.body { display: grid; gap: 12px 18px; padding: 12px 16px 10px; align-items: start; }
.drop-wrap { grid-area: drop; align-self: center; justify-self: center; width: 100%;
  max-width: 260px; cursor: pointer; }
.drop-wrap svg { display: block; width: 100%; height: auto; overflow: visible; }
.pc[data-layout="medium"] .drop-wrap { max-width: 210px; }
.pc[data-layout="tiny"] .drop-wrap, .pc[data-layout="stack"] .drop-wrap { max-width: 170px; }

.drop-glass { fill: url(#GLASS); stroke: none; }
.drop-outline { fill: none; stroke: var(--secondary-text-color); stroke-opacity: .6; stroke-width: 3; }
.tick { stroke: var(--secondary-text-color); stroke-opacity: .55; stroke-width: 1.2; }
.tick.major { stroke-opacity: .9; stroke-width: 2; }
.tick-label { fill: var(--secondary-text-color); font-size: 20px; }
.callout line { stroke: var(--precip-accent); stroke-width: 2; }
.callout text { fill: var(--primary-text-color); font-size: 22px; font-weight: 600; }
.liquid, .callout { transition: transform 1.4s cubic-bezier(.22,.8,.3,1), opacity .4s; }
.surface { fill: none; stroke: color-mix(in srgb, var(--precip-accent) 55%, white); stroke-width: 2.5; }
.wave { animation: drift 3.5s linear infinite; animation-play-state: paused; }
.wave.back { animation-duration: 5.5s; animation-direction: reverse; }
.raining .wave { animation-play-state: running; }
svg text { font-family: var(--ha-font-family-body, inherit); }

.stats { grid-area: stats; display: flex; flex-direction: column; min-width: 0; }
.block { padding: 7px 0; border-bottom: 1px solid var(--divider-color); }
.block:first-child { padding-top: 0; }
.block.last { border-bottom: none; padding-bottom: 0; }
.label { color: var(--secondary-text-color); font-size: clamp(.8rem, 2cqi, .95rem); }
.big { font-size: clamp(1.35rem, 4.2cqi, 2rem); font-weight: 700; line-height: 1.15;
  white-space: nowrap; font-variant-numeric: tabular-nums; }
.sub { color: var(--secondary-text-color); font-size: .82rem; margin-top: 1px; }
.click { cursor: pointer; }
.rate-row { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 2px 12px; }
.side { margin-left: auto; text-align: right; font-size: .78rem; color: var(--secondary-text-color); line-height: 1.45; white-space: nowrap; }
.side .hr { color: var(--primary-text-color); font-weight: 600; white-space: nowrap; }
.intensity { display: inline-flex; align-items: center; gap: 4px; }
.intensity svg { width: 14px; height: 14px; }
.raining .intensity { color: var(--precip-accent); }
.peak { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.peak .label { white-space: nowrap; }
.peak .pv { font-weight: 700; font-size: .95rem; white-space: nowrap; }

.info { grid-area: info; min-width: 0; }
.info-title { font-weight: 600; font-size: clamp(.9rem, 2.2cqi, 1.05rem); margin-bottom: 6px; }
.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px;
  background: var(--divider-color); border: 1px solid var(--divider-color);
  border-radius: 10px; overflow: hidden; }
.tile { background: var(--ha-card-background, var(--card-background-color, #1c1c1c));
  padding: 6px 10px; min-width: 0; cursor: pointer; }
.tile:hover { background: color-mix(in srgb, var(--ha-card-background, var(--card-background-color, #1c1c1c)) 92%, var(--primary-text-color)); }
.tile.span { grid-column: 1 / -1; }
.tl { color: var(--secondary-text-color); font-size: .75rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tv { font-weight: 700; font-size: .95rem; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; font-variant-numeric: tabular-nums; }

.hist { grid-area: hist; min-width: 0; }
.bars { position: relative; display: flex; align-items: flex-end; gap: clamp(2px, .9cqi, 8px); height: 40px; }
.bars::before { content: ""; position: absolute; inset: 0; pointer-events: none;
  border-top: 1px solid var(--divider-color); border-bottom: 1px solid var(--divider-color);
  background: linear-gradient(var(--divider-color), var(--divider-color)) 0 50% / 100% 1px no-repeat; }
.bar { flex: 1; height: 100%; display: flex; align-items: flex-end;
  background: rgba(127,127,127,.12); border-radius: 3px 3px 0 0; overflow: hidden; }
.fill { width: 100%; border-radius: 3px 3px 0 0; transition: height .8s ease;
  background: linear-gradient(to top, color-mix(in srgb, var(--precip-accent) 70%, #0b3a66), var(--precip-accent)); }
.hist-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 4px;
  color: var(--secondary-text-color); font-size: .78rem; }
.hist-foot .sum { white-space: nowrap; }

.footer { padding: 0 16px 10px; color: var(--secondary-text-color); font-size: .72rem;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.unavailable .big { color: var(--secondary-text-color); }

/* compact: fits a 3-row (about 184px) grid cell */
.pc.compact { height: 100%; display: flex; flex-direction: column; overflow: hidden; }
.compact .header, .compact .footer, .compact .info-title, .compact .hist-foot,
.compact [data-ref="totalBlock"] > .label, .compact [data-ref="rateBlock"] > .label, .compact .side .hr { display: none !important; }
.compact .body { flex: 1; min-height: 0; padding: 10px 14px; gap: 6px 14px;
  grid-template-rows: minmax(0, 1fr) auto; align-items: center; }
.compact .drop-wrap { width: 100px; max-width: none !important; align-self: center; }
.pc[data-layout="c-small"] .drop-wrap { width: 64px; }
.pc[data-layout="c-small"] .tick-label { display: none; }
.pc[data-layout="c-small"] .body { gap: 4px 10px; padding: 8px 10px; }
.pc[data-layout="c-small"] .big { font-size: 1.3rem; }
.pc[data-layout="c-small"] .peak { display: none !important; }
.compact .tick-label { font-size: 30px; }
.compact .tick:not(.major) { display: none; }
.compact .ctitle { display: flex; align-items: center; gap: 6px; font-size: .8rem; font-weight: 600;
  color: var(--secondary-text-color); margin-bottom: 2px; cursor: pointer; min-width: 0; }
.compact .ctitle svg { width: 16px; height: 16px; flex: none; color: var(--precip-accent); }
.compact .ctitle span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.compact .block { padding: 1px 0; border: none; }
.compact .big { font-size: 1.6rem; }
.compact .sub { font-size: .74rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.compact [data-ref="rateBlock"] .big { font-size: .95rem; font-weight: 600; }
.compact .rate-row { align-items: center; justify-content: flex-start; gap: 8px; }
.compact .side { margin-left: 0; font-size: .74rem; }
.compact .peak { justify-content: flex-start; gap: 6px; }
.compact .peak .label, .compact .peak .pv { font-size: .74rem; }
.compact .peak .pv { font-weight: 600; }
.compact .tiles { grid-template-columns: minmax(0, 1fr) !important; gap: 0; background: none; border: none; border-radius: 0; }
.compact .tile { display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
  padding: 1px 0; background: none !important; }
.compact .tile.span { grid-column: auto; }
.compact .tl, .compact .tv { font-size: .76rem; }
.compact .tv { font-weight: 600; }
.compact .bars { height: 16px; }
@container (max-width: 260px) { .tiles { grid-template-columns: minmax(0, 1fr); } .tile.span { grid-column: auto; } }
@keyframes drift { to { transform: translateX(-${WAVE_PERIOD}px); } }
@keyframes pulse { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) {
  .wave, .dot { animation: none !important; }
  .liquid, .callout, .fill { transition: none; }
}
`;

/* -------------------------------------------------------------------- card */

let instanceCounter = 0;

class PrecipitationCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._uid = `pc${++instanceCounter}`;
    this._stats = null;
    this._statsAt = 0;
    this._scaleMax = null;
    this._watched = {};
  }

  /* ---------- Lovelace API ---------- */

  static getConfigElement() {
    return document.createElement(`${TAG}-editor`);
  }

  static getStubConfig(hass) {
    const states = hass ? Object.values(hass.states) : [];
    const sensors = states.filter((s) => s.entity_id.startsWith('sensor.'));
    const precip = sensors.filter((s) => s.attributes.device_class === 'precipitation');
    const pick = (list, re) => list.find((s) => re.test(s.entity_id))?.entity_id;
    const amount = precip.length ? precip : sensors.filter((s) => /rain/i.test(s.entity_id));
    const cfg = {
      entity: pick(amount, /daily|today|day/i) || amount[0]?.entity_id || '',
      rate_entity:
        sensors.find((s) => s.attributes.device_class === 'precipitation_intensity')?.entity_id ||
        pick(sensors, /rain.*rate|rain_intensity/i),
      forecast_entity: pick(sensors, /rain_amount_max_0$/i),
      forecast_min_entity: pick(sensors, /rain_amount_min_0$/i),
      probability_entity: pick(sensors, /rain_chance_0$|precipitation_probability/i),
      week_entity: pick(amount, /week/i),
      month_entity: pick(amount, /month/i),
      year_entity: pick(amount, /year/i),
    };
    for (const k of Object.keys(cfg)) if (!cfg[k] && k !== 'entity') delete cfg[k];
    return cfg;
  }

  setConfig(config) {
    if (!config || !config.entity) throw new Error('Please set "entity" to a daily rainfall sensor');
    this._config = { ...DEFAULTS, ...config };
    this._scaleMax = null;
    this._stats = null;
    this._statsAt = 0;
    this._watched = {};
    this._build();
    if (this._hass) {
      this._update(true);
      this._loadStats(true);
    }
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._root) this._build();
    const changed = this._entities().some((id) => this._watched[id] !== hass.states[id]);
    if (!changed) return;
    const mainChanged = this._watched[this._config.entity] !== hass.states[this._config.entity];
    this._update();
    if (mainChanged) this._loadStats();
  }

  getCardSize() {
    const c = this._config || DEFAULTS;
    if (c.layout === 'compact') return 3;
    const tiles = TILES.filter((t) => c[`show_${t.key}`]).length;
    return (c.show_header ? 1 : 0) + 3 + (c.show_history ? 1 : 0) + (tiles > 2 ? 2 : tiles ? 1 : 0);
  }

  getGridOptions() {
    if (this._config?.layout === 'compact') return { columns: 12, min_columns: 6, rows: 3, min_rows: 3 };
    return { columns: 12, min_columns: 4, rows: 'auto' };
  }

  connectedCallback() {
    this._tick = setInterval(() => this._update(true), 60 * 1000);
    this._statsTimer = setInterval(() => this._loadStats(true), STATS_REFRESH_MS);
    if (this._root && !this._ro) this._observe();
    if (this._hass && this._config) this._loadStats();
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    clearInterval(this._statsTimer);
    this._ro?.disconnect();
    this._ro = null;
  }

  /* ---------- helpers ---------- */

  _entities() {
    const c = this._config;
    return [
      c.entity, c.rate_entity, c.forecast_entity, c.forecast_min_entity,
      ...TILES.map((t) => c[t.entityKey]),
    ].filter(Boolean);
  }

  _state(id) {
    return id ? this._hass?.states[id] : undefined;
  }

  _value(id) {
    const s = this._state(id);
    return s ? num(s.state) : null;
  }

  _unit(id, fallback = 'mm') {
    return this._state(id)?.attributes.unit_of_measurement || fallback;
  }

  _fmt(v, unit, decimals = this._config.decimals) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const lang = this._hass?.locale?.language || this._hass?.language || undefined;
    let s;
    try {
      s = v.toLocaleString(lang, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    } catch (e) {
      s = v.toFixed(decimals);
    }
    return unit ? `${s} ${unit}` : s;
  }

  _fire(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  _moreInfo(entityId) {
    if (entityId) this._fire('hass-more-info', { entityId });
  }

  _tap() {
    const c = this._config;
    this._fire('hass-action', {
      config: { entity: c.entity, tap_action: c.tap_action || { action: 'more-info' } },
      action: 'tap',
    });
  }

  /* ---------- DOM ---------- */

  _build() {
    const c = this._config;
    const id = this._uid;
    const style = STYLE.replace(/#GLASS/g, `#${id}-glass`);
    const accent = c.accent_color ? `style="--precip-accent:${String(c.accent_color).replace(/[";<>]/g, '')}"` : '';
    const wave = wavePath(true);
    const surface = wavePath(false);

    this.shadowRoot.innerHTML = `
      <style>${style}</style>
      <ha-card>
        <div class="pc" ${accent}>
          <div class="header ${c.show_header ? '' : 'hidden'}">
            <div class="title" data-ref="title">${ICON_DROP}<span data-ref="titleText"></span></div>
            <div class="chip"><span class="dot"></span>TODAY • 24H</div>
          </div>
          <div class="body" data-ref="body">
            <div class="drop-wrap" data-ref="drop">
              <svg data-ref="svg" viewBox="${VIEWBOX_FULL}" role="img">
                <defs>
                  <clipPath id="${id}-clip"><path d="${DROP_PATH}"/></clipPath>
                  <linearGradient id="${id}-liquid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" style="stop-color: color-mix(in srgb, var(--precip-accent) 85%, white)"/>
                    <stop offset="1" style="stop-color: color-mix(in srgb, var(--precip-accent) 72%, #0b3a66)"/>
                  </linearGradient>
                  <linearGradient id="${id}-glass" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stop-color="#ffffff" stop-opacity=".09"/>
                    <stop offset="1" stop-color="#ffffff" stop-opacity=".02"/>
                  </linearGradient>
                </defs>
                <g data-ref="ticks"></g>
                <path class="drop-glass" d="${DROP_PATH}"/>
                <g clip-path="url(#${id}-clip)">
                  <g class="liquid" data-ref="liquid" style="transform: translate(0px, ${G.BOTTOM + 10}px)">
                    <g class="wave back" style="opacity:.45"><path d="${wave}" fill="url(#${id}-liquid)" transform="translate(${WAVE_PERIOD / 2}, -3)"/></g>
                    <g class="wave"><path d="${wave}" fill="url(#${id}-liquid)"/><path class="surface" d="${surface}"/></g>
                  </g>
                  <path d="M163,34 C138,74 104,124 98,190 C112,150 140,98 163,34 Z" fill="#fff" opacity=".16"/>
                  <path d="M240,236 A72,72 0 0 1 206,280" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="5" stroke-linecap="round"/>
                </g>
                <path class="drop-outline" d="${DROP_PATH}"/>
                <g class="callout" data-ref="callout" style="transform: translate(0px, ${G.BOTTOM}px)">
                  <line x1="6" y1="0" x2="24" y2="0"/>
                  <text x="30" y="0" dominant-baseline="middle" data-ref="calloutText"></text>
                </g>
              </svg>
            </div>

            <div class="stats">
              <div class="ctitle" data-ref="ctitle">${ICON_DROP}<span data-ref="ctitleText"></span></div>
              <div class="block click" data-ref="totalBlock">
                <div class="label">Total Today</div>
                <div class="big" data-ref="total"></div>
                <div class="sub ${c.show_expected ? '' : 'hidden'}" data-ref="expected"></div>
              </div>
              <div class="block click ${c.show_rate ? '' : 'hidden'}" data-ref="rateBlock">
                <div class="label">Current Rate</div>
                <div class="rate-row">
                  <div class="big" data-ref="rate"></div>
                  <div class="side">
                    <div class="hr" data-ref="lastHour"></div>
                    <div class="intensity">${ICON_DROPS}<span data-ref="intensity"></span></div>
                  </div>
                </div>
              </div>
              <div class="block peak click ${c.show_peak ? '' : 'hidden'}" data-ref="peakBlock">
                <span class="label">Peak Rate</span><span class="pv" data-ref="peak"></span>
              </div>
            </div>

            <div class="info" data-ref="info">
              <div class="info-title">Additional Info</div>
              <div class="tiles">
                ${TILES.map((t) => `
                  <div class="tile" data-tile="${t.key}">
                    <div class="tl">${t.label}</div>
                    <div class="tv" data-ref="tile_${t.key}">—</div>
                  </div>`).join('')}
              </div>
            </div>

            <div class="hist" data-ref="hist">
              <div class="bars" data-ref="bars">
                ${Array.from({ length: 12 }, () => '<div class="bar"><div class="fill" style="height:0%"></div></div>').join('')}
              </div>
              <div class="hist-foot"><span>12h Rain History</span><span class="sum" data-ref="histSum"></span></div>
            </div>
          </div>
          <div class="footer ${c.show_footer ? '' : 'hidden'}" data-ref="footer"></div>
        </div>
      </ha-card>`;

    this._root = this.shadowRoot.querySelector('.pc');
    this._r = {};
    this.shadowRoot.querySelectorAll('[data-ref]').forEach((el) => { this._r[el.dataset.ref] = el; });
    this._r.titleText.textContent = c.title ?? '';
    this._r.ctitleText.textContent = c.title ?? '';

    // Visible tiles; the last one spans both columns when the count is odd.
    const visible = TILES.filter((t) => c[`show_${t.key}`]);
    this.shadowRoot.querySelectorAll('.tile').forEach((el) => {
      const idx = visible.findIndex((t) => t.key === el.dataset.tile);
      el.classList.toggle('hidden', idx < 0);
      el.classList.toggle('span', idx === visible.length - 1 && visible.length % 2 === 1);
    });
    this._hasInfo = visible.length > 0;
    this._r.info.classList.toggle('hidden', !this._hasInfo);
    this._r.hist.classList.toggle('hidden', !c.show_history);

    // Interaction
    this._r.title.addEventListener('click', () => this._tap());
    this._r.ctitle.addEventListener('click', () => this._tap());
    this._r.drop.addEventListener('click', () => this._tap());
    this._r.totalBlock.addEventListener('click', () => this._tap());
    this._r.rateBlock.addEventListener('click', () => this._moreInfo(c.rate_entity));
    this._r.peakBlock.addEventListener('click', () => this._moreInfo(c.rate_entity));
    this._r.expected.addEventListener('click', (e) => {
      if (c.forecast_entity) { e.stopPropagation(); this._moreInfo(c.forecast_entity); }
    });
    this.shadowRoot.querySelectorAll('.tile').forEach((el) => {
      const t = TILES.find((x) => x.key === el.dataset.tile);
      el.addEventListener('click', () => this._moreInfo(c[t.entityKey] || c.entity));
    });

    this._layout = null;
    this._ro?.disconnect();
    this._ro = null;
    if (this.isConnected) this._observe();
    this._applyLayout(this.clientWidth || 600, this.clientHeight || 0);
  }

  _observe() {
    this._ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r?.width) this._applyLayout(r.width, r.height);
    });
    this._ro.observe(this);
  }

  _applyLayout(width, height = 0) {
    const c = this._config;
    const compact = c.layout === 'compact'
      || (c.layout !== 'full' && height > 0 && height < COMPACT_MAX_HEIGHT);
    let layout;
    if (compact) layout = width >= 400 ? 'c-wide' : width >= 240 ? 'c-mid' : 'c-small';
    else layout = width < 300 ? 'stack' : width < 440 ? 'tiny' : width < 640 ? 'medium' : 'wide';
    if (layout === this._layout) return;
    this._layout = layout;
    let info = this._hasInfo;
    let hist = c.show_history;
    let cols;
    let rows;
    if (compact) {
      if (layout !== 'c-wide') info = false;
      if (layout === 'c-small') hist = false;
      cols = info ? 'auto minmax(0,1fr) minmax(0,1.1fr)' : 'auto minmax(0,1fr)';
      rows = [info ? 'drop stats info' : 'drop stats'];
      if (hist) rows.push(info ? 'drop hist hist' : 'drop hist');
    } else if (layout === 'wide') {
      if (info) {
        cols = 'minmax(0,.8fr) minmax(0,1fr) minmax(0,1.1fr)';
        rows = ['drop stats info'];
        if (hist) rows.push('drop hist hist');
      } else {
        cols = 'minmax(0,.8fr) minmax(0,1.5fr)';
        rows = ['drop stats'];
        if (hist) rows.push('drop hist');
      }
    } else if (layout === 'medium' || layout === 'tiny') {
      cols = layout === 'tiny' ? 'minmax(0,.75fr) minmax(0,1.25fr)' : 'minmax(0,.9fr) minmax(0,1.1fr)';
      rows = ['drop stats'];
      if (info) rows.push('info info');
      if (hist) rows.push('hist hist');
    } else {
      cols = 'minmax(0,1fr)';
      rows = ['drop', 'stats'];
      if (info) rows.push('info');
      if (hist) rows.push('hist');
    }
    this._root.dataset.layout = layout;
    this._root.classList.toggle('compact', compact);
    this._r.info.classList.toggle('hidden', !info);
    this._r.hist.classList.toggle('hidden', !hist);
    this._r.body.style.gridTemplateColumns = cols;
    this._r.body.style.gridTemplateAreas = rows.map((r) => `"${r}"`).join(' ');
    this._r.svg.setAttribute('viewBox', layout === 'wide' ? VIEWBOX_FULL : VIEWBOX_COMPACT);
    this._r.callout.classList.toggle('hidden', layout !== 'wide');
  }

  _renderTicks(scaleMax, unit) {
    const step = niceStep(scaleMax, 5);
    const minor = step / 5;
    const out = [];
    const decimals = step < 1 ? (String(step).split('.')[1] || '').length : 0;
    const count = Math.round(scaleMax / minor);
    for (let i = 0; i <= count; i++) {
      const v = i * minor;
      if (v > scaleMax + 1e-9) break;
      const isTop = i === count;
      const major = Math.abs(v / step - Math.round(v / step)) < 1e-6 || isTop;
      const y = levelToY(v / scaleMax);
      const ex = edgeX(y);
      const [nx, ny] = edgeNormal(y);
      const a = major ? 20 : 14;
      out.push(`<line class="tick${major ? ' major' : ''}" x1="${(ex + nx * 8).toFixed(1)}" y1="${(y + ny * 8).toFixed(1)}" x2="${(ex + nx * a).toFixed(1)}" y2="${(y + ny * a).toFixed(1)}"/>`);
      if (major) {
        const label = `${Number(v.toFixed(decimals)).toString()}${isTop ? ` ${unit}` : ''}`;
        out.push(`<text class="tick-label" x="${(ex + nx * 28).toFixed(1)}" y="${(y + ny * 28).toFixed(1)}" text-anchor="end" dominant-baseline="middle">${label.replace(/[<>&]/g, '')}</text>`);
      }
    }
    this._r.ticks.innerHTML = out.join('');
  }

  /* ---------- data ---------- */

  _update(force = false) {
    const c = this._config;
    const hass = this._hass;
    if (!c || !hass || !this._r) return;
    for (const id of this._entities()) this._watched[id] = hass.states[id];

    const main = this._state(c.entity);
    const unit = this._unit(c.entity);
    const total = this._value(c.entity);
    const rate = this._value(c.rate_entity);
    const rateUnit = this._unit(c.rate_entity, `${unit}/h`);
    const fMax = this._value(c.forecast_entity);
    const fMin = this._value(c.forecast_min_entity);
    const raining = rate > 0;

    this._root.classList.toggle('raining', raining);
    this._root.classList.toggle('unavailable', total === null);

    // Scale and fill
    const scaleMax = c.max_scale > 0
      ? Number(c.max_scale)
      : niceCeil(Math.max(fMax || 0, total || 0, Number(c.min_scale) || 0, 0.1) * (Number(c.headroom) || 1));
    if (scaleMax !== this._scaleMax || force) {
      this._scaleMax = scaleMax;
      this._renderTicks(scaleMax, unit);
    }
    const frac = total > 0 ? Math.min(1, total / scaleMax) : 0;
    const ly = levelToY(frac);
    this._r.liquid.style.transform = `translate(0px, ${frac > 0 ? ly : G.BOTTOM + 10}px)`;
    const rx = 2 * G.CX - edgeX(Math.min(ly, G.BOTTOM - 4));
    this._r.callout.style.transform = `translate(${rx}px, ${ly}px)`;
    this._r.calloutText.textContent = this._fmt(total, unit);
    this._r.svg.setAttribute('aria-label', `Rain today ${this._fmt(total, unit)} of ${scaleMax} ${unit} scale`);

    // Stats column
    this._r.total.textContent = this._fmt(total, unit);
    if (c.show_expected) {
      const showExp = c.forecast_entity && fMax !== null;
      this._r.expected.classList.toggle('hidden', !showExp);
      if (showExp) {
        const range = fMin !== null && fMin < fMax ? `${this._fmt(fMin)}–${this._fmt(fMax, unit)}` : this._fmt(fMax, unit);
        this._r.expected.textContent = `Expected: ${range}`;
      }
    }
    if (c.show_rate) {
      const hasRate = !!c.rate_entity;
      this._r.rate.textContent = hasRate ? this._fmt(rate, rateUnit) : '—';
      this._r.intensity.textContent = hasRate ? intensity(rate, rateUnit) : '';
      const lastHour = this._stats?.bars?.[11]?.v;
      this._r.lastHour.textContent = lastHour !== undefined ? `${this._fmt(lastHour, unit)} this hr` : '';
    }
    if (c.show_peak) {
      const peak = Math.max(this._stats?.peak ?? -Infinity, rate ?? -Infinity);
      this._r.peak.textContent = Number.isFinite(peak) ? this._fmt(peak, rateUnit) : '—';
    }
    // The last visible block has no divider under it.
    const blocks = [this._r.totalBlock, this._r.rateBlock, this._r.peakBlock].filter((b) => !b.classList.contains('hidden'));
    blocks.forEach((b, i) => b.classList.toggle('last', i === blocks.length - 1));

    // Tiles
    const tileValue = {
      yesterday: () => (c.yesterday_entity ? this._fmt(this._value(c.yesterday_entity), this._unit(c.yesterday_entity))
        : this._fmt(this._stats?.yesterday ?? null, unit)),
      week: () => this._fmt(this._value(c.week_entity), this._unit(c.week_entity)),
      month: () => this._fmt(this._value(c.month_entity), this._unit(c.month_entity)),
      year: () => this._fmt(this._value(c.year_entity), this._unit(c.year_entity)),
      last_rain: () => {
        if (raining) return 'Now';
        if (c.last_rain_entity) {
          const s = this._state(c.last_rain_entity);
          const ts = s ? Date.parse(s.state) : NaN;
          return Number.isFinite(ts) ? relTime(ts) : (s?.state ?? '—');
        }
        if (!this._stats) return '—';
        return this._stats.lastRain ? relTime(this._stats.lastRain) : '> 7d';
      },
      probability: () => {
        const v = this._value(c.probability_entity);
        return v === null ? '—' : `${Math.round(v)}%`;
      },
    };
    for (const t of TILES) if (c[`show_${t.key}`]) this._r[`tile_${t.key}`].textContent = tileValue[t.key]();

    // History bars
    if (c.show_history) {
      const bars = this._stats?.bars || [];
      const max = Math.max(1, ...bars.map((b) => b.v));
      const els = this._r.bars.children;
      for (let i = 0; i < 12; i++) {
        const b = bars[i];
        const pct = b ? Math.min(100, (b.v / max) * 100) : 0;
        els[i].firstElementChild.style.height = `${pct.toFixed(1)}%`;
        if (b) {
          const h = new Date(b.start);
          els[i].title = `${h.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: ${this._fmt(b.v, unit)}`;
        }
      }
      const sum = bars.reduce((a, b) => a + b.v, 0);
      this._r.histSum.textContent = this._stats ? this._fmt(sum, unit) : '';
    }

    // Footer
    if (c.show_footer && main) {
      const ent = hass.entities?.[c.entity];
      const dev = ent?.device_id ? hass.devices?.[ent.device_id] : undefined;
      const name = dev?.name_by_user || dev?.name || main.attributes.friendly_name || c.entity;
      this._r.footer.textContent = `Sensor: ${name} • Updated ${relTime(Date.parse(main.last_updated))}`;
    } else if (c.show_footer) {
      this._r.footer.textContent = `Entity not found: ${c.entity}`;
    }
  }

  async _loadStats(force = false) {
    const c = this._config;
    const hass = this._hass;
    if (!c || !hass?.callWS || !c.entity) return;
    if (this._loading) return;
    if (!force && Date.now() - this._statsAt < STATS_MIN_GAP_MS) return;
    this._loading = true;
    this._statsAt = Date.now();
    try {
      const now = new Date();
      const today = new Date(now);
      today.setHours(0, 0, 0, 0);
      const yday = new Date(today);
      yday.setDate(yday.getDate() - 1);
      const hourStart = new Date(now);
      hourStart.setMinutes(0, 0, 0);
      const h12 = hourStart.getTime() - 11 * 3600e3;
      const d7 = now.getTime() - 7 * 86400e3;

      const q = (ids, start, end, period, types) => hass.callWS({
        type: 'recorder/statistics_during_period',
        statistic_ids: ids,
        start_time: new Date(start).toISOString(),
        ...(end ? { end_time: new Date(end).toISOString() } : {}),
        period,
        types,
      }).catch(() => ({}));

      const [daily, hourly, fine, peak] = await Promise.all([
        q([c.entity], yday, today, 'day', ['change']),
        q([c.entity], d7, null, 'hour', ['change']),
        q([c.entity], h12, null, '5minute', ['change']),
        c.rate_entity ? q([c.rate_entity], today, null, '5minute', ['max']) : Promise.resolve({}),
      ]);

      const yRows = daily?.[c.entity] || [];
      const yesterday = yRows.length ? yRows.reduce((a, r) => a + Math.max(0, r.change || 0), 0) : null;

      const bars = Array.from({ length: 12 }, (_, i) => ({ start: h12 + i * 3600e3, v: 0 }));
      const fineRows = fine?.[c.entity] || [];
      const hourRows = hourly?.[c.entity] || [];
      const bucketRows = fineRows.length ? fineRows : hourRows;
      let lastRain = null;
      for (const r of bucketRows) {
        const s = toMs(r.start);
        const ch = Math.max(0, r.change || 0);
        const idx = Math.floor((s - h12) / 3600e3);
        if (idx >= 0 && idx < 12) bars[idx].v += ch;
      }
      for (const r of [...hourRows, ...fineRows]) {
        if ((r.change || 0) > 0) {
          const e = toMs(r.end) || toMs(r.start);
          if (!lastRain || e > lastRain) lastRain = e;
        }
      }

      const pRows = peak?.[c.rate_entity] || [];
      const peakV = pRows.length ? Math.max(...pRows.map((r) => r.max ?? 0)) : null;

      this._stats = { yesterday, bars, lastRain, peak: peakV };
      this._update();
    } finally {
      this._loading = false;
    }
  }
}

/* ------------------------------------------------------------------ editor */

const LABELS = {
  title: 'Title',
  layout: 'Layout',
  entity: 'Rain today (daily total)',
  rate_entity: 'Rain rate',
  forecast_entity: 'Forecast amount (max)',
  forecast_min_entity: 'Forecast amount (min, optional)',
  min_scale: 'Minimum scale',
  headroom: 'Headroom',
  max_scale: 'Fixed scale (turns dynamic scale off)',
  decimals: 'Decimals',
  accent_color: 'Accent colour',
  tap_action: 'Tap action',
  show_header: 'Header',
  show_expected: 'Expected (forecast)',
  show_rate: 'Current rate',
  show_peak: 'Peak rate',
  show_history: '12h history',
  show_footer: 'Footer',
  yesterday_entity: 'Yesterday sensor (optional)',
  last_rain_entity: 'Last rain sensor (optional)',
};
for (const t of TILES) {
  LABELS[`show_${t.key}`] = t.label;
  LABELS[t.entityKey] = LABELS[t.entityKey] || `${t.label} sensor`;
}

const HELPERS = {
  min_scale: 'The drop never shows less than this',
  headroom: 'Scale = forecast or total × this, rounded up',
  max_scale: 'Leave empty for a scale that follows the forecast',
  yesterday_entity: 'Empty: worked out from recorder statistics',
  last_rain_entity: 'Empty: worked out from recorder statistics',
  accent_color: 'Any CSS colour, e.g. #4fc3f7',
  layout: 'Compact fits a 3-row tile space. Auto goes compact when the card is given a short height.',
};

const sensor = { entity: { domain: 'sensor' } };
const bool = { boolean: {} };

const SCHEMA = [
  { name: 'entity', required: true, selector: sensor },
  {
    type: 'grid', name: '', flatten: true, schema: [
      { name: 'rate_entity', selector: sensor },
      { name: 'title', selector: { text: {} } },
      { name: 'forecast_entity', selector: sensor },
      { name: 'forecast_min_entity', selector: sensor },
    ],
  },
  {
    name: 'layout',
    selector: {
      select: {
        mode: 'dropdown',
        options: [
          { value: 'auto', label: 'Auto' },
          { value: 'compact', label: 'Compact (3 rows)' },
          { value: 'full', label: 'Full' },
        ],
      },
    },
  },
  {
    type: 'expandable', name: '', flatten: true, title: 'Drop scale', icon: 'mdi:water-percent', schema: [
      {
        type: 'grid', name: '', flatten: true, schema: [
          { name: 'min_scale', selector: { number: { min: 0.1, max: 1000, step: 0.1, mode: 'box' } } },
          { name: 'headroom', selector: { number: { min: 1, max: 3, step: 0.05, mode: 'box' } } },
          { name: 'max_scale', selector: { number: { min: 0, max: 1000, step: 0.1, mode: 'box' } } },
          { name: 'decimals', selector: { number: { min: 0, max: 3, step: 1, mode: 'box' } } },
        ],
      },
    ],
  },
  {
    type: 'expandable', name: '', flatten: true, title: 'Additional info', icon: 'mdi:view-grid-outline',
    schema: TILES.map((t) => ({
      type: 'grid', name: '', flatten: true, schema: [
        { name: `show_${t.key}`, selector: bool },
        { name: t.entityKey, selector: sensor },
      ],
    })),
  },
  {
    type: 'expandable', name: '', flatten: true, title: 'Sections', icon: 'mdi:eye-outline', schema: [
      {
        type: 'grid', name: '', flatten: true, schema: [
          { name: 'show_header', selector: bool },
          { name: 'show_expected', selector: bool },
          { name: 'show_rate', selector: bool },
          { name: 'show_peak', selector: bool },
          { name: 'show_history', selector: bool },
          { name: 'show_footer', selector: bool },
        ],
      },
    ],
  },
  {
    type: 'expandable', name: '', flatten: true, title: 'Appearance and actions', icon: 'mdi:palette-outline', schema: [
      { name: 'accent_color', selector: { text: {} } },
      { name: 'tap_action', selector: { ui_action: {} } },
    ],
  },
];

class PrecipitationCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  _render() {
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.computeLabel = (s) => LABELS[s.name] ?? s.title ?? s.name;
      this._form.computeHelper = (s) => HELPERS[s.name];
      this._form.addEventListener('value-changed', (ev) => this._changed(ev));
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = SCHEMA;
    this._form.data = { ...DEFAULTS, ...this._config };
  }

  _changed(ev) {
    ev.stopPropagation();
    const value = { ...ev.detail.value };
    for (const [k, d] of Object.entries(DEFAULTS)) if (value[k] === d) delete value[k];
    for (const k of Object.keys(value)) {
      if (value[k] === '' || value[k] === null || value[k] === undefined) delete value[k];
    }
    if (value.max_scale === 0) delete value.max_scale;
    const { type, ...rest } = value;
    const config = { type: type || this._config.type || `custom:${TAG}`, ...rest };
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }
}

/* ---------------------------------------------------------------- register */

if (!customElements.get(TAG)) customElements.define(TAG, PrecipitationCard);
if (!customElements.get(`${TAG}-editor`)) customElements.define(`${TAG}-editor`, PrecipitationCardEditor);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === TAG)) {
  window.customCards.push({
    type: TAG,
    name: 'Precipitation Card',
    description: 'Rain-drop gauge that fills with today\'s rain, with a forecast-driven scale, rate, history and toggleable info tiles.',
    preview: true,
  });
}

console.info(`%c PRECIPITATION-CARD %c ${VERSION} `, 'color:#fff;background:#0288d1;font-weight:700', 'color:#0288d1;background:#fff');
