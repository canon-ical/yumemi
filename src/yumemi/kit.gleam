//// `yumemi kit` と `yumemi gear` のコマンド(0.16.0 K1b・G2、`_drafts/yumemi-kit/design.v0.md` の「マシンの中の kit の
//// 置き場と yumemi のコマンド」、`_drafts/yumemi-lambda/design.v0.md` の「gear ── 印と出どころは kit に揃え…」)。
////
//// 置き場は `~/.yumemi/`(`YUMEMI_HOME` で替えられる)で、yumemi に依存する Gleam package。kit は `kits/<name>/`、gear は
//// `gears/<name>/` に 1 つずつ置き、各 kit・gear は自分の git リポ。コマンドは置き場で
//// `gleam run -m yumemi/kit -- <面の dir> kit|gear <動詞> …` を呼ぶ 1 行の shell の包み(`wrapper`)から走る。面(gear なら
//// app)の dir は包みが `cd` の前の `$PWD` で渡す。
////
//// kit と gear は動詞の手続きを種(`Kind`)を引数にした 1 本で持つ。違うのは印(`[yumemi] kit = true`・`gear = true`)・
//// 置き場の dir・check の中身(kit は生成器の kit の段、gear は `yumemi/gen/gear` の gear の条文)と、文言の語(足す先は
//// kit なら面、gear ならアプリ)と雛形(kit だけ `src/escapes/`)だけ。
////
//// 最初の 1 回(`yumemi kit init` に当たる手順、`init_steps`):置き場の dir に yumemi への依存だけの `gleam.toml` を
//// 置いて `gleam deps download`、包みを shell の rc に足す。置き場の lock の yumemi がコマンドの版を決める。
////
//// exit:0 は済んだ、1 は止めた(理由と次の手を出す)、2 は使い方の誤り。`check` は生成器の段の exit
//// (0・3・4・5)をそのまま返す。

import argv
import gleam/int
import gleam/io
import gleam/list
import gleam/result
import gleam/string
import simplifile
import yumemi/new
import yumemi/new/template

/// コマンドの種。
pub type Kind {
  Kit
  Gear
}

pub fn main() {
  case argv.load().arguments {
    [cwd, "new", ..rest] -> halt(new.run(absolute(cwd), home(), rest))
    [cwd, "kit", ..rest] -> halt(run(Kit, absolute(cwd), home(), rest))
    [cwd, "gear", ..rest] -> halt(run(Gear, absolute(cwd), home(), rest))
    _ -> {
      io.println_error(usage())
      halt(2)
    }
  }
}

/// 置き場の dir の実体の path。包みが `${YUMEMI_HOME:-$HOME/.yumemi}` へ `cd` してから走らせるので、process の cwd が
/// 置き場(場所を決めるのは包みの 1 か所)。
pub fn home() -> String {
  real(".")
}

/// `yumemi` の 1 行の shell の包み。`cd` の前に `$PWD` を引数の頭に積み、置き場で `yumemi/kit` を呼ぶ。
pub fn wrapper() -> String {
  "yumemi() { set -- \"$PWD\" \"$@\"; (cd \"${YUMEMI_HOME:-$HOME/.yumemi}\" && gleam run --no-print-progress -m yumemi/kit -- \"$@\"); }"
}

/// `yumemi kit init` に当たる最初の 1 回の手順(README に載せる形)。`minor` は yumemi の要求(`>= 0.16.0 and < 0.17.0`)。
pub fn init_steps(minor: String) -> String {
  "mkdir -p ~/.yumemi/kits ~/.yumemi/src && cd ~/.yumemi\n"
  <> "printf 'name = \"yumemi_home\"\\nversion = \"0.1.0\"\\ntarget = \"javascript\"\\n\\n[dependencies]\\nyumemi = \""
  <> minor
  <> "\"\\n' > gleam.toml\n"
  <> "gleam deps download\n"
  <> "echo '"
  <> wrapper()
  <> "' >> ~/.bashrc"
}

pub fn usage() -> String {
  new.usage() <> verbs(Kit) <> verbs(Gear) <> wrapper_usage()
}

fn usage_of(kind: Kind) -> String {
  verbs(kind) <> wrapper_usage()
}

fn verbs(kind: Kind) -> String {
  let w = word(kind)
  let a = a_host(kind)
  let line = fn(left, right) {
    "  " <> string.pad_end(w <> " " <> left, 28, " ") <> right <> "\n"
  }
  "Usage: yumemi "
  <> w
  <> " <new|publish|add|update|remove|list|check> …\n"
  <> line("new <name>", case kind {
    Kit -> "scaffold a kit in your place"
    Gear ->
      "scaffold a gear in your place (no targets: it must run on every target)"
  })
  <> line("check [<name>]", case kind {
    Kit -> "run yumemi's kit checks on it"
    Gear -> "run yumemi's gear checks on it (articles 54–57, without an app)"
  })
  <> line("publish <name>", "check, then push to your own git (origin)")
  <> line(
    "add <name> [--git]",
    "in "
      <> a
      <> ": add the "
      <> w
      <> " (absolute path, or your origin pinned to a commit sha)",
  )
  <> line(
    "add <url>",
    "take someone's published "
      <> w
      <> " into your place, check it, then add it",
  )
  <> line(
    "update <name>",
    "in " <> a <> ": move a git " <> w <> " to the " <> w <> "'s current commit",
  )
  <> line(
    "remove <name>",
    "in " <> a <> ": drop the " <> w <> " (your place keeps it)",
  )
  <> line("list", "your " <> w <> "s, their yumemi requirement, the last check")
}

