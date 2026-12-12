//// The files of a new app (`yumemi new <name>`, 0.19.0): one entry, `www`, and its frontend with one page that says
//// "Hello, world!". No backend, no database.
////
//// This module only builds text; writing the files, the directory and `git init` is `yumemi/new`. The getting-started
//// page and the demo call `files` and `next_steps` too, so the text a new app starts from lives here and nowhere else.
//// The shape is frozen after 1.0: a key added later is cheap, a key taken away breaks apps.

import gleam/list
import gleam/string

/// The `compatibility_date` of the new app's `wrangler.jsonc`.
pub const compatibility_date: String = "2026-12-01"

/// Whether `name` can name an app: a Gleam package name (a lower-case letter, then lower-case letters, digits and `_`)
/// that is not `yumemi`, `gleam` or `gleam_…`.
pub fn valid_name(name: String) -> Bool {
  package_name(name) && !reserved(name)
}

/// Whether `name` is a Gleam package name (a lower-case letter, then lower-case letters, digits and `_`).
pub fn package_name(name: String) -> Bool {
  case string.to_graphemes(name) {
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz", first)
      && list.all(rest, fn(c) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", c)
      })
    [] -> False
  }
}

/// Names an app may not take even though they are package names.
pub fn reserved(name: String) -> Bool {
  name == "yumemi" || name == "gleam" || string.starts_with(name, "gleam_")
}

/// The Gleam package of the frontend `www` (`hello` → `hello_www`).
pub fn face_package(name: String) -> String {
  name <> "_www"
}

/// The commands to run after `yumemi new <name>`, from the directory where it was run.
pub fn next_steps(name: String) -> List(String) {
  [
    "cd " <> name,
    "gleam run -m yumemi/gen -- . .",
    "cd www && gleam test",
    "npm install && npx wrangler dev",
  ]
}

/// The files of the app `name`, as `#(path relative to the app directory, content)`. `requirement` is the yumemi
/// requirement both packages write (`>= 0.19.0 and < 0.20.0`; a test may pass `{ path = "…" }` style text instead, see
/// `dependency`).
pub fn files(name: String, requirement: String) -> List(#(String, String)) {
  let face = face_package(name)
  [
    #(".gitignore", gitignore()),
    #("README.md", readme(name)),
    #("gleam.toml", package_toml(name, requirement)),
    #("src/entry.gleam", entry()),
    #("src/types.gleam", types()),
    #("www/gleam.toml", package_toml(face, requirement)),
    #("www/package.json", package_json(name)),
    #("www/wrangler.jsonc", wrangler(name)),
    #("www/src/shell.gleam", shell(name)),
    #("www/src/style.gleam", style()),
    #("www/src/layout.gleam", layout()),
    #("www/src/pages/page.gleam", page()),
    #("www/src/blocks/hello.gleam", hello()),
    #("www/test/" <> face <> "_test.gleam", test_module()),
  ]
}

/// The `yumemi = …` line's value for a requirement (`>= 0.19.0 and < 0.20.0` → `"…"`). Text that is already an
/// inline table (`{ path = "…" }`) is written as it is.
pub fn dependency(requirement: String) -> String {
  case string.starts_with(requirement, "{") {
    True -> requirement
    False -> quote(requirement)
  }
}

fn quote(text: String) -> String {
  "\""
  <> { text |> string.replace("\\", "\\\\") |> string.replace("\"", "\\\"") }
  <> "\""
}

fn gitignore() -> String {
  "build/
node_modules/
.wrangler/
"
}

fn readme(name: String) -> String {
  "# " <> name <> "

A [yumemi](https://yumemi.dev/) app: one page that says \"Hello, world!\".

```sh
" <> string.join(list.drop(next_steps(name), 1), "\n") <> "
```

Then open the address Wrangler prints. Edit `www/src/blocks/hello.gleam` and run the generator again.

- `src/entry.gleam`: who comes in, on which host. The entry `www` has its frontend in `www/`.
- `www/src/pages/page.gleam`: the page at `/`. `www/src/blocks/hello.gleam`: what it shows.
- Files under `src/gen/`, `www/src/gen/` and `www/priv/static/_yumemi/` are written by the generator. Commit them.
"
}

fn package_toml(name: String, requirement: String) -> String {
  "name = " <> quote(name) <> "
version = \"0.1.0\"
target = \"javascript\"

[dependencies]
gleam_stdlib = \">= 0.44.0 and < 2.0.0\"
yumemi = " <> dependency(requirement) <> "
"
}

fn entry() -> String {
  "//// Who comes in, on which host. The entry `www` has its pages in the frontend `www/`.

import yumemi/entry.{type Entry, All, AllPages, Anonymous, AnySubject, Http}

pub type Subject {
  Visitor
}

pub type Host {
  WwwHost
}

pub const entries: List(Entry(Subject, Host)) = [
  Http(
    name: \"www\",
    hosts: [WwwHost],
    prefix: \"/api\",
    admit: Anonymous,
    subject: AnySubject,
    services: All,
    pages: AllPages,
  ),
]
"
}

fn types() -> String {
  "//// The value types of the app (none yet). An Entity's properties take their types from here.
"
}

fn package_json(name: String) -> String {
  "{
  \"name\": \"" <> name <> "-www\",
  \"private\": true,
  \"devDependencies\": {
    \"wrangler\": \"^4\"
  }
}
"
}

