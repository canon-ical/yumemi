//// `yumemi kit` のコマンド(0.16.0 K1b、`_drafts/yumemi-kit/design.v0.md` の「マシンの中の kit の置き場と yumemi のコマンド」)。
////
//// 置き場は `~/.yumemi/`(`YUMEMI_HOME` で替えられる)で、yumemi に依存する Gleam package。kit は `kits/<name>/` に
//// 1 つずつ置き、各 kit は自分の git リポ。コマンドは置き場で `gleam run -m yumemi/kit -- <面の dir> kit <動詞> …` を
//// 呼ぶ 1 行の shell の包み(`wrapper`)から走る。面の dir は包みが `cd` の前の `$PWD` で渡す。
////
//// 最初の 1 回(`yumemi kit init` に当たる手順、`init_steps`):置き場の dir に yumemi への依存だけの `gleam.toml` を
//// 置いて `gleam deps download`、包みを shell の rc に足す。置き場の lock の yumemi がコマンドの版を決める。
////
//// exit:0 は済んだ、1 は止めた(理由と次の手を出す)、2 は使い方の誤り。`kit check` は生成器の kit の段の exit
//// (0・3・4・5)をそのまま返す。

import argv
import gleam/int
import gleam/io
import gleam/list
import gleam/result
import gleam/string
import simplifile

