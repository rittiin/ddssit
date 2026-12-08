// สร้างไฟล์ PowerPoint (.pptx) 16:9 เอง ไม่ใช้ไลบรารีภายนอก (ใช้ zip เดียวกับไฟล์ Excel)
// พิกัดทั้งหมดเป็น px บนสไลด์ขนาด 1280 × 720 แล้วแปลงเป็น EMU ตอนเขียนไฟล์
import { zip, xml } from "./exporters";

const EMU = 9525;                 // 1 px (ที่ 96 dpi) = 9525 EMU ; 1280 × 720 px = 13.333 × 7.5 นิ้ว
const W = 1280;
const H = 720;
const FONT = "Tahoma";            // มีภาษาไทยในเครื่อง Windows / macOS ทั่วไป

export type Shape =
  | { kind: "rect"; x: number; y: number; w: number; h: number; fill: string; round?: boolean | "ellipse"; line?: string }
  | {
      kind: "text"; x: number; y: number; w: number; h: number; text: string; size: number; color: string;
      bold?: boolean; align?: "l" | "ctr" | "r"; anchor?: "t" | "ctr" | "b";
    }
  | { kind: "image"; x: number; y: number; w: number; h: number; img: number };

export interface Slide { bg: string; shapes: Shape[] }

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT = "application/vnd.openxmlformats-officedocument.presentationml";
const e = (px: number) => Math.round(px * EMU);
const color = (c: string) => c.replace(/[^0-9a-f]/gi, "").slice(0, 6).toUpperCase().padEnd(6, "0");
const xfrm = (s: { x: number; y: number; w: number; h: number }) =>
  `<a:xfrm><a:off x="${e(s.x)}" y="${e(s.y)}"/><a:ext cx="${e(s.w)}" cy="${e(s.h)}"/></a:xfrm>`;
const emptyTree = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

