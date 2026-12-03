-- Shared dataset for every framework. Mirrors Laravel's official 2026
-- benchmark: 10 authors, 200 chirps.
CREATE TABLE authors (
    id         BIGSERIAL PRIMARY KEY,
    username   VARCHAR(255) NOT NULL,
    created_at TIMESTAMP(0) NULL,
    updated_at TIMESTAMP(0) NULL
);

CREATE TABLE chirps (
    id         BIGSERIAL PRIMARY KEY,
    text       VARCHAR(255) NOT NULL,
    author_id  BIGINT NOT NULL REFERENCES authors (id),
    created_at TIMESTAMP(0) NULL,
    updated_at TIMESTAMP(0) NULL
);

CREATE INDEX chirps_author_id_index ON chirps (author_id);

INSERT INTO authors (username, created_at, updated_at)
SELECT 'author_' || g, now(), now() FROM generate_series(1, 10) g;

INSERT INTO chirps (text, author_id, created_at, updated_at)
SELECT 'Chirp number ' || g || ': the quick brown fox jumps over the lazy dog.',
       ((g - 1) % 10) + 1, now(), now()
FROM generate_series(1, 200) g;

ANALYZE;
