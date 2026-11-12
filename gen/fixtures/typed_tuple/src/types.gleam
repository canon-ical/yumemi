// ★ src/types.gleam ── Type の正本。
import yumemi/spec.{type Spec, Range, Text, Uuid}

pub const note_id: Spec = Uuid

pub const note_title: Spec = Text(min: 1, max: 80)

pub const note_body: Spec = Text(min: 1, max: 2000)

pub const note_rank: Spec = Range(min: 0, max: 100)
