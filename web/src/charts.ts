// กราฟแท่งแนวนอน (HTML) และกราฟเส้นรายสัปดาห์ (SVG) — สร้างด้วย DOM API ทั้งหมด ไม่ใช้ innerHTML กับข้อมูล
import { fmtNum, fmtRange, t } from "./i18n";
import type { WeekPoint } from "./data";

const SVG = "http://www.w3.org/2000/svg";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

// ---------------------------------------------------------------- tooltip
let tip: HTMLDivElement | null = null;
function tooltip() {
  if (!tip) {
    tip = el("div", "tooltip");
    tip.setAttribute("role", "status");
    document.body.appendChild(tip);
  }
  return tip;
}
export function showTip(x: number, y: number, title: string, value: string) {
  const tp = tooltip();
  tp.replaceChildren(el("div", "tooltip-title", title), el("div", "tooltip-value", value));
  tp.classList.add("on");
  const r = tp.getBoundingClientRect();
  let left = x + 14;
  if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
  let top = y - r.height - 10;
  if (top < 8) top = y + 16;
  tp.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}
export function hideTip() {
  tip?.classList.remove("on");
}

// ---------------------------------------------------------------- bar chart
export interface BarRow { label: string; value: number; /** เน้นแถวนี้ (พื้นที่ที่เลือก) */ hl?: boolean }

/** value: จำนวน, -1 = "<5", -2 = ซ่อน */
export function barValueText(v: number) {
  return v === -1 ? t("lt5") : v === -2 ? t("hidden") : fmtNum(v);
}

export function renderBars(host: HTMLElement, rows: BarRow[], caption: string, fmt: (v: number) => string = barValueText) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const list = el("div", "bars");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", caption);
  for (const r of rows) {
    const row = el("div", r.hl ? "bar-row hl" : "bar-row");
    row.setAttribute("role", "listitem");
    const label = el("div", "bar-label", r.label);
    label.title = r.label;
    const track = el("div", "bar-track");
    const bar = el("div", "bar");
    if (r.value === -1) {
      bar.classList.add("bar-small");
      bar.style.width = `${Math.max(1.2, (2.5 / max) * 100)}%`;
    } else if (r.value > 0) {
      bar.style.width = `${(r.value / max) * 100}%`;
    } else {
      bar.classList.add("bar-none");
    }
    const val = el("div", r.value < 0 ? "bar-value muted" : "bar-value", r.value === 0 ? "0" : fmt(r.value));
    track.append(bar, val);
    row.append(label, track);
    row.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY, r.label, fmt(r.value)));
    row.addEventListener("pointerleave", hideTip);
    list.appendChild(row);
  }
  host.replaceChildren(list);
}

export function renderNote(host: HTMLElement, text: string) {
  host.replaceChildren(el("p", "chart-note", text));
}

