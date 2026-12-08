// โหลดและคำนวณข้อมูลจากไฟล์ JSON ที่ pipeline/export_json.py สร้าง

export interface Named { th: string; en: string }
export interface Group extends Named { id: string }
export interface Disease extends Named { id: string; code: string; g: string; defs?: string[]; icd10?: string; org?: string }
export interface Province extends Named { c: string; r: number }

export interface Meta {
  schema: number;
  generated_at: string;
  demo: boolean;
  year: number;
  start: string;
  through: string;
  week1_start: string;
  min_cell: number;
  /** false = ข้อมูลต้นทางไม่ระบุอำเภอ: ไม่มีแผนที่/ตัวกรองรายอำเภอ */
  amp_data?: boolean;
  /** ประเภทวันที่ที่มีข้อมูล: o = วันเริ่มป่วย, t = วันที่รักษา */
  bases: Basis[];
  /** ประชากร (ปี พ.ศ.) สำหรับอัตราป่วยต่อแสน: รายกลุ่มอายุของ TH/จังหวัด และรวมรายอำเภอ */
  pop_year: string;
  pop: Record<string, number[]>;
  pop_amp: Record<string, number[]>;
  ages: string[];
  groups: Group[];
  diseases: Disease[];
  provinces: Province[];
  districts: Record<string, [string, string] | null>;
  has: { areas: string[] };
  /** ลิงก์ไปเว็บนิยามโรค ddscode.pages.dev: รหัส 506 ที่รู้จัก และชื่อนิยามแต่ละรายการ */
  ddscode?: { url: string; pdf?: string; codes: Record<string, [string, string]>; defs: Record<string, [string, string]> };
  /** ลิงก์สนับสนุนทีมสอบสวนโรค (pipeline/lookups/field_guides.json) */
  guides?: Guides | null;
}

export type GuideKind = "guide" | "form" | "lab" | "criteria" | "kb";
export interface GuideLink extends Named { kind: GuideKind; url: string; date?: string }
export interface Guides {
  updated: string;
  general: GuideLink[];
  contacts: (Named & { value: string; href: string })[];
  odpc: { url: string; bkk: string };
  codes: Record<string, { jit?: string; docs: GuideLink[] }>;
}

/** ค่าในรายละเอียด: จำนวน, -1 = "<5", -2 = ซ่อน ; "h" = ซ่อนทั้งชุด */
export type Cells = number[] | "h";
export type Basis = "o" | "t" | "r";
export type Top = [string, number][] | "h";

export interface Doc {
  c: number[];
  d: number[];
  ad: Record<string, Cells>;
  aw: Record<string, Cells>;
  td: Record<string, Top>;
  tw: Record<string, Top>;
  /** ผู้เสียชีวิต แยกกลุ่มอายุ/พื้นที่ (มีเฉพาะเมื่อมีผู้เสียชีวิต) */
  dad?: Record<string, Cells>;
  daw?: Record<string, Cells>;
  dtd?: Record<string, Top>;
  dtw?: Record<string, Top>;
  /** เฉพาะไฟล์จังหวัด: กลุ่มอายุรายวันของแต่ละอำเภอ {อำเภอ: {วัน: [อายุ]}} (ผู้ป่วย / ผู้เสียชีวิต) */
  xa?: Record<string, Record<string, number[]>>;
  xda?: Record<string, Record<string, number[]>>;
  /** เฉพาะไฟล์จังหวัด: ผู้ป่วย/เสียชีวิตรายสัปดาห์ของแต่ละตำบล {สัปดาห์: [[รหัสตำบล, จำนวน]]} */
  tt?: Record<string, [string, number][]>;
  dtt?: Record<string, [string, number][]>;
  /** เฉพาะไฟล์จังหวัด: รายวันของแต่ละตำบล {วัน: [[รหัสตำบล, จำนวน]]} */
  tdt?: Record<string, [string, number][]>;
  dtdt?: Record<string, [string, number][]>;
}

const EMPTY: Doc = { c: [], d: [], ad: {}, aw: {}, td: {}, tw: {} };
const DAY = 86400000;
const cache = new Map<string, Promise<Doc>>();
const SAFE = /^[A-Za-z0-9_-]+$/;

