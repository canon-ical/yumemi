//// Connector boundary types: a `Read` is a call that does not write, a `Write` is a call inside the
//// write transaction. Connector wrappers written by hand return these.
////
//// Reference: <https://yumemi.dev/references/services>

import yumemi/io.{type Context, type Promise}

/// A read-boundary call.
pub opaque type Read(value) {
  Read(run: fn(Context) -> Promise(value))
}

/// A write-boundary call.
pub opaque type Write(value) {
  Write(run: fn(Context) -> Promise(value))
}

/// Wraps a function as a read call.
pub fn read(run: fn(Context) -> Promise(value)) -> Read(value) {
  Read(run)
}

/// Wraps a function as a write call.
pub fn write(run: fn(Context) -> Promise(value)) -> Write(value) {
  Write(run)
}

/// Runs a read call.
pub fn run_read(call: Read(value), context: Context) -> Promise(value) {
  call.run(context)
}

/// Runs a write call.
pub fn run_write(call: Write(value), context: Context) -> Promise(value) {
  call.run(context)
}
