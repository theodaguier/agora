ALTER TABLE "code_session" ADD COLUMN "step_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "code_session" ADD COLUMN "instruction" jsonb;--> statement-breakpoint
-- Filled once from the steps; each save keeps them up to date afterwards (code-sessions.ts save).
UPDATE "code_session" cs SET
  "step_count" = jsonb_array_length(cs."steps"),
  "instruction" = (
    SELECT jsonb_build_object(
      'by', e->'by',
      'text', CASE WHEN length(t) > 200 THEN left(t, 199) || '…' ELSE t END
    )
    FROM (
      SELECT e, btrim(regexp_replace(coalesce(nullif(e->>'text', ''), (SELECT string_agg(f->>'name', ', ') FROM jsonb_array_elements(coalesce(e->'files', '[]'::jsonb)) f), ''), '\s+', ' ', 'g')) AS t
      FROM jsonb_array_elements(cs."steps") WITH ORDINALITY AS s(e, i)
      WHERE e->>'kind' = 'user'
      ORDER BY i DESC
      LIMIT 1
    ) last
  );
