#!/usr/bin/env bash
# 0.16.1 の旧い並びの互換の試験(N1 design §7)。musearch の移す前の staging を 2 つの worktree に置き、片方は hex の 0.16.0
# のまま(lock どおり)、もう片方は yumemi を持つ全 package(api と面)の依存を新しい yumemi の path へ替えて、同じ
# `gleam run -m yumemi/gen -- . ..` を流す。生成物の木を `diff -r` して差 0 なら合格(2 つの rc が同じで、diff の出力が空。
# `_diagnostics.txt` も含めて同じ)。
#
# 使い方: gen/scripts/compat-old-layout.sh <musearch の checkout> <作業 dir> <新しい yumemi の dir> [commit]
#   commit の既定は db9901d52(musearch の移す前の staging)。作業 dir は空か無い dir を渡す
#
# 重いので各段を `systemd-run --user --scope -p MemoryMax=8G` で包む(musearch 1 本分の生成)。worktree は残す
# (差を見るため)。片付けは最後に出す `git worktree remove` の 2 行。
#
# 両側とも、yumemi を持つ package(api と面)で生成の前に `gleam deps download` を流す(面の kit は build/packages に
# 降ろさないと第 46 条で止まる)。base は lock どおり、new は manifest.toml の yumemi の lock を外して path で解き直す。
#
# `_diagnostics.txt` は作業 dir の絶対パス(`<作業 dir>/base/` と `<作業 dir>/new/`)を載せるので、そこを `<W>/` に
# 置き換えてから比べる(並びは置き換えない。順が違えば差として出す)。生成物の本体は置き換えずに byte で比べる。
# symlink は辿らずに比べる(`.claude/agents` など、submodule の中を指す壊れた symlink を差にしない)。
#
# diff に差が出たら、base をもう 1 回流して base 同士の差を見る(生成器の非決定を切り分ける)。その結果も最後に出す。
set -u

if [ $# -lt 3 ]; then
  echo "使い方: $0 <musearch の checkout> <作業 dir> <新しい yumemi の dir> [commit]" >&2
  exit 2
fi
MUSEARCH=$(cd "$1" && pwd)
mkdir -p "$2"
W=$(cd "$2" && pwd)
YUMEMI=$(cd "$3" && pwd)
COMMIT=${4:-db9901d52}
WRAP=(systemd-run --user --scope -q -p MemoryMax=8G)

if [ -e "$W/base" ] || [ -e "$W/new" ]; then
  echo "$W/base か $W/new が既に在る(空の作業 dir を渡す)" >&2
  exit 2
fi
if ! grep -q '^name *= *"yumemi"' "$YUMEMI/gleam.toml" 2>/dev/null; then
  echo "$YUMEMI/gleam.toml が yumemi の package でない" >&2
  exit 2
fi

# 台: musearch の移す前の staging を 2 つの worktree に
git -C "$MUSEARCH" worktree add --detach "$W/base" "$COMMIT" || exit 1
git -C "$MUSEARCH" worktree add --detach "$W/new" "$COMMIT" || exit 1

# 面の束ね(esbuild)は package の node_modules を使う。git に無いので、checkout に在るものを同じく繋ぐ
link_modules() {
  local side=$1 modules package
  for modules in "$MUSEARCH"/*/node_modules; do
    [ -d "$modules" ] || continue
    package=$(basename "$(dirname "$modules")")
    [ -d "$W/$side/$package" ] && [ ! -e "$W/$side/$package/node_modules" ] && ln -s "$modules" "$W/$side/$package/node_modules"
  done
  return 0
}

# yumemi を持つ package(api と面)の dir。両側で同じ集合に deps download を流す
yumemi_packages() {
  local toml
  for toml in $(grep -l '^yumemi *=' "$W/$1"/*/gleam.toml); do dirname "$toml"; done
}

# lock どおりに依存を降ろす(base・base2)。失敗は数えて出す
deps_locked() {
  local side=$1 dir failed=0
  for dir in $(yumemi_packages "$side"); do
    (cd "$dir" && "${WRAP[@]}" gleam deps download) >> "$W/$side-deps.log" 2>&1 \
      || { echo "deps: $dir で gleam deps download が失敗($side-deps.log)"; failed=$((failed + 1)); }
  done
  return $failed
}

