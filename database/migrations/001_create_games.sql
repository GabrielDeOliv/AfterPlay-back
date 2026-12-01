-- Catálogo de jogos importados de fontes externas (inicialmente a IGDB).
-- Guarda só dados de catálogo. Avaliações e reviews dos usuários ficarão em tabelas próprias,
-- ligadas por games.id, e nunca são alteradas pela sincronização com a fonte externa.
-- Requer PostgreSQL 13+ (gen_random_uuid nativo).

CREATE TABLE IF NOT EXISTS games (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_source        text NOT NULL CHECK (external_source IN ('igdb')),
  external_id            bigint NOT NULL CHECK (external_id > 0),
  name                   text NOT NULL CHECK (length(trim(name)) > 0),
  alternative_names      text[] NOT NULL DEFAULT '{}',
  cover_image_id         text,
  synopsis               text,
  release_date           date,
  developers             text[] NOT NULL DEFAULT '{}',
  publishers             text[] NOT NULL DEFAULT '{}',
  genres                 text[] NOT NULL DEFAULT '{}',
  platforms              text[] NOT NULL DEFAULT '{}',
  franchise              text,
  age_ratings            text[] NOT NULL DEFAULT '{}',
  -- Nota externa (IGDB total_rating, escala 0–100). Não entra na média do AfterPlay.
  external_rating        numeric(5, 2) CHECK (external_rating BETWEEN 0 AND 100),
  external_rating_count  integer CHECK (external_rating_count >= 0),
  external_rating_source text NOT NULL,
  last_synced_at         timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT games_external_source_id_key UNIQUE (external_source, external_id)
);