pub fn main() {
  case argv.load().arguments {
    [cwd, "kit", ..rest] -> halt(run(absolute(cwd), home(), rest))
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
  "使い方: yumemi kit <new|publish|add|update|remove|list|check> …\n"
  <> "  kit new <name>              置き場に kit の雛形を作る\n"
  <> "  kit publish <name>          kit を check してから自分の git(origin)へ出す\n"
  <> "  kit add <name|url> [--git]  今いる面の gleam.toml に kit を足す(url は置き場に取り込んでから)\n"
  <> "  kit update <name>           今いる面の kit を置き場の kit の今の版に上げる\n"
  <> "  kit remove <name>           今いる面の依存から kit を外す(置き場の kit は消さない)\n"
  <> "  kit list                    置き場の kit と、yumemi の要求、最後の check\n"
  <> "  kit check [<name>]          kit に生成器の kit の段を当てる\n"
  <> "包み(最初の 1 回、shell の rc に):\n  "
  <> wrapper()
}

/// `args` は `kit` の後の語。`cwd` は面の dir(包みが渡した `$PWD`)の絶対 path。
pub fn run(cwd: String, home: String, args: List(String)) -> Int {
  case args {
    ["new", name] -> new(home, name)
    ["publish", name] -> publish(home, name)
    ["add", target] -> add(cwd, home, target, False)
    ["add", target, "--git"] | ["add", "--git", target] ->
      add(cwd, home, target, True)
    ["update", name] -> update(cwd, home, name)
    ["remove", name] -> remove(cwd, home, name)
    ["list"] -> list_kits(home)
    ["check"] -> check_here_or_all(cwd, home)
    ["check", name] -> check_named(home, name)
    _ -> {
      io.println_error(usage())
      2
    }
  }
}

// ── 動詞 ─────────────────────────────────────────────────────────────────────────

fn new(home: String, name: String) -> Int {
  let dir = kit_dir(home, name)
  case valid_name(name), simplifile.is_directory(dir), home_requirement(home) {
    False, _, _ -> stop(bad_name(name))
    _, Ok(True), _ -> stop(dir <> " は既にある")
    _, _, Error(text) -> stop(text)
    True, _, Ok(requirement) -> {
      let files = [
        #("gleam.toml", kit_toml(name, requirement)),
        #(".gitignore", "build/\n"),
        #("src/" <> name <> "/.gitkeep", ""),
        #("src/escapes/.gitkeep", ""),
      ]
      let written =
        list.try_each(files, fn(file) {
          let full = dir <> "/" <> file.0
          use _ <- result.try(simplifile.create_directory_all(parent(full)))
          simplifile.write(full, file.1)
        })
      case written, git(dir, ["init", "-q", "-b", "main"]) {
        Error(error), _ ->
          stop(dir <> " に書けない: " <> simplifile.describe_error(error))
        _, Error(text) -> stop(dir <> " で git init が通らない: " <> text)
        Ok(_), Ok(_) -> {
          io.println("作った: " <> dir <> "(yumemi " <> requirement <> ")")
          io.println(
            "次: src/"
            <> name
            <> "/ に Gleam、src/escapes/ に逃げ道を書き、yumemi kit check "
            <> name,
          )
          0
        }
      }
    }
  }
}

fn publish(home: String, name: String) -> Int {
  use dir <- with_kit(home, name)
  case git(dir, ["remote", "get-url", "origin"]) {
    Error(_) ->
      stop(
        name
        <> " に origin が無い。自分の git のリポを作って足してから出す:\n  git -C "
        <> dir
        <> " remote add origin <自分の git の URL>",
      )
    Ok(origin) ->
      case
        git(dir, ["rev-parse", "HEAD"]),
        git(dir, ["symbolic-ref", "-q", "--short", "HEAD"])
      {
        Error(_), _ ->
          stop(name <> " に commit が無い。git -C " <> dir <> " で commit してから出す")
        _, Error(_) ->
          stop(name <> " の HEAD が branch に無い(detached)。branch に戻してから出す")
        Ok(_), Ok(branch) ->
          case check_kit(home, name, dir) {
            0 ->
              case
                git(dir, ["status", "--porcelain", "--untracked-files=all"])
              {
                Ok("") ->
                  case run_shown("git", ["push", "-u", "origin", branch], dir) {
                    0 -> {
                      io.println(
                        "出した: " <> name <> " -> " <> origin <> " " <> branch,
                      )
                      0
                    }
                    code ->
                      stop(
                        "git push が exit " <> int.to_string(code) <> " で止まった",
                      )
                  }
                Ok(changes) ->
                  stop(
                    name
                    <> " に commit していない変更がある(check の書き直しを含む)。commit してから出す:\n"
                    <> changes,
                  )
                Error(text) -> stop(text)
              }
            code -> {
              io.println_error(
                "止める: "
                <> name
                <> " は check を通らない(exit "
                <> int.to_string(code)
                <> ")。出さない",
              )
              code
            }
          }
      }
  }
}

fn add(cwd: String, home: String, target: String, by_git: Bool) -> Int {
  use face <- with_face(cwd, home)
  case is_url(target) {
    True -> add_url(face, home, target, by_git)
    False -> {
      use dir <- with_kit(home, target)
      case dependency_line(face.1, target) {
        Ok(_) ->
          stop(
            target <> " は面の gleam.toml に既にある。上げるなら yumemi kit update " <> target,
          )
        Error(_) -> {
          use line <- with_line(home, target, dir, by_git)
          write_face(face, dependency_add(face.1, target, line), target, line)
        }
      }
    }
  }
}

/// 他人が出した kit を置き場に clone して自分の kit にし(`[yumemi] from` に元の URL と commit)、check を通してから面に書く。
fn add_url(
  face: #(String, String),
  home: String,
  url: String,
  by_git: Bool,
) -> Int {
  let incoming = home <> "/kits/.incoming"
  let _ = simplifile.delete(incoming)
  let _ = simplifile.create_directory_all(home <> "/kits")
  // 面で打った相対 path(`../kit_x`)は面の dir から解く。記録する URL から認証情報を落とす。
  let url = case local_path(url) {
    True -> resolve(face.0, url)
    False -> url
  }
  let shown = strip_credentials(url)
  case git(home <> "/kits", ["clone", "-q", "--", url, incoming]) {
    Error(text) -> stop(shown <> " を clone できない: " <> text)
    Ok(_) -> {
      let toml = simplifile.read(incoming <> "/gleam.toml") |> result.unwrap("")
      let name = package_name(toml)
      let dir = kit_dir(home, name)
      case is_kit(toml), valid_name(name), simplifile.is_directory(dir) {
        False, _, _ ->
          drop_incoming(
            incoming,
            shown <> " は kit でない(gleam.toml に [yumemi] kit = true が無い)",
          )
        _, False, _ -> drop_incoming(incoming, bad_name(name))
        _, _, Ok(True) ->
          drop_incoming(
            incoming,
            "置き場に " <> name <> " が既にある(" <> dir <> ")。取り込まない",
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
              "yumemi kit add: from " <> shown <> "@" <> commit,
            ])
            |> result.is_ok
          case taken, committed {
            False, _ -> drop_incoming(incoming, dir <> " に置けない")
            _, False -> stop(dir <> " の from を commit できない(git の名と mail を確かめる)")
            True, True -> {
              io.println(
                "置き場に取り込んだ: "
                <> dir
                <> "(from "
                <> shown
                <> "@"
                <> commit
                <> ")",
              )
              case check_kit(home, name, dir) {
                0 -> {
                  // check の間に面の gleam.toml が直されても消さないよう、書く前に読み直す。
                  use face <- with_face(face.0, home)
                  case dependency_line(face.1, name) {
                    Ok(_) ->
                      stop(
                        name
                        <> " は面の gleam.toml に既にある。上げるなら yumemi kit update "
                        <> name,
                      )
                    Error(_) -> {
                      use line <- with_line(home, name, dir, by_git)
                      write_face(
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
                    "止める: "
                    <> name
                    <> " は check を通らない(exit "
                    <> int.to_string(code)
                    <> ")。面には書かない。置き場の kit を直して yumemi kit add "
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

fn update(cwd: String, home: String, name: String) -> Int {
  use face <- with_face(cwd, home)
  case dependency_line(face.1, name) {
    Error(_) ->
      stop(
        name
        <> " は面の gleam.toml の [dependencies] に無い。足すなら yumemi kit add "
        <> name,
      )
    Ok(old) -> {
      use dir <- with_kit(home, name)
      case dependency_source(old) {
        Path ->
          case inline_string(old, "path") == Ok(dir) {
            True -> {
              io.println(name <> " は path 依存で、置き場の作業木をそのまま見る。書き換えは無い")
              0
            }
            False -> stop(not_home_kit(name, old))
          }
        Git -> {
          use line <- with_line(home, name, dir, True)
          case
            line == string.trim(old),
            inline_string(old, "git") == inline_string(line, "git")
          {
            True, _ -> {
              io.println(name <> " は既に置き場の kit の今の commit")
              0
            }
            False, False -> stop(not_home_kit(name, old))
            False, True ->
              write_face(
                face,
                dependency_replace(face.1, name, line),
                name,
                line,
              )
          }
        }
        Other ->
          stop(
            name
            <> " の行は path でも git でもない("
            <> string.trim(old)
            <> ")。kit は Hex から取らない",
          )
      }
    }
  }
}

fn remove(cwd: String, home: String, name: String) -> Int {
  use face <- with_face(cwd, home)
  let kit_line = case dependency_line(face.1, name) {
    Ok(line) ->
      case dependency_source(line) {
        Path -> inline_string(line, "path") == Ok(kit_dir(home, name))
        Git -> True
        Other -> False
      }
    Error(_) -> True
  }
  case kit_line {
    False ->
      stop(not_home_kit(
        name,
        dependency_line(face.1, name) |> result.unwrap(""),
      ))
    True -> remove_line(face, name)
  }
}

fn remove_line(face: #(String, String), name: String) -> Int {
  case dependency_remove(face.1, name) {
    Error(text) -> stop(text)
    Ok(toml) ->
      case simplifile.write(face.0 <> "/gleam.toml", toml) {
        Ok(_) -> {
          io.println("外した: " <> name <> "(置き場の kit は残す)")
          0
        }
        Error(error) ->
          stop(
            face.0 <> "/gleam.toml に書けない: " <> simplifile.describe_error(error),
          )
      }
  }
}

fn list_kits(home: String) -> Int {
  case child_dirs(home <> "/kits") {
    [] -> {
      io.println("置き場に kit が無い(" <> home <> "/kits)。作るなら yumemi kit new <name>")
      0
    }
    names -> {
      list.each(names, fn(name) {
        let dir = kit_dir(home, name)
        let toml = simplifile.read(dir <> "/gleam.toml") |> result.unwrap("")
        let requirement = case dependency_line(toml, "yumemi") {
          Ok(line) -> dependency_value(line) |> unquote
          Error(_) -> "(yumemi の要求が無い)"
        }
        io.println(
          name
          <> "  yumemi "
          <> requirement
          <> "  check: "
          <> last_check(home, name, dir),
        )
      })
      0
    }
  }
}

fn check_here_or_all(cwd: String, home: String) -> Int {
  let toml = simplifile.read(cwd <> "/gleam.toml") |> result.unwrap("")
  case is_kit(toml) {
    True -> check_kit(home, package_name(toml), cwd)
    False ->
      case child_dirs(home <> "/kits") {
        [] -> stop("置き場に kit が無く、今いる dir も kit でない")
        names ->
          list.fold(names, 0, fn(worst, name) {
            int.max(worst, check_kit(home, name, kit_dir(home, name)))
          })
      }
  }
}

fn check_named(home: String, name: String) -> Int {
  use dir <- with_kit(home, name)
  check_kit(home, name, dir)
}

/// kit の dir で生成器の kit の段を走らせ、出力をそのまま流して exit を返す。置き場の kit なら結果を `checks/<name>` に残す。
fn check_kit(home: String, name: String, dir: String) -> Int {
  io.println("check: " <> name <> "(" <> dir <> ")")
  let code =
    run_shown("gleam", ["run", "-m", "yumemi/gen", "--", "--kit", "."], dir)
  case dir == kit_dir(home, name) {
    True -> {
      let commit = git(dir, ["rev-parse", "HEAD"]) |> result.unwrap("")
      let _ = simplifile.create_directory_all(home <> "/checks")
      let _ =
        simplifile.write(
          home <> "/checks/" <> name,
          "exit " <> int.to_string(code) <> "\ncommit " <> commit <> "\n",
        )
      Nil
    }
    False -> Nil
  }
  code
}

fn last_check(home: String, name: String, dir: String) -> String {
  case simplifile.read(home <> "/checks/" <> name) {
    Error(_) -> "未"
    Ok(text) -> {
      let fields =
        string.split(text, "\n")
        |> list.filter_map(fn(line) { string.split_once(line, " ") })
      let code = list.key_find(fields, "exit") |> result.unwrap("?")
      let commit = list.key_find(fields, "commit") |> result.unwrap("")
      let now = git(dir, ["rev-parse", "HEAD"]) |> result.unwrap("")
      let said = case code {
        "0" -> "通った"
        _ -> "止まった"
      }
      said
      <> "(exit "
      <> code
      <> ", "
      <> short(commit)
      <> ")"
      <> case commit == now {
        True -> ""
        False -> " の後に commit が進んだ"
      }
    }
  }
}

// ── 面に書く行 ──────────────────────────────────────────────────────────────────────

/// 置き場の kit を面に書く行。path は置き場の kit の絶対 path、git は kit の origin と今の commit の sha(branch の名は書かない)。
fn with_line(
  home: String,
  name: String,
  dir: String,
  by_git: Bool,
  next: fn(String) -> Int,
) -> Int {
  case by_git {
    False -> next(name <> " = { path = " <> quote(kit_dir(home, name)) <> " }")
    True ->
      case
        git(dir, ["remote", "get-url", "origin"]),
        git(dir, ["rev-parse", "HEAD"])
      {
        Error(_), _ ->
          stop(
            name
            <> " に origin が無い。--git で書くには origin を足して yumemi kit publish "
            <> name,
          )
        _, Error(_) -> stop(name <> " に commit が無い")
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
                name
                <> " の origin の URL に認証情報がある。面の gleam.toml には書かない(認証は git の credential に置く)",
              )
            _, Ok("") | _, Error(_) ->
              stop(
                name
                <> " の今の commit "
                <> short(commit)
                <> " が origin に無い。先に yumemi kit publish "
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
          io.println("書いた: " <> line)
          io.println(
            "次: 面で gleam build(生成は今までどおり面の lock の生成器)。"
            <> name
            <> " を import して使う",
          )
          0
        }
        Error(error) ->
          stop(
            face.0 <> "/gleam.toml に書けない: " <> simplifile.describe_error(error),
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
    Ok(_) -> Error(name <> " は [dependencies] に既にある")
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
    Error(_) -> Error(name <> " は [dependencies] に無い")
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
    Error(_) -> Error(name <> " は面の gleam.toml の [dependencies] に無い")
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
  "name = "
  <> quote(name)
  <> "\nversion = \"0.1.0\"\ntarget = \"javascript\"\n\n[dependencies]\ngleam_stdlib = \">= 0.44.0 and < 2.0.0\"\nyumemi = "
  <> quote(requirement)
  <> "\n\n[yumemi]\nkit = true\n"
}

/// lock の版(`0.16.2`)から、その minor 1 つの要求(`>= 0.16.0 and < 0.17.0`)。
pub fn minor_requirement(version: String) -> Result(String, Nil) {
  case string.split(version, ".") {
    [major, minor, ..] -> {
      use major <- result.try(int.parse(major))
      use minor <- result.try(int.parse(minor))
      let at = fn(minor) {
        int.to_string(major) <> "." <> int.to_string(minor) <> ".0"
      }
      Ok(">= " <> at(minor) <> " and < " <> at(minor + 1))
    }
    _ -> Error(Nil)
  }
}

fn home_requirement(home: String) -> Result(String, String) {
  case locked_yumemi(home) {
    "" ->
      Error(
        home
        <> "/manifest.toml に yumemi の lock が無い。置き場で gleam deps download を先に(最初の 1 回の手順)",
      )
    version ->
      minor_requirement(version)
      |> result.replace_error(
        home <> " の yumemi の lock " <> version <> " が読めない",
      )
  }
}

pub fn is_kit(toml: String) -> Bool {
  let lines = string.split(toml, "\n")
  {
    use #(start, end) <- result.try(find_table(lines, "yumemi"))
    use index <- result.try(find_key(lines, start, end, "kit"))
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
  cwd: String,
  home: String,
  next: fn(#(String, String)) -> Int,
) -> Int {
  case real(cwd) == real(home), simplifile.read(cwd <> "/gleam.toml") {
    True, _ -> stop(cwd <> " は置き場で、面でない。面の dir で打つ")
    _, Error(_) -> stop(cwd <> " に gleam.toml が無い。面(Gleam の package)の dir で打つ")
    _, Ok(toml) ->
      case is_kit(toml) {
        True -> stop(cwd <> " は kit で、面でない。面の dir で打つ")
        False -> next(#(cwd, toml))
      }
  }
}

/// 置き場の kit の dir。置き場に無い名は止めて、置き場の kit を並べる。
fn with_kit(home: String, name: String, next: fn(String) -> Int) -> Int {
  let dir = kit_dir(home, name)
  case valid_name(name), simplifile.read(dir <> "/gleam.toml") {
    False, _ -> stop(bad_name(name))
    _, Error(_) ->
      stop(
        name
        <> " は置き場("
        <> home
        <> "/kits)に無い。置き場の kit: "
        <> case child_dirs(home <> "/kits") {
          [] -> "(無し)"
          names -> string.join(names, ", ")
        },
      )
    True, Ok(toml) ->
      case is_kit(toml), git(dir, ["rev-parse", "--show-toplevel"]) {
        False, _ -> stop(dir <> "/gleam.toml に [yumemi] kit = true が無い")
        True, Ok(top) if top == dir -> next(dir)
        True, _ ->
          stop(
            dir
            <> " は自分の git リポでない(.git が無い。外側のリポに git を掛けないよう止める)。git -C "
            <> dir
            <> " init してから",
          )
      }
  }
}

fn not_home_kit(name: String, line: String) -> String {
  name <> " の行は置き場の kit を指していない(" <> string.trim(line) <> ")。面の共有や他の依存には触らない"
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
  io.println_error("止める: " <> text)
  1
}

fn kit_dir(home: String, name: String) -> String {
  home <> "/kits/" <> name
}

/// Gleam の package の名(英小文字で始まり、英小文字・数字・`_`)。
pub fn valid_name(name: String) -> Bool {
  case string.to_graphemes(name) {
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz", first)
      && list.all(rest, fn(c) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", c)
      })
    [] -> False
  }
}

fn bad_name(name: String) -> String {
  "「" <> name <> "」は kit の名にならない(英小文字で始め、英小文字・数字・_)"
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
