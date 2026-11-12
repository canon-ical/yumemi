-- GENERATED from yumemi framework.system_nonce [sha256:acdfef00ff58] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。アプリの間の署名付きの HTTP の要求ごとに 1 行(nonce, 署名の時刻)。
-- 主キーで同じ nonce の 2 回目を入れず、その要求をやり直しとして断る(`framework/system_nonce_take`)。
-- `systems` か `Lambda` を宣言した殻を deploy する前に当てる(当てる前の署名付きの要求は 503 で落ちる)。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.system_nonce (
  nonce text NOT NULL,
  at timestamptz NOT NULL,
  CONSTRAINT system_nonce_pkey PRIMARY KEY (nonce)
);
-- 署名の時刻が 10 分より前の行を、次の要求の同じ文が消す(`framework/system_nonce_take`)
CREATE INDEX IF NOT EXISTS system_nonce_at ON framework.system_nonce (at);
