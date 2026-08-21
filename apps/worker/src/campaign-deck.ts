import PptxGenJS from "pptxgenjs";
import type { CampaignProposal } from "@agenthub/agent-os";

export type CampaignDeckImage = {
  title: string;
  purpose: string;
  mimeType: string;
  bytes: Uint8Array;
};

export type CampaignDeckResult = {
  bytes: Uint8Array;
  slideCount: number;
  sectionSlides: Array<{ section: string; slides: number }>;
};

const SECTION_LABELS: Array<[keyof CampaignProposal, string]> = [
  ["executiveSummary", "执行摘要"],
  ["projectUnderstanding", "项目理解"],
  ["strategicInsight", "洞察与策略推导"],
  ["creativeConcept", "创意概念与 Big Idea"],
  ["activityArchitecture", "活动架构与内容设计"],
  ["experienceAndSpace", "体验路径与空间设计"],
  ["agendaAndExecution", "流程与执行计划"],
  ["communicationPlan", "整合传播计划"],
  ["operationsAndRisk", "运营保障与风险预案"],
  ["measurementAndKpi", "衡量指标与 KPI"]
];

const COLORS = {
  ink: "13213A",
  navy: "142B4A",
  blue: "2F66D0",
  cyan: "37B7C9",
  cream: "F7F4EC",
  white: "FFFFFF",
  gray: "667085",
  line: "DCE3ED"
};

