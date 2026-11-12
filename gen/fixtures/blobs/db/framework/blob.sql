-- GENERATED from yumemi framework.blob [sha256:87549374e70c] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。上げた媒体 1 つに 1 行(key・上げた party・上げた時刻・付いた時刻)。
-- ★ の口の `x.blobs.put` が置き場より先に書き、`Blob` の Args を持つ書きの Service が付いた印を立て、cron が付かないまま
-- `orphan_hours` を過ぎた行と媒体を消す。`blobs` を宣言した app を deploy する前に当てる。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.blob (
  key text NOT NULL,
  party text,
  created_at timestamptz NOT NULL,
  attached_at timestamptz,
  CONSTRAINT blob_pkey PRIMARY KEY (key)
);
-- 付かない行を古い順に引く(`framework/blob_sweep`)
CREATE INDEX IF NOT EXISTS blob_unattached ON framework.blob (created_at) WHERE attached_at IS NULL;
