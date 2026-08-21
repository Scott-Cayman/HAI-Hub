-- Provider responses used more than one punctuation variant around the marker.
-- Cut at the stable marker itself rather than matching one specific separator.
CREATE TEMP TABLE remove_upstream_echo_variants AS
SELECT
  id AS artifact_id,
  version + 1 AS next_version,
  jsonb_set(
    content,
    '{answer}',
    to_jsonb(btrim(left(content ->> 'answer', strpos(content ->> 'answer', '上游上下文') - 1))),
    false
  ) AS clean_content
FROM artifacts
WHERE artifact_type = 'web_search_evidence'
  AND strpos(content ->> 'answer', '上游上下文') > 0;

INSERT INTO artifact_versions(artifact_id, version, content, storage_key)
SELECT artifact_id, next_version, clean_content, NULL
FROM remove_upstream_echo_variants
ON CONFLICT (artifact_id, version) DO NOTHING;

UPDATE artifacts artifact
SET content = clean.clean_content, version = clean.next_version, storage_key = NULL
FROM remove_upstream_echo_variants clean
WHERE artifact.id = clean.artifact_id;

DROP TABLE remove_upstream_echo_variants;
