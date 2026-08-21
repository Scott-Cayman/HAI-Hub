import type { VisualProductionPlan } from "@agenthub/agent-os";

export type VisualPromptTarget = { provider: string; modelId: string };
type VisualGuideline = VisualProductionPlan["visualGuideline"];
type ProductionItem = VisualProductionPlan["productionItems"][number];
type PromptSpec = ProductionItem["promptSpec"];

export type VisualPromptBuildInput = {
  projectName: string;
  directionName: string;
  guideline: VisualGuideline;
  item: ProductionItem;
  target: VisualPromptTarget;
  humanFeedback?: string;
};

type VisualPromptAdapter = {
  id: string;
  supports: (target: VisualPromptTarget) => boolean;
  build: (input: VisualPromptBuildInput, spec: PromptSpec) => string;
};

const fixedRealSceneConstraints = [
  "single coherent scene, not a collage, contact sheet, split screen or multi-panel layout",
  "restrained visual density with one clear focal hierarchy; no dense stacking of decorative elements",
  "zero to three people only; no crowd, packed audience or repeated faces",
  "medium-wide or wide establishing view; no facial close-up, macro close-up, fisheye or extreme perspective",
  "physically buildable spatial proportions at normal human scale; no floating structures or impossible geometry",
  "photorealistic materials, practical event lighting and believable shadows; no fantasy spectacle or exaggerated scale",
  "reserve clean negative space for later typesetting; do not invent logos, captions, watermarks or small unreadable text",
  "2K-ready detail target, clean edges, natural depth and commercially usable finish"
];

const gptImage2Adapter: VisualPromptAdapter = {
  id: "openai-gpt-image-2-v1",
  supports: ({ provider, modelId }) => provider === "openai" && /^gpt-image-2(?:$|[-:])/i.test(modelId),
  build: (input, spec) => [
    `Create one coherent, photorealistic ${spec.outputType} for the project “${input.projectName}”.`,
    `Visual DNA: ${spec.visualDna}. Direction: ${input.directionName}.`,
    `Subject: ${spec.subject}. Environment: ${spec.environment}.`,
    `Composition: ${spec.composition}. Camera: ${spec.camera}.`,
    `Spatial structure: ${spec.spatialStructure}. Materials: ${spec.material}.`,
    `Lighting: ${spec.lighting}. Color system: ${spec.color}.`,
    `Action: ${spec.action}. Intended emotion: ${spec.emotion}. Rendering language: ${spec.style}.`,
    `Asset purpose: ${input.item.purpose}. Aspect ratio: ${input.item.aspectRatio}. Must show: ${input.item.mustShow.join("; ")}.`,
    `Global consistency: palette ${input.guideline.palette.join(", ")}; materials ${input.guideline.materials.join(", ")}; ${input.guideline.lighting}; ${input.guideline.cameraLanguage}.`,
    `Hard constraints: ${[...spec.constraints, ...input.guideline.avoid, ...fixedRealSceneConstraints].join("; ")}.`,
    input.humanFeedback ? `Required revision: ${input.humanFeedback}.` : ""
  ].filter(Boolean).join("\n")
};

const genericStructuredAdapter: VisualPromptAdapter = {
  id: "generic-structured-v1",
  supports: () => true,
  build: (input, spec) => [
    `[Output Type] ${spec.outputType}`,
    `[Visual DNA] ${spec.visualDna}`,
    `[Subject] ${spec.subject}`,
    `[Environment] ${spec.environment}`,
    `[Composition] ${spec.composition}`,
    `[Camera] ${spec.camera}`,
    `[Spatial Structure] ${spec.spatialStructure}`,
    `[Material] ${spec.material}`,
    `[Lighting] ${spec.lighting}`,
    `[Color] ${spec.color}`,
    `[Action] ${spec.action}`,
    `[Emotion] ${spec.emotion}`,
    `[Style] ${spec.style}`,
    `[Purpose & Required Content] ${input.item.purpose}; ${input.item.mustShow.join("; ")}`,
    `[Constraints] ${[...spec.constraints, ...input.guideline.avoid, ...fixedRealSceneConstraints].join("; ")}`,
    input.humanFeedback ? `[Revision] ${input.humanFeedback}` : ""
  ].filter(Boolean).join("\n")
};

const adapters = [gptImage2Adapter, genericStructuredAdapter];

export function resolveVisualPromptAdapter(target: VisualPromptTarget) {
  return adapters.find((adapter) => adapter.supports(target)) ?? genericStructuredAdapter;
}

export function normalizeVisualPromptSpec(spec: PromptSpec): PromptSpec {
  const cameraRule = "固定采用中远景或广角建立镜头，不使用人物面部特写、微距、鱼眼或极端透视";
  const compositionRule = "单一视觉焦点、低密度排布、保留清晰负空间，不做拼贴或多分屏";
  const spatialRule = "遵循真实人体尺度、场地结构和可搭建逻辑，不使用悬浮或不可能结构";
  const peopleRule = "画面人物控制在 0–3 人，作为尺度或轻量行为参照，不形成拥挤人群";
  return {
    ...spec,
    camera: appendRule(spec.camera, cameraRule),
    composition: appendRule(spec.composition, compositionRule),
    spatialStructure: appendRule(spec.spatialStructure, spatialRule),
    action: appendRule(spec.action, peopleRule),
    constraints: [...new Set([...spec.constraints, ...fixedRealSceneConstraints])]
  };
}

export function buildVisualAssetPrompt(input: VisualPromptBuildInput) {
  const normalizedItem = { ...input.item, promptSpec: normalizeVisualPromptSpec(input.item.promptSpec) };
  const adapter = resolveVisualPromptAdapter(input.target);
  return {
    adapterId: adapter.id,
    promptSpec: normalizedItem.promptSpec,
    prompt: adapter.build({ ...input, item: normalizedItem }, normalizedItem.promptSpec)
  };
}

function appendRule(value: string, rule: string) {
  return value.includes(rule) ? value : `${value}；${rule}`;
}