/** โฟลเดอร์ข้อมูล: data/ (ปกปิดค่าน้อย เปิดสาธารณะ) หรือ data-full/ (ข้อมูลครบ เฉพาะผู้ที่เข้าสู่ระบบ) */
let base = "data/";
export function setDataBase(b: "data/" | "data-full/") {
  base = b;
}
export async function loadMeta(): Promise<Meta> {
  const r = await fetch(`${base}meta.json`, { cache: "no-cache" });
  if (!r.ok) throw new Error(`meta ${r.status}`);
  const m = (await r.json()) as Meta;
  if (m.schema !== 2) throw new Error("unsupported data schema");
  return m;
}

export function loadDoc(meta: Meta, basis: Basis, scope: string, area: string): Promise<Doc> {
  if (!SAFE.test(basis) || !SAFE.test(scope) || !SAFE.test(area)) return Promise.resolve(EMPTY);
  const key = `${basis}/${scope}/${area}`;
  let p = cache.get(key);
  if (!p) {
    const v = encodeURIComponent(meta.generated_at);
    p = fetch(`${base}s/${key}.json?v=${v}`).then(async (r) => {
      if (r.status === 404) return EMPTY;              // ไม่มีผู้ป่วยเลยในโรค/จังหวัดนี้
      if (r.status === 401) location.reload();         // session หมดอายุ: โหลดใหม่เป็นข้อมูลสาธารณะ
      if (!r.ok) throw new Error(`${key} ${r.status}`);
      // กันกรณีเซิร์ฟเวอร์ตอบหน้า HTML แทน 404
      if (!(r.headers.get("content-type") || "").includes("json")) return EMPTY;
      return (await r.json()) as Doc;
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** นิยามโรค (คัดลอกจาก ddscode.pages.dev โดย pipeline/sync_ddscode.py) */
export interface Definition {
  group: string; nameTh: string; nameEn: string; icd10: string;
  bookPage: string; pdfPage: string; invBookPage: string; invPdfPage: string;
  content: string; codes: string[];
}
const defCache = new Map<string, Promise<Definition>>();
export function loadDef(meta: Meta, id: string): Promise<Definition> {
  if (!SAFE.test(id)) return Promise.reject(new Error("bad id"));
  let p = defCache.get(id);
  if (!p) {
    p = fetch(`data/defs/${id}.json?v=${encodeURIComponent(meta.generated_at)}`).then((r) => {
      if (!r.ok || !(r.headers.get("content-type") || "").includes("json")) throw new Error(`def ${id} ${r.status}`);
      return r.json() as Promise<Definition>;
    });
    p.catch(() => defCache.delete(id));
    defCache.set(id, p);
  }
  return p;
}

// ---------------------------------------------------------------- วันที่ / สัปดาห์
export const parseISO = (s: string) => new Date(s + "T00:00:00Z");
export const iso = (d: Date) => d.toISOString().slice(0, 10);

export class Calendar {
  start: Date;
  w1: Date;
  lastIdx: number;
  constructor(meta: Meta) {
    this.start = parseISO(meta.start);
    this.w1 = parseISO(meta.week1_start);
    this.lastIdx = Math.round((parseISO(meta.through).getTime() - this.start.getTime()) / DAY);
  }
  dayDate(i: number) { return new Date(this.start.getTime() + i * DAY); }
  dayIdx(d: Date) { return Math.round((d.getTime() - this.start.getTime()) / DAY); }
  weekOf(i: number) { return Math.floor((i + (this.start.getTime() - this.w1.getTime()) / DAY) / 7) + 1; }
  weekStart(w: number) { return new Date(this.w1.getTime() + (w - 1) * 7 * DAY); }
  weekEnd(w: number) { return new Date(this.w1.getTime() + ((w - 1) * 7 + 6) * DAY); }
  /** ช่วง index วันของสัปดาห์ (ตัดให้อยู่ในข้อมูล) */
  weekDays(w: number): [number, number] {
    const a = Math.max(0, this.dayIdx(this.weekStart(w)));
    const b = Math.min(this.lastIdx, this.dayIdx(this.weekEnd(w)));
    return [a, b];
  }
  get lastWeek() { return this.weekOf(this.lastIdx); }
  /** สัปดาห์ล่าสุดที่ข้อมูลครบ 7 วัน (วันเสาร์อยู่ในข้อมูลแล้ว) */
  get lastFullWeek() {
    const w = this.lastWeek;
    return this.dayIdx(this.weekEnd(w)) <= this.lastIdx ? w : Math.max(1, w - 1);
  }
}

// ---------------------------------------------------------------- สรุปตัวเลข
const sum = (a: number[], from: number, to: number) => {
  let s = 0;
  for (let i = Math.max(0, from); i <= to && i < a.length; i++) s += a[i] || 0;
  return s;
};

export interface Period {
  kind: "day" | "week";
  key: number;          // index วัน หรือ เลขสัปดาห์
  from: number;         // index วันแรก
  to: number;           // index วันสุดท้าย
  prev: [number, number] | null;
}

export function dayPeriod(i: number): Period {
  return { kind: "day", key: i, from: i, to: i, prev: i > 0 ? [i - 1, i - 1] : null };
}

export function weekPeriod(cal: Calendar, w: number): Period {
  const [a, b] = cal.weekDays(w);
  return { kind: "week", key: w, from: a, to: b, prev: w > 1 ? cal.weekDays(w - 1) : null };
}

export interface Summary {
  newCases: number;
  prevCases: number | null;
  totalCases: number;
  newDeaths: number;
  prevDeaths: number | null;
  totalDeaths: number;
  ages: Cells | null;
  top: Top | null;
  dAges: Cells | null;
  dTop: Top | null;
}

export function summarize(doc: Doc, p: Period): Summary {
  const k = String(p.key);
  return {
    newCases: sum(doc.c, p.from, p.to),
    prevCases: p.prev ? sum(doc.c, p.prev[0], p.prev[1]) : null,
    totalCases: sum(doc.c, 0, p.to),
    newDeaths: sum(doc.d, p.from, p.to),
    prevDeaths: p.prev ? sum(doc.d, p.prev[0], p.prev[1]) : null,
    totalDeaths: sum(doc.d, 0, p.to),
    ages: (p.kind === "day" ? doc.ad[k] : doc.aw[k]) ?? null,
    top: (p.kind === "day" ? doc.td[k] : doc.tw[k]) ?? null,
    dAges: (p.kind === "day" ? doc.dad?.[k] : doc.daw?.[k]) ?? null,
    dTop: (p.kind === "day" ? doc.dtd?.[k] : doc.dtw?.[k]) ?? null,
  };
}

export interface WeekPoint { w: number; n: number; from: Date; to: Date; partial: boolean }

/**
 * ข้อมูลระดับอำเภอ สร้างจากไฟล์จังหวัด: ยอดรายวันจาก td/dtd, กลุ่มอายุจาก xa/xda
 * td/tw (อันดับพื้นที่) = ตำบลในอำเภอนั้น (จาก tdt/tt)
 */
export function districtDoc(prov: Doc, amp: string, cal: Calendar): Doc {
  const n = cal.lastIdx + 1;
  const series = (lists: Record<string, Top> | undefined) => {
    const out = new Array<number>(n).fill(0);
    for (const [k, list] of Object.entries(lists ?? {})) {
      if (!Array.isArray(list)) continue;
      const hit = list.find(([c]) => c === amp);
      if (hit && hit[1] > 0) out[+k] = hit[1];
    }
    return out;
  };
  const ages = (x: Record<string, number[]> | undefined) => {
    const day: Record<string, Cells> = {};
    const week: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(x ?? {})) {
      day[k] = v;
      const w = String(cal.weekOf(+k));
      const acc = (week[w] ??= new Array<number>(v.length).fill(0));
      v.forEach((y, i) => (acc[i] += y));
    }
    return [day, week as Record<string, Cells>] as const;
  };
  // อันดับพื้นที่ย่อย = ตำบลในอำเภอ
  const sub = (x: Record<string, [string, number][]> | undefined) => {
    const out: Record<string, Top> = {};
    for (const [k, list] of Object.entries(x ?? {})) {
      const l = list.filter(([c]) => c.startsWith(amp));
      if (l.length) out[k] = l;
    }
    return out;
  };
  const [ad, aw] = ages(prov.xa?.[amp]);
  const [dad, daw] = ages(prov.xda?.[amp]);
  return {
    c: series(prov.td), d: series(prov.dtd), ad, aw, td: sub(prov.tdt), tw: sub(prov.tt),
    dad, daw, dtd: sub(prov.dtdt), dtw: sub(prov.dtt),
  };
}

export function weeklySeries(doc: Doc, cal: Calendar, key: "c" | "d" = "c"): WeekPoint[] {
  const out: WeekPoint[] = [];
  for (let w = 1; w <= cal.lastWeek; w++) {
    const [a, b] = cal.weekDays(w);
    out.push({
      w,
      n: sum(doc[key], a, b),
      from: cal.weekStart(w),
      to: cal.weekEnd(w),
      partial: cal.dayIdx(cal.weekEnd(w)) > cal.lastIdx,
    });
  }
  return out;
}