function shapeXml(s: Shape, id: number, imgRel: (i: number) => string) {
  if (s.kind === "image") {
    return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
      `<p:blipFill><a:blip r:embed="${imgRel(s.img)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      `<p:spPr>${xfrm(s)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  }
  if (s.kind === "rect") {
    const ln = s.line ? `<a:ln w="9525"><a:solidFill><a:srgbClr val="${color(s.line)}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>";
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xfrm(s)}<a:prstGeom prst="${s.round === "ellipse" ? "ellipse" : s.round ? "roundRect" : "rect"}"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="${color(s.fill)}"/></a:solidFill>${ln}</p:spPr></p:sp>`;
  }
  const paras = s.text.split("\n").map((line) =>
    `<a:p><a:pPr algn="${s.align ?? "l"}"/><a:r><a:rPr lang="th-TH" sz="${Math.round(s.size * 100)}" b="${s.bold ? 1 : 0}" dirty="0">` +
    `<a:solidFill><a:srgbClr val="${color(s.color)}"/></a:solidFill><a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:rPr>` +
    `<a:t>${xml(line)}</a:t></a:r></a:p>`).join("");
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrm(s)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${s.anchor ?? "t"}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
}

const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="DDS"><a:themeElements>` +
  '<a:clrScheme name="DDS"><a:dk1><a:srgbClr val="142347"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="0E3A7A"/></a:dk2><a:lt2><a:srgbClr val="EEF1F6"/></a:lt2>' +
  '<a:accent1><a:srgbClr val="1D4FA8"/></a:accent1><a:accent2><a:srgbClr val="F2542D"/></a:accent2><a:accent3><a:srgbClr val="5B44C9"/></a:accent3>' +
  '<a:accent4><a:srgbClr val="1F7A4A"/></a:accent4><a:accent5><a:srgbClr val="D0453B"/></a:accent5><a:accent6><a:srgbClr val="75809A"/></a:accent6>' +
  '<a:hlink><a:srgbClr val="1D4FA8"/></a:hlink><a:folHlink><a:srgbClr val="5B44C9"/></a:folHlink></a:clrScheme>' +
  `<a:fontScheme name="DDS"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface="${FONT}"/></a:majorFont>` +
  `<a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface="${FONT}"/></a:minorFont></a:fontScheme>` +
  '<a:fmtScheme name="DDS"><a:fillStyleLst>' + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) + '</a:fillStyleLst>' +
  '<a:lnStyleLst>' + '<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3) + '</a:lnStyleLst>' +
  '<a:effectStyleLst>' + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) + '</a:effectStyleLst>' +
  '<a:bgFillStyleLst>' + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) + '</a:bgFillStyleLst></a:fmtScheme>' +
  '</a:themeElements></a:theme>';

const MASTER = `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${emptyTree}</p:spTree></p:cSld>` +
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
  '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3200"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle>' +
  '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';

const LAYOUT = `${HEAD}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${emptyTree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const rels = (items: [string, string, string][]) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join("")}</Relationships>`;

export function buildPptx(slides: Slide[], images: Uint8Array[], title: string): Blob {
  const files: { name: string; data: string | Uint8Array }[] = [];
  files.push({
    name: "[Content_Types].xml",
    data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
      `<Override PartName="/ppt/presentation.xml" ContentType="${CT}.presentation.main+xml"/>` +
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${CT}.slideMaster+xml"/>` +
      `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${CT}.slideLayout+xml"/>` +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="${CT}.slide+xml"/>`).join("") + "</Types>",
  });
  files.push({ name: "_rels/.rels", data: rels([
    ["rId1", `${REL}/officeDocument`, "ppt/presentation.xml"],
    ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
  ]) });
  files.push({
    name: "docProps/core.xml",
    data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${xml(title)}</dc:title><dc:creator>DDS Situation Dashboard</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`,
  });
  files.push({
    name: "ppt/presentation.xml",
    data: `${HEAD}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
      `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst>` +
      `<p:sldSz cx="${e(W)}" cy="${e(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  });
  files.push({ name: "ppt/_rels/presentation.xml.rels", data: rels([
    ["rId1", `${REL}/slideMaster`, "slideMasters/slideMaster1.xml"],
    ["rId2", `${REL}/theme`, "theme/theme1.xml"],
    ...slides.map((_, i) => [`rId${i + 3}`, `${REL}/slide`, `slides/slide${i + 1}.xml`] as [string, string, string]),
  ]) });
  files.push({ name: "ppt/theme/theme1.xml", data: THEME });
  files.push({ name: "ppt/slideMasters/slideMaster1.xml", data: MASTER });
  files.push({ name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: rels([
    ["rId1", `${REL}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
    ["rId2", `${REL}/theme`, "../theme/theme1.xml"],
  ]) });
  files.push({ name: "ppt/slideLayouts/slideLayout1.xml", data: LAYOUT });
  files.push({ name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: rels([["rId1", `${REL}/slideMaster`, "../slideMasters/slideMaster1.xml"]]) });

  images.forEach((img, i) => files.push({ name: `ppt/media/image${i + 1}.png`, data: img }));
  slides.forEach((sl, i) => {
    const used = [...new Set(sl.shapes.flatMap((s) => (s.kind === "image" ? [s.img] : [])))];
    const relId = (img: number) => `rId${used.indexOf(img) + 2}`;
    const body = sl.shapes.map((s, k) => shapeXml(s, k + 2, relId)).join("");
    files.push({
      name: `ppt/slides/slide${i + 1}.xml`,
      data: `${HEAD}<p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${color(sl.bg)}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
        `<p:spTree>${emptyTree}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    });
    files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rels([
      ["rId1", `${REL}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
      ...used.map((img, k) => [`rId${k + 2}`, `${REL}/image`, `../media/image${img + 1}.png`] as [string, string, string]),
    ]) });
  });
  return zip(files, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
}

/** ขนาดรูป PNG จากส่วนหัวไฟล์ (IHDR) */
export function pngSize(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
}

/** วางรูปให้พอดีกรอบ (ไม่บิดสัดส่วน) จัดกึ่งกลาง */
export function fit(img: { w: number; h: number }, box: { x: number; y: number; w: number; h: number }, index: number): Shape {
  const k = Math.min(box.w / img.w, box.h / img.h);
  const w = img.w * k;
  const h = img.h * k;
  return { kind: "image", img: index, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

export const SLIDE = { W, H };