fn wrangler(name: String) -> String {
  "{
  \"name\": \"" <> string.replace(name, "_", "-") <> "\",
  \"main\": \"build/dev/javascript/" <> face_package(name) <> "/gen/shell.mjs\",
  \"compatibility_date\": \"" <> compatibility_date <> "\",
  \"assets\": { \"directory\": \"priv/static\" },
  \"build\": { \"command\": \"gleam build\" }
}
"
}

fn shell(name: String) -> String {
  "//// The language, title and colours of every page.

import gleam/option.{None}
import yumemi/front/theme

pub const lang: String = \"en\"

pub const title: String = " <> quote(name) <> "

pub const theme: theme.Defaults = theme.Defaults(
  background: \"#F7F0EA\",
  text: \"#101A30\",
  accent: \"#8A63CA\",
  background_image: None,
)
"
}

fn style() -> String {
  "//// Styles the frontend shares.

import yumemi/front/css

/// The page's one area: some room around the text, and a width that reads well.
pub const page: List(css.Style) = [
  css.Space(property: css.Padding, value: css.Rem(2.0)),
  css.Space(property: css.MaxWidth, value: css.Rem(40.0)),
  css.Center,
  css.Text(
    family: css.SansSerif,
    size: css.Rem(1.0),
    weight: css.Normal,
    line_height: css.Rem(1.6),
  ),
]

pub const heading: List(css.Style) = [
  css.Text(
    family: css.SansSerif,
    size: css.Rem(2.5),
    weight: css.Bold,
    line_height: css.Rem(3.0),
  ),
]
"
}

fn layout() -> String {
  "//// The frame around every page. Its name is the frontend's name, `www`.

import gen/blocks
import gen/service
import gleam/option.{None}
import style
import yumemi/front.{type Layout, Area, Frame, Layout}
import yumemi/front/css

pub const www: Layout(service.Service, blocks.Block) = Layout(
  vars: [],
  sp: Frame(
    areas: [
      Area(
        name: \"page\",
        flow: css.Stack(gap: css.Rem(1.0)),
        pin: css.NoPin,
        style: style.page,
      ),
    ],
    placements: [],
    cols: [],
    rows: [],
    template: [],
  ),
  pc: None,
  tablet: None,
)
"
}

fn page() -> String {
  "//// The page at `/` (its path comes from its folder: `pages/about/page.gleam` would be `/about`).

import gen/blocks
import gen/service
import gleam/option.{None}
import layout
import style
import yumemi/front.{type Page, Area, Fixed, Flow, Frame, Page}
import yumemi/front/css

pub const page: Page(service.Service, blocks.Block) = Page(
  of: None,
  layout: layout.www,
  theme: None,
  vars: [],
  sp: Frame(
    areas: [
      Area(
        name: \"page\",
        flow: css.Stack(gap: css.Rem(1.0)),
        pin: css.NoPin,
        style: style.page,
      ),
    ],
    placements: [Fixed(area: \"page\", block: blocks.Hello, cell: Flow)],
    cols: [],
    rows: [],
    template: [],
  ),
  pc: None,
  tablet: None,
)
"
}

fn hello() -> String {
  "//// The block on the page at `/`. It reads no data (`In = Nil`), so the frontend needs no backend.

import style
import yumemi/front/css
import yumemi/front/el
import yumemi/front/html

pub type In =
  Nil

pub fn view(_it: In) -> el.Element {
  el.fragment([
    html.h1(css.class(style.heading), [], [el.text(\"Hello, world!\")]),
    html.p_([], [
      el.text(\"Edit www/src/blocks/hello.gleam and run the generator again.\"),
    ]),
  ])
}
"
}

fn test_module() -> String {
  "//// The hello block says \"Hello, world!\". Class names are hashes of the styles, so the test looks for the text only.

import blocks/hello
import gleam/string
import yumemi/front/el

pub fn main() {
  let html = el.to_string(hello.view(Nil))
  assert string.contains(html, \"Hello, world!\")
}
"
}
