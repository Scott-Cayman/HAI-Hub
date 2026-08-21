import { describe, expect, it } from "vitest";
import { buildVisualAssetPrompt, resolveVisualPromptAdapter } from "./visual-prompt";

const input = {
  projectName: "真实活动项目",
  directionName: "克制的品牌现场",
  target: { provider: "openai", modelId: "gpt-image-2" },
  guideline: {
    concept: "以真实可落地的活动空间承载品牌记忆，所有视觉表达服务于清晰的现场动线与来宾体验。",
    palette: ["深海蓝", "暖白", "香槟金"],
    materials: ["拉丝金属", "哑光织物"],
    lighting: "使用真实舞台灯具形成柔和层次，不使用不可能的满场光效。",
    cameraLanguage: "以中远景和广角建立空间关系，保持正常人眼透视。",
    typography: "保留后期排版区，不在生成图中生产小字。",
    consistencyRules: ["统一色彩", "统一材质", "统一镜头", "统一光线"],
    avoid: ["浮夸奇观", "拥挤人群", "虚假文字"]
  },
  item: {
    assetName: "主舞台效果图",
    category: "空间设计" as const,
    priority: "P0" as const,
    purpose: "呈现一座可以实际搭建的品牌发布会主舞台和观看关系。",
    aspectRatio: "16:9" as const,
    mustShow: ["舞台", "主屏", "来宾观看区"],
    fileName: "main-stage.png",
    promptSpec: {
      visualDna: "深海蓝、暖白和少量香槟金构成克制而真实的品牌母体",
      outputType: "商业活动空间效果图",
      subject: "可实际搭建的主舞台、主屏与前场观看区",
      environment: "真实酒店宴会厅，保留消防通道与正常层高",
      composition: "横向稳定构图，舞台为唯一视觉焦点",
      camera: "观众席后方正常人眼高度的广角镜头",
      spatialStructure: "18 米主舞台、中央主屏、两侧设备区与清晰通道",
      material: "哑光深蓝饰面、拉丝金属与低反射地面",
      lighting: "真实顶光和轮廓光，亮度层次自然",
      color: "深海蓝为主、暖白平衡、香槟金点缀",
      action: "少量工作人员进行搭建确认",
      emotion: "专业、可靠、具有到场期待感",
      style: "高端商业摄影与建筑可视化的真实结合",
      constraints: ["禁止夸张尺度", "禁止悬浮结构", "禁止错误文字", "禁止超现实材质", "禁止杂乱堆叠"]
    },
    prompt: "这是一段会在运行时由图片模型适配器替换的草稿提示词，长度仅用于满足结构化生产计划的数据契约，不会直接交给图片模型执行。"
  }
};

describe("visual prompt adapters", () => {
  it("uses the GPT-Image-2 adapter and compiles all fourteen structured fields", () => {
    const result = buildVisualAssetPrompt(input);
    expect(result.adapterId).toBe("openai-gpt-image-2-v1");
    for (const value of Object.values(input.item.promptSpec)) {
      if (typeof value === "string") expect(result.prompt).toContain(value);
    }
  });

  it("enforces restrained real-scene constraints independently of model output", () => {
    const result = buildVisualAssetPrompt(input);
    expect(result.prompt).toContain("zero to three people only");
    expect(result.prompt).toContain("no facial close-up");
    expect(result.prompt).toContain("not a collage");
    expect(result.prompt).toContain("physically buildable spatial proportions");
    expect(result.prompt).toContain("2K-ready detail target");
    const secondPass = buildVisualAssetPrompt({ ...input, item: { ...input.item, promptSpec: result.promptSpec } });
    expect(secondPass.promptSpec.camera).toBe(result.promptSpec.camera);
  });

  it("keeps a generic structured adapter available for future image platforms", () => {
    expect(resolveVisualPromptAdapter({ provider: "seedream", modelId: "seedream-4" }).id).toBe("generic-structured-v1");
  });
});
