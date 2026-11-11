//// 止めるときの文言の案内(0.16.0、design.v0 の「AI への案内」)。第 3〜5 条と第 46・48 条の文言に、探す順を
//// 「1. yumemi の語 → 2. 置き場の kit → 3. kit に書く → 4. 逃げ道」の 4 段で出す。AI は文言の順に手を動かすので、
//// 逃げ道を最後に置く順は文言そのもので伝える。2 段目の kit の名は生成器が面ごとに埋める(`fill`)。

import gleam/list
import gleam/string
import yumemi/gen/stop.{type Note, Note}

/// 2 段目の、面ごとに kit の名で埋める前の字。
pub const kits_placeholder = "この面の kit と置き場の kit(yumemi kit list)"

/// 探す順の 4 段。
pub fn steps() -> String {
  "順に探す ── 1. yumemi の語(README の yumemi/front の節)2. "
  <> kits_placeholder
  <> " 3. kit に Gleam で書く(yumemi kit new / kit add)4. JS が要るときだけ逃げ道(面か kit の src/escapes/<name>.mjs)"
}

/// 案内の 2 段目を、この面の kit と置き場の kit の名で埋める(どちらも無ければ埋めない)。
pub fn fill(
  notes: List(Note),
  face_kits: List(String),
  home: List(String),
) -> List(Note) {
  case face_kits, home {
    [], [] -> notes
    _, _ -> {
      let named =
        "この面の kit(" <> names(face_kits) <> ")と置き場の kit(" <> names(home) <> ")"
      list.map(notes, fn(note) {
        Note(..note, text: string.replace(note.text, kits_placeholder, named))
      })
    }
  }
}

fn names(found: List(String)) -> String {
  case found {
    [] -> "無し"
    _ -> string.join(found, "・")
  }
}
