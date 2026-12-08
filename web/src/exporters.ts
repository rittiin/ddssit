// ส่งออกรายงาน: Excel (.xlsx เขียนเองไม่ใช้ไลบรารี), รูปภาพ PNG, PDF (พิมพ์จากเบราว์เซอร์)

export type Cell = string | number;
export interface Sheet { name: string; rows: Cell[][] }

// ---------------------------------------------------------------- ZIP (store, ไม่บีบอัด)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: { name: string; data: string | Uint8Array }[], type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true);          // UTF-8 names
    lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, csize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type });
}

// ---------------------------------------------------------------- XLSX
export const xml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
    // ตัดอักขระควบคุมที่ XML ไม่รองรับ
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

function colName(i: number) {
  let s = "";
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function sheetXml(rows: Cell[][]) {
  const widths = rows.reduce<number[]>((w, r) => {
    r.forEach((c, i) => (w[i] = Math.min(60, Math.max(w[i] || 8, String(c).length + 2))));
    return w;
  }, []);
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
  const body = rows
    .map((r, ri) => {
      const cells = r
        .map((c, ci) => {
          const ref = `${colName(ci)}${ri + 1}`;
          const style = ri === 0 ? ' s="1"' : "";
          if (typeof c === "number" && Number.isFinite(c)) return `<c r="${ref}"${style}><v>${c}</v></c>`;
          return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(String(c))}</t></is></c>`;
        })
        .join("");
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

export function buildXlsx(sheets: Sheet[]): Blob {
  const safeName = (n: string, i: number) => xml(n.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Sheet${i + 1}`);
  const files = [
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
        .map((sh, i) => `<sheet name="${safeName(sh.name, i)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: "xl/styles.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><name val="Tahoma"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    },
    ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sh.rows) })),
  ];
  return zip(files);
}

// ---------------------------------------------------------------- ดาวน์โหลด
export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * ฟอนต์สำหรับรูปภาพ: อ่าน @font-face จากไฟล์ CSS ของเว็บเอง แล้วฝังเป็น data URL
 * (html-to-image หาที่อยู่ฟอนต์เองไม่ได้เพราะ CSP base-uri 'none' จึงต้องเตรียมให้)
 * ใช้เฉพาะชุดอักษรไทยและละติน ไม่ดึงชุดเวียดนาม/ละตินขยาย
 */
let fontCssP: Promise<string> | null = null;
function fontCss(): Promise<string> {
  if (fontCssP) return fontCssP;
  fontCssP = (async () => {
    const jobs: Promise<string>[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const r of Array.from(rules)) {
        if (!(r instanceof CSSFontFaceRule)) continue;
        const range = r.style.getPropertyValue("unicode-range");
        if (range && !/U\+0*E01|U\+0+-0*FF\b/i.test(range)) continue;
        const m = r.style.getPropertyValue("src").match(/url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/);
        if (!m) continue;
        const url = new URL(m[1], sheet.href || location.href);
        if (url.origin !== location.origin) continue;
        jobs.push(
          fetch(url.href)
            .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(url.pathname))))
            .then(
              (blob) =>
                new Promise<string>((ok, bad) => {
                  const fr = new FileReader();
                  fr.onload = () => ok(String(fr.result));
                  fr.onerror = () => bad(fr.error);
                  fr.readAsDataURL(blob);
                }),
            )
            .then((data) => r.cssText.replace(/src:[^;]+;/, `src: url("${data}") format("woff2");`))
            .catch(() => ""),
        );
      }
    }
    return (await Promise.all(jobs)).join("\n");
  })();
  fontCssP.catch(() => (fontCssP = null));
  return fontCssP;
}

/**
 * html-to-image ไม่คัดลอกสไตล์จาก CSS ให้องค์ประกอบใน SVG (กราฟเส้นจึงกลายเป็นสีดำ)
 * จึงเขียนค่าสี/เส้น/ตัวอักษรที่คำนวณแล้วลงในแต่ละองค์ประกอบชั่วคราว แล้วคืนค่าเดิมหลังส่งออก
 */
const SVG_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap",
  "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight"];
function inlineSvgStyles(root: HTMLElement): () => void {
  const undo: (() => void)[] = [];
  root.querySelectorAll("svg *").forEach((n) => {
    if (!(n instanceof SVGElement)) return;
    const cs = getComputedStyle(n);
    const before = SVG_PROPS.map((k) => [k, n.style.getPropertyValue(k)] as const);
    for (const k of SVG_PROPS) n.style.setProperty(k, cs.getPropertyValue(k));
    undo.push(() => before.forEach(([k, v]) => (v ? n.style.setProperty(k, v) : n.style.removeProperty(k))));
  });
  return () => undo.forEach((f) => f());
}

/** ตัวเลือกการจับภาพที่ใช้ร่วมกัน (รูปภาพทั้งหน้า และภาพแต่ละการ์ดในสไลด์) */
async function captureOpts(node: HTMLElement) {
  const fontEmbedCSS = await fontCss();
  return {
    pixelRatio: 2,
    backgroundColor: getComputedStyle(document.body).backgroundColor,
    cacheBust: false,
    fontEmbedCSS,
    // จอกว้างกว่าแดชบอร์ด: margin อัตโนมัติ (จัดกึ่งกลาง) จะติดไปเป็นระยะคงที่ ทำให้ภาพเลื่อนและถูกตัด จึงล้าง margin
    width: node.offsetWidth,
    height: node.offsetHeight,
    style: { margin: "0" },
    // ตัดปุ่ม/ชั้นสำหรับเมาส์ออก (ทั้ง HTML และ SVG)
    filter: (n: Node) => !(n instanceof Element && n.classList.contains("no-export")),
  };
}

const isSafari = () => /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

/** จับภาพ node เป็น PNG (Blob) */
export async function captureNode(node: HTMLElement): Promise<Blob> {
  const { toBlob } = await import("html-to-image");
  const opts = await captureOpts(node);
  const restore = inlineSvgStyles(node);
  try {
    // Safari มักวาดรูปแรกไม่ครบ (ฟอนต์/รูปยังไม่พร้อม) จึงวาดรอบแรกทิ้งไว้ก่อน
    if (isSafari()) await toBlob(node, opts);
    const blob = await toBlob(node, opts);
    if (!blob) throw new Error("no image");
    return blob;
  } finally {
    restore();
  }
}

export async function exportPng(node: HTMLElement, filename: string) {
  download(await captureNode(node), filename);
}