export async function createCampaignDeck(input: {
  projectName: string;
  proposal: CampaignProposal;
  images: CampaignDeckImage[];
}): Promise<CampaignDeckResult> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "AgentHub Office 制作";
  pptx.company = "AgentHub";
  pptx.subject = "活动整合营销策划全案";
  pptx.title = input.proposal.documentTitle;
  pptx.theme = {
    headFontFace: "Microsoft YaHei",
    bodyFontFace: "Microsoft YaHei"
  };

  let slideCount = 0;
  const sectionSlides: Array<{ section: string; slides: number }> = [];
  const addFooter = (slide: PptxGenJS.Slide, section: string) => {
    slide.addShape(pptx.ShapeType.line, { x: 0.65, y: 7.08, w: 12.05, h: 0, line: { color: COLORS.line, width: 0.7 } });
    slide.addText(section, { x: 0.68, y: 7.13, w: 4.8, h: 0.2, fontFace: "Microsoft YaHei", fontSize: 7.5, color: COLORS.gray, margin: 0, breakLine: false });
    slide.addText(String(slideCount).padStart(2, "0"), { x: 11.9, y: 7.11, w: 0.8, h: 0.22, fontFace: "Aptos", fontSize: 8, bold: true, align: "right", color: COLORS.blue, margin: 0 });
  };
  const addBaseSlide = (section: string, dark = false) => {
    const slide = pptx.addSlide();
    slideCount += 1;
    slide.background = { color: dark ? COLORS.navy : COLORS.white };
    if (!dark) addFooter(slide, section);
    return slide;
  };

  const cover = addBaseSlide("活动策划全案", true);
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: 7.5, line: { transparency: 100 }, fill: { color: COLORS.cyan } });
  cover.addShape(pptx.ShapeType.arc, { x: 9.4, y: -1.2, w: 5.2, h: 5.2, rotate: 25, line: { color: COLORS.blue, transparency: 40, width: 2 }, fill: { color: COLORS.navy, transparency: 100 } });
  cover.addText("INTEGRATED EVENT PROPOSAL", { x: 0.9, y: 0.78, w: 6.2, h: 0.3, fontFace: "Aptos", fontSize: 11, bold: true, charSpacing: 2.2, color: COLORS.cyan, margin: 0 });
  cover.addText(input.proposal.documentTitle, { x: 0.9, y: 1.55, w: 9.9, h: 2.15, fontFace: "Microsoft YaHei", fontSize: 34, bold: true, color: COLORS.white, breakLine: false, fit: "shrink", valign: "middle", margin: 0 });
  cover.addText(input.projectName, { x: 0.93, y: 4.33, w: 6.8, h: 0.42, fontFace: "Microsoft YaHei", fontSize: 16, color: COLORS.cream, margin: 0 });
  cover.addText("策略为核心 · 视觉为支撑 · PPT 为最终交付", { x: 0.93, y: 5.02, w: 7.2, h: 0.35, fontFace: "Microsoft YaHei", fontSize: 12, color: "B8C7DC", margin: 0 });
  cover.addText(new Date().toISOString().slice(0, 10), { x: 0.93, y: 6.5, w: 2.3, h: 0.25, fontFace: "Aptos", fontSize: 9, color: "96A8C2", margin: 0 });

  const contents = addBaseSlide("目录");
  contents.addText("提案结构", { x: 0.72, y: 0.56, w: 4.4, h: 0.55, fontSize: 28, bold: true, color: COLORS.ink, margin: 0 });
  SECTION_LABELS.forEach(([, label], index) => {
    const column = index >= 5 ? 1 : 0;
    const row = index % 5;
    contents.addText(String(index + 1).padStart(2, "0"), { x: 0.76 + column * 6.25, y: 1.55 + row * 0.94, w: 0.5, h: 0.32, fontFace: "Aptos", fontSize: 10, bold: true, color: COLORS.cyan, margin: 0 });
    contents.addText(label, { x: 1.35 + column * 6.25, y: 1.48 + row * 0.94, w: 4.8, h: 0.42, fontSize: 15, bold: true, color: COLORS.ink, margin: 0 });
    contents.addShape(pptx.ShapeType.line, { x: 1.35 + column * 6.25, y: 1.94 + row * 0.94, w: 4.7, h: 0, line: { color: COLORS.line, width: 0.6 } });
  });

  for (const [key, label] of SECTION_LABELS) {
    const chunks = splitForSlides(String(input.proposal[key]));
    sectionSlides.push({ section: label, slides: chunks.length });
    chunks.forEach((chunk, index) => {
      const slide = addBaseSlide(label);
      slide.addShape(pptx.ShapeType.roundRect, { x: 0.72, y: 0.56, w: 0.62, h: 0.62, rectRadius: 0.08, line: { transparency: 100 }, fill: { color: COLORS.blue } });
      slide.addText(String(SECTION_LABELS.findIndex((item) => item[0] === key) + 1).padStart(2, "0"), { x: 0.72, y: 0.72, w: 0.62, h: 0.19, fontFace: "Aptos", fontSize: 9, bold: true, color: COLORS.white, align: "center", margin: 0 });
      slide.addText(label, { x: 1.55, y: 0.56, w: 8.1, h: 0.55, fontSize: 27, bold: true, color: COLORS.ink, margin: 0 });
      if (chunks.length > 1) slide.addText(`${index + 1} / ${chunks.length}`, { x: 11.15, y: 0.66, w: 1.45, h: 0.25, fontFace: "Aptos", fontSize: 9, bold: true, align: "right", color: COLORS.gray, margin: 0 });
      slide.addShape(pptx.ShapeType.roundRect, { x: 0.72, y: 1.46, w: 11.88, h: 5.25, rectRadius: 0.06, line: { color: COLORS.line, width: 0.8 }, fill: { color: "FBFCFE" } });
      slide.addText(chunk, { x: 1.02, y: 1.77, w: 11.28, h: 4.62, fontFace: "Microsoft YaHei", fontSize: 15.5, color: COLORS.ink, breakLine: false, fit: "shrink", valign: "top", margin: 0.04, paraSpaceAfter: 8 });
    });
  }

  const visualIndex = addBaseSlide("视觉生产体系", true);
  visualIndex.addText("视觉生产体系", { x: 0.82, y: 0.68, w: 6, h: 0.6, fontSize: 30, bold: true, color: COLORS.white, margin: 0 });
  visualIndex.addText("以下视觉资产均由完整策略方案推导，用于呈现空间、体验、物料与传播触点。", { x: 0.84, y: 1.47, w: 9.4, h: 0.55, fontSize: 15, color: "C9D5E7", margin: 0 });
  input.proposal.visualProductionBrief.slice(0, 12).forEach((item, index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    visualIndex.addShape(pptx.ShapeType.roundRect, { x: 0.82 + col * 4.12, y: 2.25 + row * 1.05, w: 3.72, h: 0.74, rectRadius: 0.06, line: { color: "345276", width: 0.7 }, fill: { color: "1B385D" } });
    visualIndex.addText(item.assetName, { x: 1.03 + col * 4.12, y: 2.42 + row * 1.05, w: 3.3, h: 0.3, fontSize: 11.5, bold: true, color: COLORS.white, margin: 0, fit: "shrink" });
  });

  for (const image of input.images) {
    const slide = addBaseSlide("视觉方案");
    slide.addText(image.title, { x: 0.72, y: 0.52, w: 8.9, h: 0.52, fontSize: 25, bold: true, color: COLORS.ink, margin: 0, fit: "shrink" });
    slide.addText(image.purpose, { x: 0.75, y: 1.12, w: 11.2, h: 0.42, fontSize: 11, color: COLORS.gray, margin: 0, fit: "shrink" });
    const data = `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`;
    slide.addImage({ data, ...contain(13.33, 7.5, 0.72, 1.72, 11.88, 5.1) });
  }

  const close = addBaseSlide("结束", true);
  close.addText("THANK YOU", { x: 0.85, y: 1.15, w: 5.8, h: 0.55, fontFace: "Aptos", fontSize: 17, bold: true, charSpacing: 3.2, color: COLORS.cyan, margin: 0 });
  close.addText("让策略成为体验，\n让体验成为记忆。", { x: 0.85, y: 2.08, w: 8.9, h: 1.7, fontSize: 35, bold: true, breakLine: false, color: COLORS.white, margin: 0 });
  close.addShape(pptx.ShapeType.line, { x: 0.85, y: 4.43, w: 2.2, h: 0, line: { color: COLORS.cyan, width: 2.5 } });
  close.addText(input.projectName, { x: 0.85, y: 5.05, w: 7, h: 0.4, fontSize: 14, color: "C9D5E7", margin: 0 });

  const generated = await pptx.write({ outputType: "uint8array", compression: true });
  const bytes = generated instanceof Uint8Array ? generated : new Uint8Array(generated as ArrayBuffer);
  return { bytes, slideCount, sectionSlides };
}

function splitForSlides(value: string, target = 520) {
  const paragraphs = value.replace(/\r/g, "").split(/\n+/).map((item) => item.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  const push = (text: string) => { if (text.trim()) chunks.push(text.trim()); };
  for (const paragraph of paragraphs.length ? paragraphs : [value]) {
    const sentences = paragraph.split(/(?<=[。！？；])/).filter(Boolean);
    for (const sentence of sentences.length ? sentences : [paragraph]) {
      if (current && current.length + sentence.length > target) { push(current); current = ""; }
      if (sentence.length > target * 1.35) {
        for (let index = 0; index < sentence.length; index += target) {
          const part = sentence.slice(index, index + target);
          if (current) { push(current); current = ""; }
          push(part);
        }
      } else current += sentence;
    }
    if (current) current += "\n";
  }
  push(current);
  return chunks.length ? chunks : ["内容待补充"];
}

function contain(_slideW: number, _slideH: number, x: number, y: number, w: number, h: number) {
  return { sizing: { type: "contain" as const, x, y, w, h } };
}
