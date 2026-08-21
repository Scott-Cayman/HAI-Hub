-- Publish a clean revision of every historical web-search Artifact. The prior
-- version remains in artifact_versions for internal audit, while the current
-- Artifact no longer exposes transport queries or provider session metadata.
CREATE TEMP TABLE public_web_search_artifacts AS
SELECT
  id AS artifact_id,
  version + 1 AS next_version,
  content - ARRAY['query', 'provider', 'resultId', 'sessionId', 'balance', 'isMock']::text[] AS clean_content
FROM artifacts
WHERE artifact_type = 'web_search_evidence'
  AND content ?| ARRAY['query', 'provider', 'resultId', 'sessionId', 'balance', 'isMock'];

INSERT INTO artifact_versions(artifact_id, version, content, storage_key)
SELECT artifact_id, next_version, clean_content, NULL
FROM public_web_search_artifacts
ON CONFLICT (artifact_id, version) DO NOTHING;

UPDATE artifacts artifact
SET
  content = clean.clean_content,
  version = clean.next_version,
  storage_key = NULL
FROM public_web_search_artifacts clean
WHERE artifact.id = clean.artifact_id;

DROP TABLE public_web_search_artifacts;
