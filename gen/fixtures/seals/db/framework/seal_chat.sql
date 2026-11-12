-- GENERATED from yumemi framework.seal_key [sha256:9ff0641ad7c9] — 手で編集しない
-- ▲ app の DB に当てるのは DDL の便。封じ `chat` の持ち主(Entity `chat`)1 行に DEK 1 行。
-- DEK は 32 byte の乱数を KEK(`KEK_A`)の AES-GCM で包んだ bytes(版 1 byte・nonce 12 byte・暗号文と tag)、AAD は
-- `chat_key` と持ち主の鍵。key_id は包んだ KEK の `sha256:` 指紋。行は最初に封じるとき runtime が作る(書きの
-- transaction の外)ので、持ち主の表への外部 key は張らない(持ち主と封じる値を同じ要求で作れるように)。
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.chat_key (
  chat_id text NOT NULL,
  dek bytea NOT NULL CHECK (octet_length(dek) BETWEEN 16 AND 256),
  key_id text NOT NULL CHECK (char_length(key_id) BETWEEN 1 AND 80),
  CONSTRAINT chat_key_pkey PRIMARY KEY (chat_id)
);