fn wrapper_usage() -> String {
  "The yumemi command (first time only, in your shell's rc):\n  " <> wrapper()
}

/// `args` は `kit`・`gear` の後の語。`cwd` は面(gear ならアプリ)の dir(包みが渡した `$PWD`)の絶対 path。
pub fn run(kind: Kind, cwd: String, home: String, args: List(String)) -> Int {
  case args {
    ["new", name] -> new(kind, home, name)
    ["publish", name] -> publish(kind, home, name)
    ["add", target] -> add(kind, cwd, home, target, False)
    ["add", target, "--git"] | ["add", "--git", target] ->
      add(kind, cwd, home, target, True)
    ["update", name] -> update(kind, cwd, home, name)
    ["remove", name] -> remove(kind, cwd, home, name)
    ["list"] -> list_kits(kind, home)
    ["check"] -> check_here_or_all(kind, cwd, home)
    ["check", name] -> check_named(kind, home, name)
    _ -> {
      io.println_error(usage_of(kind))
      2
    }
  }
}

// ── 種で違う所 ────────────────────────────────────────────────────────────────────

/// 種の語(コマンドの語・印の鍵・文言)。
pub fn word(kind: Kind) -> String {
  case kind {
    Kit -> "kit"
    Gear -> "gear"
  }
}

/// 足す先の呼び名。
fn host(kind: Kind) -> String {
  case kind {
    Kit -> "face"
    Gear -> "app"
  }
}

/// 足す先の呼び名に不定冠詞を付けたもの。
fn a_host(kind: Kind) -> String {
  case kind {
    Kit -> "a face"
    Gear -> "an app"
  }
}

/// 置き場の中の dir(`kits`・`gears`)。
fn folder(kind: Kind) -> String {
  word(kind) <> "s"
}

/// check の結果を残す dir。kit は k1b の `checks/` のまま、gear は名が kit と重なっても混ざらないよう別の dir。
fn checks_dir(kind: Kind) -> String {
  case kind {
    Kit -> "checks"
    Gear -> "gear-checks"
  }
}

/// check の中身:kit は生成器の kit の段、gear は gear の条文の段。どちらも kit・gear の dir で、その lock の yumemi で走る。
fn stage(kind: Kind) -> List(String) {
  case kind {
    Kit -> ["run", "-m", "yumemi/gen", "--", "--kit", "."]
    Gear -> ["run", "-m", "yumemi/gen/gear", "--", "--gear", "."]
  }
}

// ── 動詞 ─────────────────────────────────────────────────────────────────────────

