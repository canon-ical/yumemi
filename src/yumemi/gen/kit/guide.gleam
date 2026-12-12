//// 止めるときの文言の案内(0.16.0、design.v0 の「AI への案内」)。第 3〜5 条と第 46・48 条の文言に、探す順を
//// 「1. yumemi の語 → 2. 置き場の kit → 3. kit に書く → 4. 逃げ道」の 4 段で出す。AI は文言の順に手を動かすので、
//// 逃げ道を最後に置く順は文言そのもので伝える。2 段目の kit の名は生成器が面ごとに埋める(`fill`)。

import gleam/list
import gleam/string
import yumemi/gen/stop.{type Note, Note}

/// 2 段目の、面ごとに kit の名で埋める前の字。
pub const kits_placeholder =
  "the kits of this face and the kits in your place (yumemi kit list)"

/// 探す順の 4 段。
pub fn steps() -> String {
  "look in this order: 1. yumemi's words (the yumemi/front section of the README) 2. "
  <> kits_placeholder
  <> " 3. write Gleam in a kit (yumemi kit new / kit add) 4. an escape only when JS is needed (src/escapes/<name>.mjs of the face or a kit)"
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
        "the kits of this face ("
        <> names(face_kits)
        <> ") and the kits in your place ("
        <> names(home)
        <> ")"
      list.map(notes, fn(note) {
        Note(..note, text: string.replace(note.text, kits_placeholder, named))
      })
    }
  }
}

fn names(found: List(String)) -> String {
  case found {
    [] -> "none"
    _ -> string.join(found, ", ")
  }
}
