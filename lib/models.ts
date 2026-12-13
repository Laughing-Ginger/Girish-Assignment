export const IMAGE_MODELS = [
  { id: "fal-ai/flux/schnell", label: "Fast · FLUX schnell", edit: "Nano Banana 2.1 Edit" },
  { id: "fal-ai/flux/dev", label: "Balanced · FLUX dev", edit: "Nano Banana 2.1 Edit" },
  { id: "fal-ai/nano-banana-2.1", label: "Best · Nano Banana 2.1", edit: "Nano Banana 2.1 Edit" },
  { id: "openai/gpt-image-2", label: "Text & logos · GPT Image 2", edit: "GPT Image 2 Edit" },
] as const;

export type ImageModelId = (typeof IMAGE_MODELS)[number]["id"];
export const DEFAULT_MODEL: ImageModelId = "fal-ai/flux/schnell";

export const editModelFor = (modelId: string) =>
  (IMAGE_MODELS.find((x) => x.id === modelId) ?? IMAGE_MODELS[0]).edit;
