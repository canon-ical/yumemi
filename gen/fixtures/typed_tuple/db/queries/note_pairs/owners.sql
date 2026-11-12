-- ★ 持ち主の組(B1c、List(#(Key(Note), Date, Option(PartyId), NoteRank)))
SELECT n.id, n.created_at::date AS day, NULL::uuid AS owner, 7 AS rank
FROM app.note n
ORDER BY n.created_at;
