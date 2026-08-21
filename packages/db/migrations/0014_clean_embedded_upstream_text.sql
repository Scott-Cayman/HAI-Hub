-- Two older provider answers echoed the submitted question inside `answer`.
-- Publish another clean revision so no current Artifact retains that payload.
CREATE TEMP TABLE clean_embedded_upstream_answers AS
SELECT
  id AS artifact_id,
  version + 1 AS next_version,
  jsonb_set(
    content,
    '{answer}',
    to_jsonb(btrim(split_part(split_part(content ->> 'answer', '上游上下文：', 1), '上游上下文:', 1))),
    false
  ) AS clean_content
FROM artifacts
WHERE artifact_type = 'web_search_evidence'
  AND content ->> 'answer' LIKE '%上游上下文%';

INSERT INTO artifact_versions(artifact_id, version, content, storage_key)
SELECT artifact_id, next_version, clean_content, NULL
FROM clean_embedded_upstream_answers
ON CONFLICT (artifact_id, version) DO NOTHING;

UPDATE artifacts artifact
SET content = clean.clean_content, version = clean.next_version, storage_key = NULL
FROM clean_embedded_upstream_answers clean
WHERE artifact.id = clean.artifact_id;

DROP TABLE clean_embedded_upstream_answers;