// ---------------------------------------------------------------- weekly line chart
/** ขั้นแกน y แบบตัวเลขกลม (1, 2, 2.5, 5 × 10^k) ประมาณ 3–4 เส้น */
function niceStep(max: number, integer: boolean) {
  const raw = Math.max(integer ? 1 : 0.01, max / 3.5);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return integer ? Math.max(1, m * p) : +(m * p).toPrecision(3);
  return 10 * p;
}
function compact(v: number) {
  if (v >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${+(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}K`;
  return String(+v.toPrecision(3));
}

export interface LineOpts {
  /** รูปแบบตัวเลข (จำนวน หรือ อัตรา) และหน่วยใน tooltip */
  fmt?: (v: number) => string;
  unit?: string;
  integer?: boolean;
  /** false = วาดใหม่เพราะขนาดจอเปลี่ยน ไม่ต้องเล่น animation วาดเส้น */
  animate?: boolean;
  selected: number | null;
  onPick?: (w: number) => void;
  caption: string;
}

export function renderWeekly(host: HTMLElement, pts: WeekPoint[], o: LineOpts) {
  const W = Math.max(280, host.clientWidth);
  const H = Math.max(180, host.clientHeight || 220);
  const m = { l: 46, r: 56, t: 18, b: 28 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": o.caption, class: o.animate === false ? "line-svg no-anim" : "line-svg" });
  if (!pts.length) {
    host.replaceChildren(svg);
    return;
  }
  const fmt = o.fmt ?? fmtNum;
  const unit = o.unit ?? t("cases");
  const step = niceStep(Math.max(...pts.map((p) => p.n)), o.integer ?? true);
  const ticks = Math.max(1, Math.ceil(Math.max(...pts.map((p) => p.n)) / step));
  const ymax = step * ticks;
  const n = pts.length;
  const x = (i: number) => m.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => m.t + ih - (v / ymax) * ih;

  // grid + y labels
  const g = s("g", { class: "gridlines" }, svg);
  for (let k = 0; k <= ticks; k++) {
    const v = step * k;
    s("line", { x1: m.l, x2: W - m.r + 8, y1: y(v), y2: y(v), class: k === 0 ? "axis" : "gridline" }, g);
    const tx = s("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end", class: "tick" }, g);
    tx.textContent = compact(+v.toPrecision(6));
  }
  // x labels: เลือกระยะห่างตามความกว้าง
  const every = Math.max(1, Math.ceil(n / Math.max(4, Math.floor(iw / 46))));
  pts.forEach((p, i) => {
    if ((p.w - 1) % every !== 0) return;
    const tx = s("text", { x: x(i), y: H - 8, "text-anchor": "middle", class: "tick" }, g);
    tx.textContent = `${t("wkAxis")}${p.w}`;
  });

  // ส่วนที่ข้อมูลครบ = เส้นทึบ ; สัปดาห์ที่ยังไม่ครบ = เส้นประ
  const firstPartial = pts.findIndex((p) => p.partial);
  const solidEnd = firstPartial === -1 ? n - 1 : firstPartial - 1;
  const path = (a: number, b: number) =>
    pts.slice(a, b + 1).map((p, k) => `${k ? "L" : "M"}${x(a + k).toFixed(1)},${y(p.n).toFixed(1)}`).join("");

  if (solidEnd >= 0) {
    const area = `${path(0, solidEnd)}L${x(solidEnd).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z`;
    s("path", { d: area, class: "line-area" }, svg);
    // pathLength=1 ให้ CSS วาดเส้นได้ทุกความยาว (animation วาดเส้น)
    s("path", { d: path(0, solidEnd), class: "line", pathLength: 1 }, svg);
  }
  if (firstPartial !== -1) {
    s("path", { d: path(Math.max(0, firstPartial - 1), n - 1), class: "line-partial" }, svg);
  }

  // ป้ายตัวเลขเฉพาะจุดสำคัญ: สัปดาห์ล่าสุดที่ครบ และสัปดาห์ที่ยังไม่ครบ
  const label = (i: number, cls: string, below: boolean) => {
    const p = pts[i];
    s("circle", { cx: x(i), cy: y(p.n), r: 4, class: `dot ${cls}` }, svg);
    const ly = Math.min(m.t + ih - 6, y(p.n) + (below ? 16 : -8));
    const tx = s("text", { x: x(i) + 7, y: Math.max(m.t + 4, ly), class: `point-label ${cls}` }, svg);
    tx.textContent = fmt(p.n);
  };
  if (solidEnd >= 0) label(solidEnd, "", false);
  if (firstPartial !== -1) {
    label(n - 1, "partial", y(pts[n - 1].n) < m.t + 20);
  }

  // สัปดาห์ที่เลือก
  if (o.selected != null) {
    const i = pts.findIndex((p) => p.w === o.selected);
    if (i >= 0) {
      s("line", { x1: x(i), x2: x(i), y1: m.t, y2: m.t + ih, class: "sel-line" }, svg);
      s("circle", { cx: x(i), cy: y(pts[i].n), r: 5.5, class: "sel-dot" }, svg);
    }
  }

  // hover layer: crosshair + tooltip
  // ชั้นสำหรับเมาส์ไม่ต้องอยู่ในรูปที่ดาวน์โหลด (no-export)
  const cross = s("line", { x1: 0, x2: 0, y1: m.t, y2: m.t + ih, class: "crosshair no-export" }, svg);
  const hdot = s("circle", { cx: 0, cy: 0, r: 4.5, class: "hover-dot no-export" }, svg);
  const hit = s("rect", { x: m.l - 10, y: 0, width: iw + 20, height: H, class: "hit no-export", fill: "transparent" }, svg);
  const pick = (ev: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / iw) * (n - 1))));
  };
  hit.addEventListener("pointermove", (ev) => {
    const i = pick(ev);
    const p = pts[i];
    cross.setAttribute("x1", String(x(i)));
    cross.setAttribute("x2", String(x(i)));
    hdot.setAttribute("cx", String(x(i)));
    hdot.setAttribute("cy", String(y(p.n)));
    svg.classList.add("hovering");
    const title = `${t("wk")} ${p.w} · ${fmtRange(p.from, p.to)}`;
    showTip(ev.clientX, ev.clientY, title, `${fmt(p.n)} ${unit}${p.partial ? ` · ${t("prelim")}` : ""}`);
  });
  hit.addEventListener("pointerleave", () => {
    svg.classList.remove("hovering");
    hideTip();
  });
  if (o.onPick) {
    hit.classList.add("clickable");
    hit.addEventListener("click", (ev) => o.onPick!(pts[pick(ev as PointerEvent)].w));
  }
  host.replaceChildren(svg);
}

/** ตารางสำหรับโปรแกรมอ่านหน้าจอ (แสดงเมื่อกดปุ่มตาราง) */
export function renderTable(host: HTMLElement, head: string[], rows: (string | number)[][], fmt: (v: number) => string = barValueText) {
  const table = el("table", "data-table");
  const thead = el("thead");
  const tr = el("tr");
  head.forEach((h) => tr.appendChild(el("th", undefined, h)));
  thead.appendChild(tr);
  const tbody = el("tbody");
  for (const r of rows) {
    const row = el("tr");
    r.forEach((c, i) => row.appendChild(el(i ? "td" : "th", undefined, typeof c === "number" ? fmt(c) : c)));
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  host.replaceChildren(table);
}

// ---------------------------------------------------------------- กราฟแท่งเล็กในการ์ดผู้ป่วยรายใหม่
export interface SparkPt { label: string; v: number; sel: boolean; partial?: boolean }

export function renderSpark(host: HTMLElement, pts: SparkPt[], caption: string) {
  const max = Math.max(1, ...pts.map((p) => p.v));
  const wrap = el("div", "spark-cols");
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label", `${caption}: ${pts.map((p) => `${p.label} ${fmtNum(p.v)}`).join(", ")}`);
  for (const p of pts) {
    const col = el("div", "spark-col" + (p.sel ? " sel" : "") + (p.partial ? " partial" : ""));
    const bar = el("div", "spark-bar");
    bar.style.height = p.v > 0 ? `${Math.max(4, (p.v / max) * 100)}%` : "0";
    col.appendChild(bar);
    col.addEventListener("pointermove", (e) =>
      showTip(e.clientX, e.clientY, p.label, `${fmtNum(p.v)} ${t("cases")}${p.partial ? ` · ${t("prelim")}` : ""}`));
    col.addEventListener("pointerleave", hideTip);
    wrap.appendChild(col);
  }
  host.replaceChildren(wrap);
}

// ---------------------------------------------------------------- เส้นผู้ป่วยสะสม
export function renderCum(host: HTMLElement, pts: { label: string; v: number }[], caption: string) {
  const W = Math.max(160, host.clientWidth);
  const H = Math.max(54, host.clientHeight);
  const pad = 5;
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": caption, class: "cum-svg" });
  if (pts.length) {
    const max = Math.max(1, pts[pts.length - 1].v);
    const n = pts.length;
    const x = (i: number) => pad + (n === 1 ? (W - 2 * pad) : (i / (n - 1)) * (W - 2 * pad));
    const y = (v: number) => H - pad - (v / max) * (H - 2 * pad);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const css = getComputedStyle(host);
    const c = css.getPropertyValue("--line-c").trim() || "#5a7fb8";
    const soft = css.getPropertyValue("--bar-soft").trim() || "rgba(63,109,179,.16)";
    s("path", { d: `${line}L${x(n - 1).toFixed(1)},${H - pad}L${x(0).toFixed(1)},${H - pad}Z`, fill: soft, stroke: "none" }, svg);
    s("path", { d: line, fill: "none", stroke: c, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    s("circle", { cx: x(n - 1), cy: y(pts[n - 1].v), r: 4, fill: c, stroke: css.getPropertyValue("--card").trim() || "#fff", "stroke-width": 2 }, svg);
    const hit = s("rect", { x: 0, y: 0, width: W, height: H, fill: "transparent", class: "no-export" }, svg);
    hit.addEventListener("pointermove", (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(n - 1, Math.round((((ev.clientX - r.left) / r.width) * W - pad) / (W - 2 * pad) * (n - 1))));
      showTip(ev.clientX, ev.clientY, pts[i].label, `${fmtNum(pts[i].v)} ${t("cases")}`);
    });
    hit.addEventListener("pointerleave", hideTip);
  }
  host.replaceChildren(svg);
}

// ---------------------------------------------------------------- แผนที่รายจังหวัด
/** w/h = ขนาดภาพ (แผนที่ประเทศ) ; ไม่มี = คำนวณกรอบจากเส้นขอบเอง (แผนที่จังหวัด) */
export interface MapGeo { w?: number; h?: number; p: { c: string; d: string }[] }
/** แผนที่รายอำเภอ/ตำบลของจังหวัด (assets/map/<จว>.json) */
export interface ProvGeo { a: { c: string; d: string }[]; t: { c: string; a: string; d: string }[]; n: Record<string, [string, string]> }
const provGeo = new Map<string, Promise<ProvGeo>>();
export function loadProvGeo(pc: string): Promise<ProvGeo> {
  if (!/^\d{2}$/.test(pc)) return Promise.reject(new Error("bad province"));
  let p = provGeo.get(pc);
  if (!p) {
    p = fetch(`assets/map/${pc}.json`).then((r) => {
      if (!r.ok) throw new Error(`map ${pc} ${r.status}`);
      return r.json() as Promise<ProvGeo>;
    });
    p.catch(() => provGeo.delete(pc));
    provGeo.set(pc, p);
  }
  return p;
}
/** กรอบภาพจากพิกัดใน path (คำนวณครั้งเดียวต่อชุด) */
const boxCache = new WeakMap<object, string>();
function viewBoxOf(geo: MapGeo) {
  if (geo.w && geo.h) return `0 0 ${geo.w} ${geo.h}`;
  let vb = boxCache.get(geo.p);
  if (!vb) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of geo.p) {
      for (const m of p.d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)) {
        const x = +m[1], y = +m[2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    const pad = Math.max(x1 - x0, y1 - y0) * 0.03;
    vb = `${(x0 - pad).toFixed(2)} ${(y0 - pad).toFixed(2)} ${(x1 - x0 + 2 * pad).toFixed(2)} ${(y1 - y0 + 2 * pad).toFixed(2)}`;
    boxCache.set(geo.p, vb);
  }
  return vb;
}
let geoP: Promise<MapGeo> | null = null;
export function loadGeo(): Promise<MapGeo> {
  if (!geoP) {
    geoP = fetch("assets/th-map.json").then((r) => {
      if (!r.ok) throw new Error(`map ${r.status}`);
      return r.json() as Promise<MapGeo>;
    });
    geoP.catch(() => (geoP = null));
  }
  return geoP;
}

/** ตัวเลขกลมที่น้อยที่สุดที่ >= v (… 1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10, 15 …) */
function niceUp(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]) if (m * p >= v - 1e-9) return +(m * p).toPrecision(3);
  return 10 * p;
}

export interface MapOpts {
  selected: string;
  /** จังหวัดที่อยู่ในขอบเขต (เช่น เขตสุขภาพที่เลือก) จังหวัดอื่นแสดงจางลง */
  focus?: string[];
  nameOf: (c: string) => string;
  /** คลิกพื้นที่เพื่อกรอง (ไม่มี = แผนที่ระดับล่างสุด คลิกไม่ได้) */
  onPick?: (c: string) => void;
  caption: string;
  /** > 1 = ข้อมูลปกปิดค่าน้อย (มีช่อง "<5") */
  minCell: number;
  /** true = ค่าเป็นจำนวนเต็ม (ราย) ; false = อัตรา */
  integer: boolean;
  fmt: (v: number) => string;
  unit: string;
}

/** values: {รหัสจังหวัด: จำนวน (-1 = <5, -2 = ไม่แสดง)} ; "h" = ซ่อนทั้งหมด */
export function renderMap(host: HTMLElement, legend: HTMLElement, geo: MapGeo, values: Record<string, number> | "h", o: MapOpts) {
  const css = getComputedStyle(host);
  const v = (n: string, fb: string) => css.getPropertyValue(n).trim() || fb;
  const zero = v("--m-zero", "#eef0f4");
  const lowC = v("--m-low", "#dfe7f5");
  const ramp = [v("--m1", "#b3c8ea"), v("--m2", "#7b9fd8"), v("--m3", "#4572bd"), v("--m4", "#1d4691")];
  const stroke = v("--card", "#fff");
  const ink = v("--ink", "#142347");

  const hiddenAll = values === "h";
  const vals = hiddenAll ? {} : values;
  const low = o.minCell > 1;
  const floor = low ? o.minCell : 0;
  const real = Object.values(vals).filter((x) => x > 0 && x >= floor).sort((a, b) => a - b);
  // ช่วงสีตามควอร์ไทล์ ปัดเป็นตัวเลขกลม
  const breaks: number[] = [];
  for (const f of [0.25, 0.5, 0.75]) {
    if (!real.length) break;
    // จำนวนเต็ม: จุดแบ่งแรกต้องมากกว่าค่าต่ำสุด (1) ไม่ให้ช่วงสีซ้ำกัน เช่น "1" กับ "1"
    const prev = breaks[breaks.length - 1] ?? (o.integer ? Math.max(1, floor) : 0);
    const q = real[Math.floor(f * (real.length - 1))];
    let b = niceUp(Math.max(q, prev * 1.0001 || q));
    if (o.integer) b = Math.max(Math.ceil(b), prev + 1);
    if (b > prev && b < real[real.length - 1]) breaks.push(b);
  }
  const nb = real.length ? breaks.length + 1 : 0;
  const colorOf = (bin: number) => ramp[nb <= 1 ? 2 : Math.round((bin * 3) / (nb - 1))];
  const binOf = (x: number) => breaks.filter((b) => x >= b).length;
  const fillOf = (c: string) => {
    if (hiddenAll) return lowC;
    const x = vals[c] ?? 0;
    if (x === 0) return zero;
    if (x < 0) return lowC;
    return colorOf(binOf(x));
  };
  const valText = (c: string) => {
    if (hiddenAll) return t("hidden");
    const x = vals[c] ?? 0;
    return x === 0 ? t("zeroCases") : x < 0 ? barValueText(x) : `${o.fmt(x)} ${o.unit}`;
  };

  const svg = s("svg", { viewBox: viewBoxOf(geo), role: "img", "aria-label": o.caption, class: "map-svg" });
  let selPath: SVGPathElement | null = null;
  for (const p of geo.p) {
    // เส้นขอบหนาคงที่บนจอ (non-scaling) แผนที่ตำบลที่ซูมมากจะไม่ถูกเส้นขอบกลบ
    const path = s("path", { d: p.d, fill: fillOf(p.c), stroke, "stroke-width": 0.8, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke", class: "prov" }, svg);
    if (o.focus && !o.focus.includes(p.c)) path.setAttribute("fill-opacity", "0.25");
    if (p.c === o.selected) selPath = path;
    path.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY, o.nameOf(p.c), valText(p.c)));
    path.addEventListener("pointerleave", hideTip);
    if (o.onPick) path.addEventListener("click", () => o.onPick!(p.c));
    else path.classList.add("static");
  }
  if (selPath) {
    // จังหวัดที่เลือก: ขอบเข้มวาดทับด้านบน
    const ring = s("path", { d: selPath.getAttribute("d")!, fill: "none", stroke: ink, "stroke-width": 2.5, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke", class: "prov-sel" }, svg);
    ring.style.pointerEvents = "none";
  }
  host.replaceChildren(svg);

  // คำอธิบายสี
  const items: [string, string][] = [[zero, "0"]];
  if (low) items.push([lowC, `<${o.minCell}`]);
  for (let i = 0; i < nb; i++) {
    const lo = i === 0 ? (o.integer ? Math.max(1, floor) : real[0]) : breaks[i - 1];
    const hi = i < breaks.length ? (o.integer ? breaks[i] - 1 : breaks[i]) : real[real.length - 1];
    items.push([colorOf(i), lo >= hi ? o.fmt(lo) : `${o.fmt(lo)}–${o.fmt(hi)}`]);
  }
  legend.replaceChildren(
    ...items.map(([c, l]) => {
      const it = el("span", "ml-item");
      const sw = el("span", "ml-sw");
      sw.style.background = c;
      it.append(sw, el("span", undefined, l));
      return it;
    }),
  );
}

// ---------------------------------------------------------------- เส้นโค้งการระบาด (แท่งรายวัน)
export interface DayPoint { i: number; date: Date; n: number; sel: boolean }
export interface DailyOpts {
  fmt?: (v: number) => string;
  unit?: string;
  integer?: boolean;
  animate?: boolean;
  caption: string;
  /** วันที่แสดงเป็นป้ายแกน x */
  dateLabel: (d: Date) => string;
  tipTitle: (d: Date) => string;
  onPick?: (i: number) => void;
}

/** แท่งรายวัน 1 แท่ง = 1 วัน ; แท่งของช่วงที่เลือกเป็นสีเข้ม ; ป้ายแกน x ทุก 7 วัน */
export function renderDaily(host: HTMLElement, pts: DayPoint[], o: DailyOpts) {
  const W = Math.max(280, host.clientWidth);
  const H = Math.max(180, host.clientHeight || 220);
  const m = { l: 46, r: 12, t: 18, b: 28 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const svg = s("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": o.caption, class: o.animate === false ? "line-svg day-svg no-anim" : "line-svg day-svg" });
  if (!pts.length) {
    host.replaceChildren(svg);
    return;
  }
  const fmt = o.fmt ?? fmtNum;
  const unit = o.unit ?? t("cases");
  const top = Math.max(...pts.map((p) => p.n));
  const step = niceStep(top, o.integer ?? true);
  const ticks = Math.max(1, Math.ceil(top / step));
  const ymax = step * ticks;
  const n = pts.length;
  const slot = iw / n;
  const gap = slot > 6 ? 2 : slot > 3 ? 1 : 0;
  const bw = Math.max(1, slot - gap);
  const y = (v: number) => m.t + ih - (v / ymax) * ih;

  const g = s("g", { class: "gridlines" }, svg);
  for (let k = 0; k <= ticks; k++) {
    const v = step * k;
    s("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: k === 0 ? "axis" : "gridline" }, g);
    const tx = s("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end", class: "tick" }, g);
    tx.textContent = compact(+v.toPrecision(6));
  }
  // ป้ายวันที่: ทุก 7 วัน นับถอยจากวันสุดท้าย (วันล่าสุดมีป้ายเสมอ)
  const every = Math.max(7, Math.ceil(n / Math.max(3, Math.floor(iw / 64)) / 7) * 7);
  pts.forEach((p, k) => {
    if ((n - 1 - k) % every !== 0) return;
    const tx = s("text", { x: m.l + slot * (k + 0.5), y: H - 8, "text-anchor": "middle", class: "tick" }, g);
    tx.textContent = o.dateLabel(p.date);
  });

  const bars = s("g", { class: "day-bars" }, svg);
  pts.forEach((p, k) => {
    if (p.n <= 0) return;
    const h = Math.max(1, y(0) - y(p.n));
    const r = Math.min(3, bw / 2, h);
    const x0 = m.l + slot * k + gap / 2;
    const y0 = y(0) - h;
    // มุมบนมน ฐานเรียบ (ติดแกน)
    const d = `M${x0},${y(0)}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${y(0)}Z`;
    s("path", { d, class: p.sel ? "day-bar sel" : "day-bar" }, bars);
  });

  // ป้ายตัวเลขเฉพาะวันที่เลือก (วันเดียว) หรือค่าสูงสุด
  const selIdx = pts.filter((p) => p.sel);
  const lab = selIdx.length === 1 ? pts.indexOf(selIdx[0]) : pts.findIndex((p) => p.n === top);
  if (lab >= 0 && pts[lab].n > 0) {
    const tx = s("text", { x: m.l + slot * (lab + 0.5), y: Math.max(m.t + 4, y(pts[lab].n) - 6), "text-anchor": "middle", class: "point-label" }, svg);
    tx.textContent = fmt(pts[lab].n);
  }

  // hover: แถบไฮไลต์ + tooltip ; คลิกเลือกวัน
  const hl = s("rect", { x: 0, y: m.t, width: slot, height: ih, class: "day-hover no-export" }, svg);
  const hit = s("rect", { x: m.l, y: 0, width: iw, height: H, class: "hit no-export", fill: "transparent" }, svg);
  const pick = (ev: PointerEvent | MouseEvent) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(n - 1, Math.floor((px - m.l) / slot)));
  };
  hit.addEventListener("pointermove", (ev) => {
    const k = pick(ev);
    hl.setAttribute("x", String(m.l + slot * k));
    svg.classList.add("hovering");
    showTip(ev.clientX, ev.clientY, o.tipTitle(pts[k].date), `${fmt(pts[k].n)} ${unit}`);
  });
  hit.addEventListener("pointerleave", () => {
    svg.classList.remove("hovering");
    hideTip();
  });
  if (o.onPick) {
    hit.classList.add("clickable");
    hit.addEventListener("click", (ev) => o.onPick!(pts[pick(ev)].i));
  }
  host.replaceChildren(svg);
}
