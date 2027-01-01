// yumemi yumemi/server — Context bridges invoked via FFI by generated `gen/connector/*.gleam`
// and `gen/reads/*.gleam`. Backed by `makeContext` in the runtime.
export const stage = (ctx, name, input) => ctx.stage(name, input);
export const read = (ctx, name, input) => ctx.read(name, input);
// Generated read bridge. Carries the owning Service as a third argument so two identically named reads
// imported from different Services do not collide in the runtime. Contexts that key by name alone
// (e.g. custom Durable Objects or test fakes) ignore the third argument.
export const read_of = (ctx, owner, name, input) => ctx.read(name, input, owner);
export const call = (ctx, name, input) => ctx.call(name, input);
export const enqueue = (ctx, kind, input) => ctx.enqueue(kind, input);
// `new_<entity>()`: allocates the next id from the request's sequence (same sequence as verb `auto_key` ids).
// `scalar` is the key value type name emitted by `gen/key.gleam`. Not available on minimal/fake contexts.
export const new_id = (ctx, scalar) => ctx.newId(scalar);
