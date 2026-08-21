UPDATE capabilities
SET provider_type = 'tool',
    config_schema = '{"channel":"metaso","endpoint":"/api/open/search/v2"}'::jsonb,
    updated_at = now()
WHERE key = 'web_search';
