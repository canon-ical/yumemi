-- GENERATED from yumemi framework.seal_key [sha256:8c377af95e54] — do not edit
-- Apply this to the app's database before you deploy this version; yumemi does not run it.
-- One DEK row per owner row (Entity `chat`) of seal `chat`.
-- The DEK is 32 random bytes wrapped with AES-GCM under the KEK (`KEK_A`) (version 1 byte, nonce 12 bytes, ciphertext and tag); the AAD is
-- `chat_key` and the owner's key. key_id is the `sha256:` fingerprint of the wrapping KEK. The runtime creates the row when it first seals (outside the write
-- transaction), so there is no foreign key to the owner's table (so the owner and the sealed value can be made in the same request).
CREATE SCHEMA IF NOT EXISTS framework;

CREATE TABLE IF NOT EXISTS framework.chat_key (
  chat_id text NOT NULL,
  dek bytea NOT NULL CHECK (octet_length(dek) BETWEEN 16 AND 256),
  key_id text NOT NULL CHECK (char_length(key_id) BETWEEN 1 AND 80),
  CONSTRAINT chat_key_pkey PRIMARY KEY (chat_id)
);
