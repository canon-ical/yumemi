//// GENERATED from service commit continuations / framework outbox [sha256:b83eee1d76a6] — do not edit

import yumemi/io.{type Context, type Promise}
import yumemi/step.{type Committed, type Outcome, type Step}

pub fn resume(
  continuation: Step(out, err, Committed),
  context: Context,
) -> Promise(Outcome(out, err)) {
  step.resume(continuation, context)
}
