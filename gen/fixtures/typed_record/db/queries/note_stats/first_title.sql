-- ★ 最初の題(B1b、Option(note_title.NoteTitle))。行が無いか列が NULL なら None
SELECT min(n.title) AS first FROM app.note n;
