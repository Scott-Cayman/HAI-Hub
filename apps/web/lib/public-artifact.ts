import { sanitizeArtifactContentForPresentation } from "@agenthub/shared";

type ArtifactLike = { artifactType: string; content: Record<string, unknown> };

export function toPublicArtifact<T extends ArtifactLike>(artifact: T) {
  const isMock = artifact.content.isMock === true || artifact.content.mode === "mock";
  return {
    ...artifact,
    content: sanitizeArtifactContentForPresentation(artifact.content, artifact.artifactType),
    isMock
  };
}
