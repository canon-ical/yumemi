# yumemi

**Have a sweet Gleam.** A declarative full-stack web framework for [Gleam](https://gleam.run) on Cloudflare Workers and AWS Lambda.

## Overview

You describe an application in five words — Entity, Property, Type, Service and Authorization — and write the logic of each Service. yumemi derives the Gleam code around that logic: types, codecs, reads, authorization checks, writes, the route table and the SQL, plus the HTTP entrance to it. The same description gives an entry an MCP endpoint.

This package, `yumemi`, is the runtime and the declaration vocabulary. It depends only on `gleam_stdlib` and `sketch`, and contains:

- **Declarations**: entities, services, `yumemi/entry`, `yumemi/server`, `yumemi/gate`, `yumemi/verbs`, `yumemi/query`, `yumemi/require`.
- **Front end**: a closed, typed HTML and CSS element tree (`yumemi/front/*`), pages and layouts (`yumemi/front`), live components and a safe run-time Markdown reader.
- **Value types**: `yumemi/time`, `yumemi/blob`, `yumemi/secret`, `yumemi/sealed`, `yumemi/party`, `yumemi/vector`.
- **Server runtime** (JavaScript): the request pipeline, the Workers and Lambda targets, the PostgreSQL drivers, the outbox, cron, blobs and sealed values.

Configuration records are opaque. Build each one with its constructor function and refine it with `with_*` builders, so new options never break existing apps:

```gleam
import yumemi/gate

pub fn gate() -> gate.Gate {
  gate.new(gate.sign_in("/auth/sign-in"))
  |> gate.with_rules([
    gate.rule([gate.Every], [
      gate.SignedIn(gate.RedirectBack(location: "/auth/sign-in", param: "back")),
    ]),
  ])
}
```

## Quick Start

Requirements: Gleam 1.14 or newer, Node.js 24 and Wrangler 4 (for Cloudflare Workers).

```sh
gleam new hello && cd hello
gleam add yumemi
gleam add --dev yumemi_gen
```

Declare the application in `src/`, then generate the code around it:

```sh
gleam run -m yumemi_gen -- . .
gleam test
```

The generator is a separate package so that its parser dependencies never reach your production dependencies. The generated modules import only `yumemi`.

## Packages

| Package | Role | Depends on |
|---|---|---|
| `yumemi` | Runtime and declaration vocabulary (this package) | `gleam_stdlib`, `sketch` |
| `yumemi_gen` | Code generator, project scaffolder, and kit / gear verifier. Add it to `[dev-dependencies]` | `yumemi` |
| `yumemi_auth` | Isolated identity provider, OAuth server and session authentication | `yumemi` |

`yumemi_gen` and `yumemi_auth` do not depend on each other.

## References

Concepts, the full declaration vocabulary, deployment targets, the database contract and the command-line reference live on the website: <https://yumemi.dev/references>

Each module of the API documentation on HexDocs links to the matching page.

## License and Security

Apache-2.0, see [LICENSE](LICENSE). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md); please do not open a public issue for them.