fn new(kind: Kind, home: String, name: String) -> Int {
  let dir = kit_dir(kind, home, name)
  case valid_name(name), simplifile.is_directory(dir), home_requirement(home) {
    False, _, _ -> stop(bad_name(kind, name))
    _, Ok(True), _ -> stop(dir <> " already exists")
    _, _, Error(text) -> stop(text)
    True, _, Ok(requirement) -> {
      let files = [
        #("gleam.toml", package_toml(kind, name, requirement)),
        #(".gitignore", "build/\n"),
        #("src/" <> name <> "/.gitkeep", ""),
        ..case kind {
          Kit -> [#("src/escapes/.gitkeep", "")]
          Gear -> []
        }
      ]
      let written =
        list.try_each(files, fn(file) {
          let full = dir <> "/" <> file.0
          use _ <- result.try(simplifile.create_directory_all(parent(full)))
          simplifile.write(full, file.1)
        })
      case written, git(dir, ["init", "-q", "-b", "main"]) {
        Error(error), _ ->
          stop(
            "cannot write " <> dir <> ": " <> simplifile.describe_error(error),
          )
        _, Error(text) -> stop("git init failed in " <> dir <> ": " <> text)
        Ok(_), Ok(_) -> {
          io.println("Created " <> dir <> " (yumemi " <> requirement <> ")")
          io.println(case kind {
            Kit ->
              "Next: write Gleam in src/"
              <> name
              <> "/ and escapes in src/escapes/, then run yumemi kit check "
              <> name
            Gear ->
              "Next: write Gleam in src/"
              <> name
              <> "/ (JS only through the target contract), then run yumemi gear check "
              <> name
          })
          0
        }
      }
    }
  }
}

fn publish(kind: Kind, home: String, name: String) -> Int {
  use dir <- with_kit(kind, home, name)
  case git(dir, ["remote", "get-url", "origin"]) {
    Error(_) ->
      stop(
        name
        <> " has no origin. Make a repo on your own git and add it before you publish:\n  git -C "
        <> dir
        <> " remote add origin <your git URL>",
      )
    Ok(origin) ->
      case
        git(dir, ["rev-parse", "HEAD"]),
        git(dir, ["symbolic-ref", "-q", "--short", "HEAD"])
      {
        Error(_), _ ->
          stop(
            name
            <> " has no commit. Commit in git -C "
            <> dir
            <> " before you publish",
          )
        _, Error(_) ->
          stop(
            name
            <> "'s HEAD is not on a branch (detached). Go back to a branch before you publish",
          )
        Ok(_), Ok(branch) ->
          case check_kit(kind, home, name, dir) {
            0 ->
              case
                git(dir, ["status", "--porcelain", "--untracked-files=all"])
              {
                Ok("") ->
                  case run_shown("git", ["push", "-u", "origin", branch], dir) {
                    0 -> {
                      io.println(
                        "Published: "
                        <> name
                        <> " -> "
                        <> origin
                        <> " "
                        <> branch,
                      )
                      0
                    }
                    code ->
                      stop("git push stopped with exit " <> int.to_string(code))
                  }
                Ok(changes) ->
                  stop(
                    name
                    <> " has uncommitted changes (including what check rewrote). Commit them before you publish:\n"
                    <> changes,
                  )
                Error(text) -> stop(text)
              }
            code -> {
              io.println_error(
                "Stopped: "
                <> name
                <> " does not pass check (exit "
                <> int.to_string(code)
                <> "); not published",
              )
              code
            }
          }
      }
  }
}

fn add(
  kind: Kind,
  cwd: String,
  home: String,
  target: String,
  by_git: Bool,
) -> Int {
  use face <- with_face(kind, cwd, home)
  case is_url(target) {
    True -> add_url(kind, face, home, target, by_git)
    False -> {
      use dir <- with_kit(kind, home, target)
      case dependency_line(face.1, target) {
        Ok(_) -> stop(already(kind, target))
        Error(_) -> {
          use line <- with_line(kind, home, target, dir, by_git)
          write_face(
            kind,
            face,
            dependency_add(face.1, target, line),
            target,
            line,
          )
        }
      }
    }
  }
}

fn already(kind: Kind, name: String) -> String {
  name
  <> " is already in the "
  <> host(kind)
  <> "'s gleam.toml. To move it, run yumemi "
  <> word(kind)
  <> " update "
  <> name
}

/// 他人が出した kit・gear を置き場に clone して自分の物にし(`[yumemi] from` に元の URL と commit)、check を通してから面に書く。
fn add_url(
  kind: Kind,
  face: #(String, String),
  home: String,
  url: String,
  by_git: Bool,
) -> Int {
  let w = word(kind)
  let place = home <> "/" <> folder(kind)
  let incoming = place <> "/.incoming"
  let _ = simplifile.delete(incoming)
  let _ = simplifile.create_directory_all(place)
  // 面で打った相対 path(`../kit_x`)は面の dir から解く。記録する URL から認証情報を落とす。
  let url = case local_path(url) {
    True -> resolve(face.0, url)
    False -> url
  }
  let shown = strip_credentials(url)
  case git(place, ["clone", "-q", "--", url, incoming]) {
    Error(text) -> stop("cannot clone " <> shown <> ": " <> text)
    Ok(_) -> {
      let toml = simplifile.read(incoming <> "/gleam.toml") |> result.unwrap("")
      let name = package_name(toml)
      let dir = kit_dir(kind, home, name)
      case
        is_marked(kind, toml),
        valid_name(name),
        simplifile.is_directory(dir)
      {
        False, _, _ ->
          drop_incoming(
            incoming,
            shown
              <> " is not a "
              <> w
              <> " (its gleam.toml has no [yumemi] "
              <> w
              <> " = true)",
          )
        _, False, _ -> drop_incoming(incoming, bad_name(kind, name))
        _, _, Ok(True) ->
          drop_incoming(
            incoming,
            name <> " is already in your place (" <> dir <> "); not taken",
          )
        True, True, _ -> {
          let commit = git(incoming, ["rev-parse", "HEAD"]) |> result.unwrap("")
          let toml =
            table_set(
              toml,
              "yumemi",
              "from",
              "from = " <> quote(shown <> "@" <> commit),
            )
          let taken =
            rename(incoming, dir)
            && simplifile.write(dir <> "/gleam.toml", toml) == Ok(Nil)
          let committed =
            taken
            && git(dir, ["remote", "remove", "origin"]) |> result.is_ok
            && git(dir, [
              "commit",
              "-q",
              "-am",
              "yumemi " <> w <> " add: from " <> shown <> "@" <> commit,
            ])
            |> result.is_ok
          case taken, committed {
            False, _ -> drop_incoming(incoming, "cannot put it at " <> dir)
            _, False ->
              stop(
                "cannot commit the from of "
                <> dir
                <> " (check your git name and email)",
              )
            True, True -> {
              io.println(
                "Took into your place: "
                <> dir
                <> " (from "
                <> shown
                <> "@"
                <> commit
                <> ")",
              )
              case check_kit(kind, home, name, dir) {
                0 -> {
                  // check の間に面の gleam.toml が直されても消さないよう、書く前に読み直す。
                  use face <- with_face(kind, face.0, home)
                  case dependency_line(face.1, name) {
                    Ok(_) -> stop(already(kind, name))
                    Error(_) -> {
                      use line <- with_line(kind, home, name, dir, by_git)
                      write_face(
                        kind,
                        face,
                        dependency_add(face.1, name, line),
                        name,
                        line,
                      )
                    }
                  }
                }
                code -> {
                  io.println_error(
                    "Stopped: "
                    <> name
                    <> " does not pass check (exit "
                    <> int.to_string(code)
                    <> "); not written to the "
                    <> host(kind)
                    <> ". Fix the "
                    <> w
                    <> " in your place, then run yumemi "
                    <> w
                    <> " add "
                    <> name,
                  )
                  code
                }
              }
            }
          }
        }
      }
    }
  }
}

fn update(kind: Kind, cwd: String, home: String, name: String) -> Int {
  use face <- with_face(kind, cwd, home)
  case dependency_line(face.1, name) {
    Error(_) ->
      stop(
        name
        <> " is not in the [dependencies] of the "
        <> host(kind)
        <> "'s gleam.toml. To add it, run yumemi "
        <> word(kind)
        <> " add "
        <> name,
      )
    Ok(old) -> {
      use dir <- with_kit(kind, home, name)
      case dependency_source(old) {
        Path ->
          case inline_string(old, "path") == Ok(dir) {
            True -> {
              io.println(
                name
                <> " is a path dependency and reads the working tree in your place; nothing to rewrite",
              )
              0
            }
            False -> stop(not_home_kit(kind, name, old))
          }
        Git -> {
          use line <- with_line(kind, home, name, dir, True)
          case
            line == string.trim(old),
            inline_string(old, "git") == inline_string(line, "git")
          {
            True, _ -> {
              io.println(
                name
                <> " is already at the current commit of the "
                <> word(kind)
                <> " in your place",
              )
              0
            }
            False, False -> stop(not_home_kit(kind, name, old))
            False, True ->
              write_face(
                kind,
                face,
                dependency_replace(face.1, name, line),
                name,
                line,
              )
          }
        }
        Other ->
          stop(
            "the line of "
            <> name
            <> " is neither path nor git ("
            <> string.trim(old)
            <> "); a "
            <> word(kind)
            <> " never comes from Hex",
          )
      }
    }
  }
}

fn remove(kind: Kind, cwd: String, home: String, name: String) -> Int {
  use face <- with_face(kind, cwd, home)
  case dependency_line(face.1, name) {
    Error(_) ->
      stop(
        name
        <> " is not in the [dependencies] of the "
        <> host(kind)
        <> "'s gleam.toml",
      )
    Ok(line) ->
      case dependency_source(line) {
        Path ->
          case inline_string(line, "path") == Ok(kit_dir(kind, home, name)) {
            True -> remove_line(kind, face, name)
            False -> stop(not_home_kit(kind, name, line))
          }
        Git -> remove_line(kind, face, name)
        Other -> stop(not_home_kit(kind, name, line))
      }
  }
}

fn remove_line(kind: Kind, face: #(String, String), name: String) -> Int {
  case dependency_remove(face.1, name) {
    Error(text) -> stop(text)
    Ok(toml) ->
      case simplifile.write(face.0 <> "/gleam.toml", toml) {
        Ok(_) -> {
          io.println(
            "Removed " <> name <> " (your place keeps the " <> word(kind) <> ")",
          )
          0
        }
        Error(error) ->
          stop(
            "cannot write "
            <> face.0
            <> "/gleam.toml: "
            <> simplifile.describe_error(error),
          )
      }
  }
}

fn list_kits(kind: Kind, home: String) -> Int {
  let place = home <> "/" <> folder(kind)
  case child_dirs(place) {
    [] -> {
      io.println(
        "No "
        <> word(kind)
        <> "s in your place ("
        <> place
        <> "). To make one, run yumemi "
        <> word(kind)
        <> " new <name>",
      )
      0
    }
    names -> {
      list.each(names, fn(name) {
        let dir = kit_dir(kind, home, name)
        let toml = simplifile.read(dir <> "/gleam.toml") |> result.unwrap("")
        let requirement = case dependency_line(toml, "yumemi") {
          Ok(line) -> dependency_value(line) |> unquote
          Error(_) -> "(no yumemi requirement)"
        }
        io.println(
          name
          <> "  yumemi "
          <> requirement
          <> "  check: "
          <> last_check(kind, home, name, dir),
        )
      })
      0
    }
  }
}

fn check_here_or_all(kind: Kind, cwd: String, home: String) -> Int {
  let toml = simplifile.read(cwd <> "/gleam.toml") |> result.unwrap("")
  case is_marked(kind, toml) {
    True -> check_kit(kind, home, package_name(toml), cwd)
    False ->
      case child_dirs(home <> "/" <> folder(kind)) {
        [] ->
          stop(
            "no "
            <> word(kind)
            <> "s in your place, and the current dir is not a "
            <> word(kind),
          )
        names ->
          list.fold(names, 0, fn(worst, name) {
            int.max(
              worst,
              check_kit(kind, home, name, kit_dir(kind, home, name)),
            )
          })
      }
  }
}

fn check_named(kind: Kind, home: String, name: String) -> Int {
  use dir <- with_kit(kind, home, name)
  check_kit(kind, home, name, dir)
}

/// kit・gear の dir で check の段を走らせ、出力をそのまま流して exit を返す。置き場の物なら結果を残す。
fn check_kit(kind: Kind, home: String, name: String, dir: String) -> Int {
  io.println("check: " <> name <> " (" <> dir <> ")")
  let code = run_shown("gleam", stage(kind), dir)
  case dir == kit_dir(kind, home, name) {
    True -> {
      let commit = git(dir, ["rev-parse", "HEAD"]) |> result.unwrap("")
      let _ = simplifile.create_directory_all(home <> "/" <> checks_dir(kind))
      let _ =
        simplifile.write(
          home <> "/" <> checks_dir(kind) <> "/" <> name,
          "exit " <> int.to_string(code) <> "\ncommit " <> commit <> "\n",
        )
      Nil
    }
    False -> Nil
  }
  code
}

fn last_check(kind: Kind, home: String, name: String, dir: String) -> String {
  case simplifile.read(home <> "/" <> checks_dir(kind) <> "/" <> name) {
    Error(_) -> "none"
    Ok(text) -> {
      let fields =
        string.split(text, "\n")
        |> list.filter_map(fn(line) { string.split_once(line, " ") })
      let code = list.key_find(fields, "exit") |> result.unwrap("?")
      let commit = list.key_find(fields, "commit") |> result.unwrap("")
      let now = git(dir, ["rev-parse", "HEAD"]) |> result.unwrap("")
      let said = case code {
        "0" -> "passed"
        _ -> "stopped"
      }
      said
      <> " (exit "
      <> code
      <> ", "
      <> short(commit)
      <> ")"
      <> case commit == now {
        True -> ""
        False -> ", with newer commits since"
      }
    }
  }
}

// ── 面に書く行 ──────────────────────────────────────────────────────────────────────

/// 置き場の kit・gear を面に書く行。path は置き場の絶対 path、git は origin と今の commit の sha(branch の名は書かない)。
fn with_line(
  kind: Kind,
  home: String,
  name: String,
  dir: String,
  by_git: Bool,
  next: fn(String) -> Int,
) -> Int {
  case by_git {
    False ->
      next(name <> " = { path = " <> quote(kit_dir(kind, home, name)) <> " }")
    True ->
      case
        git(dir, ["remote", "get-url", "origin"]),
        git(dir, ["rev-parse", "HEAD"])
      {
        Error(_), _ ->
          stop(
            name
            <> " has no origin. To write it with --git, add an origin and run yumemi "
            <> word(kind)
            <> " publish "
            <> name,
          )
        _, Error(_) -> stop(name <> " has no commit")
        Ok(origin), Ok(commit) ->
          case
            origin == strip_credentials(origin),
            git(dir, [
              "branch",
              "-r",
              "--list",
              "origin/*",
              "--contains",
              commit,
            ])
          {
            False, _ ->
              stop(
                "the origin URL of "
                <> name
                <> " holds credentials; not written to the "
                <> host(kind)
                <> "'s gleam.toml (keep credentials in git's credential helper)",
              )
            _, Ok("") | _, Error(_) ->
              stop(
                "the current commit "
                <> short(commit)
                <> " of "
                <> name
                <> " is not on origin. First run yumemi "
                <> word(kind)
                <> " publish "
                <> name,
              )
            True, Ok(_) ->
              next(
                name
                <> " = { git = "
                <> quote(origin)
                <> ", ref = "
                <> quote(commit)
                <> " }",
              )
          }
      }
  }
}

fn write_face(
  kind: Kind,
  face: #(String, String),
  edited: Result(String, String),
  name: String,
  line: String,
) -> Int {
  case edited {
    Error(text) -> stop(text)
    Ok(toml) ->
      case simplifile.write(face.0 <> "/gleam.toml", toml) {
        Ok(_) -> {
          io.println("Wrote: " <> line)
          io.println(case kind {
            Kit ->
              "Next: run gleam build in the face (the generator in the face's lock generates as before), and import "
              <> name
            Gear ->
              "Next: run gleam build and the generator in the app (the app's generator applies the gear's articles 53–57), and import "
              <> name
          })
          0
        }
        Error(error) ->
          stop(
            "cannot write "
            <> face.0
            <> "/gleam.toml: "
            <> simplifile.describe_error(error),
          )
      }
  }
}

// ── gleam.toml の 1 行の読み書き(ほかの行・並び・コメントは 1 字も変えない)─────────────────────────

pub type Source {
  Path
  Git
  Other
}

/// `[dependencies]` の表の中の `name` の行(元の字のまま)。
pub fn dependency_line(toml: String, name: String) -> Result(String, Nil) {
  let lines = string.split(toml, "\n")
  use #(start, end) <- result.try(find_table(lines, "dependencies"))
  use index <- result.try(find_key(lines, start, end, name))
  list.drop(lines, index) |> list.first
}

/// `[dependencies]` の表の最後の鍵の行の後に `line` を 1 行足す。表が無ければ末尾に表ごと足す。既にあれば止める。
pub fn dependency_add(
  toml: String,
  name: String,
  line: String,
) -> Result(String, String) {
  case dependency_line(toml, name) {
    Ok(_) -> Error(name <> " is already in [dependencies]")
    Error(_) -> Ok(table_set(toml, "dependencies", name, line))
  }
}

/// `[dependencies]` の `name` の行を `line` に替える。無ければ止める。
pub fn dependency_replace(
  toml: String,
  name: String,
  line: String,
) -> Result(String, String) {
  case dependency_line(toml, name) {
    Error(_) -> Error(name <> " is not in [dependencies]")
    Ok(_) -> Ok(table_set(toml, "dependencies", name, line))
  }
}

/// `[dependencies]` の `name` の行を消す。無ければ止める。
pub fn dependency_remove(toml: String, name: String) -> Result(String, String) {
  let lines = string.split(toml, "\n")
  let found = {
    use #(start, end) <- result.try(find_table(lines, "dependencies"))
    find_key(lines, start, end, name)
  }
  case found {
    Error(_) ->
      Error(name <> " is not in the [dependencies] of the face's gleam.toml")
    Ok(index) ->
      Ok(
        list.append(list.take(lines, index), list.drop(lines, index + 1))
        |> string.join("\n"),
      )
  }
}

/// `[table]` の `key` の行を `line` にする。無ければ表の最後の鍵の行の後に、表も無ければ末尾に表ごと足す。
pub fn table_set(
  toml: String,
  table: String,
  key: String,
  line: String,
) -> String {
  let lines = string.split(toml, "\n")
  let line = case string.contains(toml, "\r\n") {
    True -> line <> "\r"
    False -> line
  }
  case find_table(lines, table) {
    Ok(#(start, end)) ->
      case find_key(lines, start, end, key) {
        Ok(index) ->
          list.flatten([
            list.take(lines, index),
            [line],
            list.drop(lines, index + 1),
          ])
          |> string.join("\n")
        Error(_) -> {
          let after = last_key(lines, start, end)
          list.flatten([
            list.take(lines, after + 1),
            [line],
            list.drop(lines, after + 1),
          ])
          |> string.join("\n")
        }
      }
    Error(_) -> {
      let #(line, newline) = case string.contains(toml, "\r\n") {
        True -> #(string.drop_end(line, 1), "\r\n")
        False -> #(line, "\n")
      }
      let body = case string.ends_with(toml, "\n") || toml == "" {
        True -> toml
        False -> toml <> newline
      }
      body <> newline <> "[" <> table <> "]" <> newline <> line <> newline
    }
  }
}

pub fn dependency_source(line: String) -> Source {
  let compact = line |> string.replace(" ", "") |> string.replace("\t", "")
  case string.contains(compact, "git=\""), string.contains(compact, "path=\"") {
    True, _ -> Git
    _, True -> Path
    _, _ -> Other
  }
}

/// `[table]` の見出しの行の index と、表の終わり(次の見出しの行の index か行の数)。
fn find_table(lines: List(String), table: String) -> Result(#(Int, Int), Nil) {
  let indexed =
    list.index_map(lines, fn(line, index) { #(index, string.trim(line)) })
  use #(start, _) <- result.try(
    list.find(indexed, fn(entry) { header(entry.1) == Ok(table) }),
  )
  let end =
    indexed
    |> list.find(fn(entry) {
      entry.0 > start && string.starts_with(entry.1, "[")
    })
    |> result.map(fn(entry) { entry.0 })
    |> result.unwrap(list.length(lines))
  Ok(#(start, end))
}

/// `[name]`(後ろの空白と `#` のコメントは許す)の `name`。
fn header(trimmed: String) -> Result(String, Nil) {
  case string.starts_with(trimmed, "[") && !string.starts_with(trimmed, "[[") {
    False -> Error(Nil)
    True -> {
      use #(inside, rest) <- result.try(string.split_once(
        string.drop_start(trimmed, 1),
        "]",
      ))
      let rest = string.trim(rest)
      case rest == "" || string.starts_with(rest, "#") {
        True -> Ok(string.trim(inside))
        False -> Error(Nil)
      }
    }
  }
}

fn find_key(
  lines: List(String),
  start: Int,
  end: Int,
  key: String,
) -> Result(Int, Nil) {
  lines
  |> list.index_map(fn(line, index) { #(index, line) })
  |> list.find(fn(entry) {
    entry.0 > start && entry.0 < end && line_key(entry.1) == Ok(key)
  })
  |> result.map(fn(entry) { entry.0 })
}

/// 表の最後の鍵の行の index(鍵が無ければ見出しの行)。表の後ろの空行とコメントは次の表の物として残す。
fn last_key(lines: List(String), start: Int, end: Int) -> Int {
  lines
  |> list.index_map(fn(line, index) { #(index, line) })
  |> list.fold(start, fn(last, entry) {
    case entry.0 > start && entry.0 < end && result.is_ok(line_key(entry.1)) {
      True -> entry.0
      False -> last
    }
  })
}

/// `key = …` の行の鍵(`"key"` の引用も外す)。コメントと空行は Error。
fn line_key(line: String) -> Result(String, Nil) {
  let trimmed = string.trim(line)
  case trimmed == "" || string.starts_with(trimmed, "#") {
    True -> Error(Nil)
    False -> {
      use #(key, _) <- result.try(string.split_once(trimmed, "="))
      let key = string.trim(key)
      Ok(case string.starts_with(key, "\"") && string.ends_with(key, "\"") {
        True -> key |> string.drop_start(1) |> string.drop_end(1)
        False -> key
      })
    }
  }
}

fn dependency_value(line: String) -> String {
  case string.split_once(line, "=") {
    Ok(#(_, value)) -> string.trim(value)
    Error(_) -> string.trim(line)
  }
}

// ── kit の gleam.toml ──────────────────────────────────────────────────────────────

/// kit の雛形の gleam.toml。yumemi の要求は置き場の lock の minor 1 つ(design.v0 の「版」)。
pub fn kit_toml(name: String, requirement: String) -> String {
  package_toml(Kit, name, requirement)
}

/// gear の雛形の gleam.toml。`targets` は書かない(「宣言した全指し先」と読む。Workers の部品を使えば gear check が止める)。
pub fn gear_toml(name: String, requirement: String) -> String {
  package_toml(Gear, name, requirement)
}

fn package_toml(kind: Kind, name: String, requirement: String) -> String {
  "name = "
  <> quote(name)
  <> "\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\nyumemi = "
  <> quote(requirement)
  <> "\n\n[yumemi]\n"
  <> word(kind)
  <> " = true\n"
}

/// lock の版(`0.16.2`)から、その minor 1 つの要求(`>= 0.16.0 and < 0.17.0`)。
pub fn minor_requirement(version: String) -> Result(String, Nil) {
  new.minor_requirement(version)
}

fn home_requirement(home: String) -> Result(String, String) {
  case locked_yumemi(home) {
    "" ->
      Error(
        home
        <> "/manifest.toml has no locked yumemi. Run gleam deps download in your yumemi home first (the one-time setup)",
      )
    version ->
      minor_requirement(version)
      |> result.replace_error(
        "cannot read the yumemi version " <> version <> " locked in " <> home,
      )
  }
}

pub fn is_kit(toml: String) -> Bool {
  is_marked(Kit, toml)
}

/// gleam.toml の `[yumemi]` に種の印(`kit = true`・`gear = true`)があるか。
pub fn is_marked(kind: Kind, toml: String) -> Bool {
  let lines = string.split(toml, "\n")
  {
    use #(start, end) <- result.try(find_table(lines, "yumemi"))
    use index <- result.try(find_key(lines, start, end, word(kind)))
    use line <- result.try(list.drop(lines, index) |> list.first)
    Ok(dependency_value(line) == "true")
  }
  |> result.unwrap(False)
}

/// gleam.toml の頭(最初の表の前)の `name`。
pub fn package_name(toml: String) -> String {
  let lines = string.split(toml, "\n")
  let head = case find_first_table(lines) {
    Ok(index) -> list.take(lines, index)
    Error(_) -> lines
  }
  head
  |> list.find(fn(line) { line_key(line) == Ok("name") })
  |> result.map(fn(line) { dependency_value(line) |> unquote })
  |> result.unwrap("")
}

fn find_first_table(lines: List(String)) -> Result(Int, Nil) {
  lines
  |> list.index_map(fn(line, index) { #(index, string.trim(line)) })
  |> list.find(fn(entry) { string.starts_with(entry.1, "[") })
  |> result.map(fn(entry) { entry.0 })
}

// ── 小物 ──────────────────────────────────────────────────────────────────────────

fn with_face(
  kind: Kind,
  cwd: String,
  home: String,
  next: fn(#(String, String)) -> Int,
) -> Int {
  let h = host(kind)
  let a = a_host(kind)
  case real(cwd) == real(home), simplifile.read(cwd <> "/gleam.toml") {
    True, _ ->
      stop(
        cwd
        <> " is your yumemi home, not "
        <> a
        <> ". Run it in the "
        <> h
        <> "'s dir",
      )
    _, Error(_) ->
      stop(
        cwd
        <> " has no gleam.toml. Run it in the dir of "
        <> a
        <> " (a Gleam package)",
      )
    _, Ok(toml) ->
      case is_marked(kind, toml) {
        True ->
          stop(
            cwd
            <> " is a "
            <> word(kind)
            <> ", not "
            <> a
            <> ". Run it in the "
            <> h
            <> "'s dir",
          )
        False -> next(#(cwd, toml))
      }
  }
}

/// 置き場の kit・gear の dir。置き場に無い名は止めて、置き場の物を並べる。
fn with_kit(
  kind: Kind,
  home: String,
  name: String,
  next: fn(String) -> Int,
) -> Int {
  let w = word(kind)
  let dir = kit_dir(kind, home, name)
  let place = home <> "/" <> folder(kind)
  case valid_name(name), simplifile.read(dir <> "/gleam.toml") {
    False, _ -> stop(bad_name(kind, name))
    _, Error(_) ->
      stop(
        name
        <> " is not in your place ("
        <> place
        <> "). The "
        <> w
        <> "s in your place: "
        <> case child_dirs(place) {
          [] -> "(none)"
          names -> string.join(names, ", ")
        },
      )
    True, Ok(toml) ->
      case is_marked(kind, toml), git(dir, ["rev-parse", "--show-toplevel"]) {
        False, _ ->
          stop(dir <> "/gleam.toml has no [yumemi] " <> w <> " = true")
        True, Ok(top) if top == dir -> next(dir)
        True, _ ->
          stop(
            dir
            <> " is not its own git repo (no .git; stopped so that git does not touch the repo outside it). Run git -C "
            <> dir
            <> " init first",
          )
      }
  }
}

fn not_home_kit(kind: Kind, name: String, line: String) -> String {
  "the line of "
  <> name
  <> " does not point at the "
  <> word(kind)
  <> " in your place ("
  <> string.trim(line)
  <> "); the "
  <> host(kind)
  <> "'s shared and other dependencies are left alone"
}

/// 行の中の `key = "…"` の字(`{ path = "/k" }` の `/k`)。
pub fn inline_string(line: String, key: String) -> Result(String, Nil) {
  string.split(line, key)
  |> list.drop(1)
  |> list.find_map(fn(rest) {
    let rest = string.trim_start(rest)
    case string.starts_with(rest, "=") {
      False -> Error(Nil)
      True -> {
        let rest = rest |> string.drop_start(1) |> string.trim_start
        case string.starts_with(rest, "\"") {
          False -> Error(Nil)
          True ->
            string.split_once(string.drop_start(rest, 1), "\"")
            |> result.map(fn(pair) { pair.0 })
        }
      }
    }
  })
}

/// URL の認証情報(`https://user:token@host/…` の `user:token@`)を落とす。
pub fn strip_credentials(url: String) -> String {
  case string.split_once(url, "://") {
    Error(_) -> url
    Ok(#(scheme, rest)) -> {
      let #(authority, path) = case string.split_once(rest, "/") {
        Ok(#(authority, path)) -> #(authority, "/" <> path)
        Error(_) -> #(rest, "")
      }
      case string.split(authority, "@") |> list.reverse {
        [host, _, ..] -> scheme <> "://" <> host <> path
        _ -> url
      }
    }
  }
}

/// `://` も `git@` も持たない、面の dir から見た path か。
fn local_path(target: String) -> Bool {
  !string.contains(target, "://") && !string.starts_with(target, "git@")
}

fn drop_incoming(incoming: String, text: String) -> Int {
  let _ = simplifile.delete(incoming)
  stop(text)
}

fn git(dir: String, args: List(String)) -> Result(String, String) {
  case run_quiet("git", args, dir) {
    #(0, out, _) -> Ok(out)
    #(_, out, err) -> Error(string.trim(err <> " " <> out))
  }
}

fn stop(text: String) -> Int {
  io.println_error("Stopped: " <> text)
  1
}

fn kit_dir(kind: Kind, home: String, name: String) -> String {
  home <> "/" <> folder(kind) <> "/" <> name
}

/// Gleam の package の名(英小文字で始まり、英小文字・数字・`_`)。規則の置き場は `yumemi/new/template.package_name`。
pub fn valid_name(name: String) -> Bool {
  template.package_name(name)
}

fn bad_name(kind: Kind, name: String) -> String {
  "\""
  <> name
  <> "\" cannot name a "
  <> word(kind)
  <> " (start with a lower-case letter; use lower-case letters, digits and _)"
}

/// 名でなく取り込み元の URL か(`://`、`git@…:`、`.git` の終わり、path)。
pub fn is_url(target: String) -> Bool {
  string.contains(target, "://")
  || string.starts_with(target, "git@")
  || string.ends_with(target, ".git")
  || string.contains(target, "/")
}

fn quote(text: String) -> String {
  "\""
  <> { text |> string.replace("\\", "\\\\") |> string.replace("\"", "\\\"") }
  <> "\""
}

fn unquote(text: String) -> String {
  case string.starts_with(text, "\"") && string.ends_with(text, "\"") {
    True -> text |> string.drop_start(1) |> string.drop_end(1)
    False -> text
  }
}

fn short(commit: String) -> String {
  string.slice(commit, 0, 7)
}

fn parent(path: String) -> String {
  case string.split(path, "/") |> list.reverse {
    [_, ..rest] -> rest |> list.reverse |> string.join("/")
    [] -> path
  }
}

@external(javascript, "./gen_ffi.mjs", "locked_yumemi")
fn locked_yumemi(dir: String) -> String

@external(javascript, "./gen_ffi.mjs", "halt")
fn halt(code: Int) -> Nil

@external(javascript, "./kit_ffi.mjs", "absolute")
fn absolute(path: String) -> String

@external(javascript, "./kit_ffi.mjs", "real")
fn real(path: String) -> String

@external(javascript, "./kit_ffi.mjs", "resolve")
fn resolve(base: String, path: String) -> String

@external(javascript, "./kit_ffi.mjs", "run_shown")
fn run_shown(command: String, args: List(String), cwd: String) -> Int

@external(javascript, "./kit_ffi.mjs", "run_quiet")
fn run_quiet(
  command: String,
  args: List(String),
  cwd: String,
) -> #(Int, String, String)

@external(javascript, "./kit_ffi.mjs", "rename")
fn rename(from: String, to: String) -> Bool

@external(javascript, "./kit_ffi.mjs", "child_dirs")
fn child_dirs(dir: String) -> List(String)
