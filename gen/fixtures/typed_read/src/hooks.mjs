// ★ src/hooks.mjs ── NoteId を DB へ渡す前に大文字にする(uuid の綴りの替え。値は同じ uuid)
export function encodeNoteId(raw) {
  return String(raw).toUpperCase();
}
