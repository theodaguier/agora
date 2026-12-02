-- Claude Code's `result` event carries the session's running totals (`modelUsage`, `total_cost_usd`,
-- restored on --resume), and every run recorded them in full: the same tokens were counted again on
-- each run. Keep what each run added: its totals minus the largest earlier row of the same session
-- and model that they contain. Rows left with nothing (a helper model repeated in every result) go.
WITH cc AS (
  SELECT * FROM usage_event WHERE engine = 'claude-code' AND session_id IS NOT NULL
), base AS (
  SELECT cur.id, b.input_tokens AS bi, b.output_tokens AS bo, b.cache_read_tokens AS bcr, b.cache_write_tokens AS bcw, b.reported_cost_usd AS bc
  FROM cc cur
  JOIN LATERAL (
    SELECT p.* FROM cc p
    WHERE p.session_id = cur.session_id AND p.model = cur.model
      AND (p.occurred_at, p.id) < (cur.occurred_at, cur.id)
      AND p.input_tokens <= cur.input_tokens AND p.output_tokens <= cur.output_tokens
      AND p.cache_read_tokens <= cur.cache_read_tokens AND p.cache_write_tokens <= cur.cache_write_tokens
    ORDER BY p.input_tokens::bigint + p.output_tokens + p.cache_read_tokens + p.cache_write_tokens DESC
    LIMIT 1
  ) b ON true
)
UPDATE usage_event e SET
  input_tokens = e.input_tokens - base.bi,
  output_tokens = e.output_tokens - base.bo,
  cache_read_tokens = e.cache_read_tokens - base.bcr,
  cache_write_tokens = e.cache_write_tokens - base.bcw,
  reported_cost_usd = greatest(e.reported_cost_usd - base.bc, 0)
FROM base WHERE e.id = base.id;
--> statement-breakpoint
DELETE FROM usage_event
WHERE engine = 'claude-code' AND input_tokens = 0 AND output_tokens = 0 AND cache_read_tokens = 0 AND cache_write_tokens = 0;
--> statement-breakpoint
-- A code session's own totals were the same running sums added up: recount them from its runs.
UPDATE code_session s SET usage = s.usage || jsonb_build_object(
  'inputTokens', t.i, 'outputTokens', t.o, 'cacheReadTokens', t.cr, 'cacheWriteTokens', t.cw, 'costUsd', t.c)
FROM (
  SELECT task_id, sum(input_tokens) AS i, sum(output_tokens) AS o, sum(cache_read_tokens) AS cr, sum(cache_write_tokens) AS cw, sum(reported_cost_usd) AS c
  FROM usage_event WHERE source = 'code' AND task_id IS NOT NULL
  GROUP BY task_id HAVING bool_and(engine = 'claude-code')
) t
WHERE s.id = t.task_id AND s.usage IS NOT NULL;
