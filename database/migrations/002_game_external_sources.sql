-- Suporte a várias fontes externas por jogo (IGDB, RAWG e futuras).
-- Cada jogo do AfterPlay pode ter um registro por fonte, com o id, o link e as notas daquela fonte.
-- Os dados já gravados pela 001 são copiados antes de as colunas antigas serem removidas.
-- Nada aqui toca em dados de usuários (avaliações, reviews, biblioteca), que referenciam games.id.

BEGIN;

CREATE TABLE game_external_sources (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id               uuid NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  source                text NOT NULL CHECK (source IN ('igdb', 'rawg')),
  external_id           bigint NOT NULL CHECK (external_id > 0),
  external_url          text,
  -- Nota da própria fonte, na escala original (IGDB 0–100, RAWG 0–5). Nunca entra na média do AfterPlay.
  external_rating       numeric(6, 2),
  external_rating_count integer CHECK (external_rating_count >= 0),
  external_rating_scale smallint CHECK (external_rating_scale > 0),
  -- Nota do Metacritic (0–100), quando a fonte a fornece. É uma avaliação separada da nota da fonte.
  metacritic_rating     smallint CHECK (metacritic_rating BETWEEN 0 AND 100),
  last_synced_at        timestamptz NOT NULL DEFAULT now(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT game_external_sources_source_id_key UNIQUE (source, external_id),
  CONSTRAINT game_external_sources_game_source_key UNIQUE (game_id, source),
  CONSTRAINT game_external_sources_rating_scale_check CHECK (
    external_rating IS NULL
    OR (external_rating_scale IS NOT NULL AND external_rating BETWEEN 0 AND external_rating_scale)
  )
);

INSERT INTO game_external_sources (
  game_id, source, external_id, external_rating, external_rating_count, external_rating_scale,
  last_synced_at, created_at, updated_at
)
SELECT
  id, external_source, external_id, external_rating, external_rating_count,
  CASE WHEN external_rating IS NULL THEN NULL ELSE 100 END,
  last_synced_at, created_at, updated_at
FROM games;

ALTER TABLE games
  ADD COLUMN cover_url text,
  -- Origem de cada campo do catálogo, por exemplo {"synopsis": ["rawg"], "coverUrl": ["igdb"]}.
  ADD COLUMN field_sources jsonb NOT NULL DEFAULT '{}';

UPDATE games
SET cover_url = 'https://images.igdb.com/igdb/image/upload/t_cover_big/' || cover_image_id || '.jpg'
WHERE cover_image_id IS NOT NULL;

-- Todos os jogos existentes vieram só da IGDB.
UPDATE games
SET field_sources = jsonb_strip_nulls(jsonb_build_object(
  'name', '["igdb"]'::jsonb,
  'coverUrl', CASE WHEN cover_image_id IS NOT NULL THEN '["igdb"]'::jsonb END,
  'synopsis', CASE WHEN synopsis IS NOT NULL THEN '["igdb"]'::jsonb END,
  'releaseDate', CASE WHEN release_date IS NOT NULL THEN '["igdb"]'::jsonb END,
  'developers', CASE WHEN cardinality(developers) > 0 THEN '["igdb"]'::jsonb END,
  'publishers', CASE WHEN cardinality(publishers) > 0 THEN '["igdb"]'::jsonb END,
  'genres', CASE WHEN cardinality(genres) > 0 THEN '["igdb"]'::jsonb END,
  'platforms', CASE WHEN cardinality(platforms) > 0 THEN '["igdb"]'::jsonb END,
  'franchise', CASE WHEN franchise IS NOT NULL THEN '["igdb"]'::jsonb END,
  'ageRatings', CASE WHEN cardinality(age_ratings) > 0 THEN '["igdb"]'::jsonb END,
  'alternativeNames', CASE WHEN cardinality(alternative_names) > 0 THEN '["igdb"]'::jsonb END
));

ALTER TABLE games
  DROP CONSTRAINT games_external_source_id_key,
  DROP COLUMN external_source,
  DROP COLUMN external_id,
  DROP COLUMN cover_image_id,
  DROP COLUMN external_rating,
  DROP COLUMN external_rating_count,
  DROP COLUMN external_rating_source;

COMMIT;