generate() {
  (cd "$W/$1/api" && "${WRAP[@]}" gleam run -m yumemi/gen -- . ..) > "$W/$1.log" 2>&1
}

# 生成物の木の比べ。`_diagnostics.txt` は作業 dir の絶対パスを `<W>/` に置き換えて別に比べる(順はそのまま)
EXCLUDES=(--exclude=build --exclude=.git --exclude=node_modules --exclude=gleam.toml --exclude=manifest.toml --exclude=_diagnostics.txt)
compare() {
  local a=$1 b=$2 out=$3 side
  diff -r -q --no-dereference "${EXCLUDES[@]}" "$W/$a" "$W/$b" > "$out" 2>&1
  for side in "$a" "$b"; do
    if [ -f "$W/$side/_diagnostics.txt" ]; then
      sed "s|$W/$side/|<W>/|g" "$W/$side/_diagnostics.txt" > "$W/$side.diagnostics.txt"
    else
      : > "$W/$side.diagnostics.txt"
      echo "_diagnostics.txt が $side に無い" >> "$out"
    fi
  done
  if ! cmp -s "$W/$a.diagnostics.txt" "$W/$b.diagnostics.txt"; then
    echo "_diagnostics.txt($W/ を <W>/ に置き換えて)が違う: $W/$a.diagnostics.txt $W/$b.diagnostics.txt" >> "$out"
    if cmp -s <(sort "$W/$a.diagnostics.txt") <(sort "$W/$b.diagnostics.txt"); then
      echo "  (行の集合は同じで、並びだけが違う)" >> "$out"
    fi
  fi
}

link_modules base
link_modules new

# base: hex の 0.16.0 のまま(lock どおり)
deps_locked base
generate base
BASE_RC=$?
echo "base rc=$BASE_RC"

# new: yumemi を持つ全 package(api と面)の依存を新しい yumemi の path へ替え、lock を解き直す(第 41 条の lock の照らしを通す)。
# manifest.toml の yumemi の lock(hex の 0.16.0)を残すと gleam が `== <新しい版>` と食い違って止まるので、yumemi の
# package の行を外し、[requirements] の yumemi も path に替えてから解く。他の package の lock はそのまま
for dir in $(yumemi_packages new); do
  sed -i "s|^yumemi *=.*|yumemi = { path = \"$YUMEMI\" }|" "$dir/gleam.toml"
  if [ -f "$dir/manifest.toml" ]; then
    sed -i -e '/^  { name = "yumemi", /d' -e "s|^yumemi *=.*|yumemi = { path = \"$YUMEMI\" }|" "$dir/manifest.toml"
  fi
  (cd "$dir" && "${WRAP[@]}" gleam deps download) >> "$W/new-deps.log" 2>&1 \
    || echo "deps: $dir で gleam deps download が失敗(new-deps.log)"
  grep -q "^  { name = \"yumemi\", .*source = \"local\", path = " "$dir/manifest.toml" 2>/dev/null \
    || echo "deps: $dir の lock の yumemi が path になっていない"
done
generate new
NEW_RC=$?
echo "new rc=$NEW_RC"

compare base new "$W/diff.txt"
DIFF_LINES=$(wc -l < "$W/diff.txt")
echo "diff: $DIFF_LINES 行($W/diff.txt)"

if [ "$DIFF_LINES" -ne 0 ]; then
  # base 同士の差(生成器の非決定)を切り分ける
  git -C "$MUSEARCH" worktree add --detach "$W/base2" "$COMMIT" > /dev/null 2>&1 || exit 1
  link_modules base2
  deps_locked base2
  generate base2
  echo "base2 rc=$?"
  compare base base2 "$W/diff-base.txt"
  echo "base 同士の diff: $(wc -l < "$W/diff-base.txt") 行($W/diff-base.txt)"
fi

if [ "$BASE_RC" -eq "$NEW_RC" ] && [ "$DIFF_LINES" -eq 0 ]; then
  echo "合格: rc が同じ($BASE_RC)、生成物の差 0"
  RESULT=0
else
  echo "不合格: base rc=$BASE_RC new rc=$NEW_RC diff $DIFF_LINES 行"
  RESULT=1
fi
echo "片付け: git -C $MUSEARCH worktree remove --force $W/base; git -C $MUSEARCH worktree remove --force $W/new$([ -e "$W/base2" ] && echo "; git -C $MUSEARCH worktree remove --force $W/base2")"
exit $RESULT
