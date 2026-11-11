//// kit の lock の読み(0.16.0 K1〜K7 の下ごしらえ)。面か kit の dir の lock(`manifest.toml`)を `gen_ffi.mjs` の
//// `locked_packages` で読み、package を「yumemi の側・kit・許しの表・どれでもない」に分ける。lock の無い dir は
//// `gleam.toml` の path 依存を辿った閉包で代える。読めない package は `unreadable` を持ち、黙って落とさない。
////
//// emit/front(kit の逃げ道を client.mjs に束ねる)と kit(条文)の両方が使うので、条文の module から切り分けた。

import gleam/list
import gleam/string

/// lock の 1 つの package。`dir` は package の dir(local は path、hex・git は `<dir>/build/packages/<name>`)。
pub type Locked {
  Locked(
    name: String,
    version: String,
    /// "hex" | "git" | "local"(読めなければ "" か読めた字)
    source: String,
    dir: String,
    /// `gleam.toml` の `[yumemi] kit = true`
    kit: Bool,
    requirements: List(String),
    /// その package の `gleam.toml` の直接の依存
    dependencies: List(String),
    /// その package の yumemi の要求(版の範囲の字、"path"、"git"、無ければ "")
    yumemi_requirement: String,
    /// 読めない理由(読めたら "")
    unreadable: String,
    /// 読めない理由が「package の `gleam.toml` が無い」(`gleam deps download` の前)
    toml_missing: Bool,
  )
}

pub type Lock {
  Lock(present: Bool, packages: List(Locked))
}

/// 許しの表(0.16.0)。yumemi の保守者が中身を見て載せた一般の package(Hex)の名。足すのは yumemi の版を上げる便。
pub const allowed = ["gleam_stdlib", "gleam_json", "gleam_time"]

@external(javascript, "../../gen_ffi.mjs", "lock_entries")
fn lock_entries(
  dir: String,
) -> #(
  Bool,
  List(
    #(
      String,
      String,
      String,
      String,
      Bool,
      List(String),
      List(String),
      String,
      String,
      Bool,
    ),
  ),
)

pub fn read(dir: String) -> Lock {
  let #(present, entries) = lock_entries(dir)
  Lock(
    present: present,
    packages: list.map(entries, fn(entry) {
      let #(
        name,
        version,
        source,
        dir,
        kit,
        requirements,
        dependencies,
        yumemi_requirement,
        unreadable,
        toml_missing,
      ) = entry
      Locked(
        name: name,
        version: version,
        source: source,
        dir: dir,
        kit: kit,
        requirements: requirements,
        dependencies: dependencies,
        yumemi_requirement: yumemi_requirement,
        unreadable: unreadable,
        toml_missing: toml_missing,
      )
    }),
  )
}

/// yumemi の側:yumemi と、lock の `requirements` を yumemi から辿った閉包(yumemi 自身を含む)。
pub fn yumemi_side(lock: Lock) -> List(String) {
  closure(lock.packages, ["yumemi"], [])
}

fn closure(
  packages: List(Locked),
  queue: List(String),
  seen: List(String),
) -> List(String) {
  case queue {
    [] -> list.reverse(seen)
    [name, ..rest] ->
      case list.contains(seen, name) {
        True -> closure(packages, rest, seen)
        False -> {
          let next = case list.find(packages, fn(item) { item.name == name }) {
            Ok(found) -> found.requirements
            Error(_) -> []
          }
          closure(packages, list.append(rest, next), [name, ..seen])
        }
      }
  }
}

/// kit と認める package:`[yumemi] kit = true` があり、source が local か git で、読めたもの。
pub fn is_kit(locked: Locked) -> Bool {
  locked.kit
  && locked.unreadable == ""
  && { locked.source == "local" || locked.source == "git" }
}

pub fn kits(lock: Lock) -> List(Locked) {
  list.filter(lock.packages, is_kit)
}

/// 束ね(第 52 条)と import(第 48 条)で通す package の名:yumemi の側・kit・許しの表(Hex のもの)。
pub fn accepted(lock: Lock) -> List(String) {
  let side = yumemi_side(lock)
  lock.packages
  |> list.filter(fn(locked) {
    is_kit(locked)
    || { list.contains(side, locked.name) && side_source_ok(locked) }
    || { list.contains(allowed, locked.name) && locked.source == "hex" }
  })
  |> list.map(fn(locked) { locked.name })
  |> list.append(case lock.present {
    // lock の無い dir は yumemi の Hex の閉包が見えない。yumemi の側は yumemi 自身と、その直接の依存の名
    False -> side
    True -> []
  })
  |> list.unique
}

/// yumemi の側の package の出どころ:yumemi は local(開発の形)か hex、それ以外は hex だけ(path で差し替えた写しは通さない)。
pub fn side_source_ok(locked: Locked) -> Bool {
  case locked.name {
    "yumemi" -> locked.source == "hex" || locked.source == "local"
    _ -> locked.source == "hex"
  }
}

/// kit の逃げ道(`<kit dir>/src/escapes/*.mjs` の名)を kit ごとに。名の形が `[a-z][a-z0-9_]*` のものだけ。
pub fn kit_escapes(dir: String) -> List(#(String, List(String))) {
  read(dir)
  |> kits
  |> list.map(fn(kit) { #(kit.name, escape_names(kit.dir)) })
  |> list.filter(fn(pair) { pair.1 != [] })
  |> list.sort(fn(left, right) { string.compare(left.0, right.0) })
}

@external(javascript, "../../gen_ffi.mjs", "escape_names")
fn escape_names(dir: String) -> List(String)
