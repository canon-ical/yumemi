//// GENERATED from service.note_wake [sha256:7db55397a8bb] — do not edit

import entity/note
import gen/allow/note as allow
import yumemi/step
import yumemi/time.{type Datetime}

pub type Root {
  Root(note: note.Note, at: Datetime, seed: String)
}

pub type Service(args, out, err) {
  Service(
    allow: List(allow.Clause),
    logic: fn(allow.SystemActor, Root, args) -> step.Step(out, err, step.Start),
  )
}
