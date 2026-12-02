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

# 面の束ね(esbuild)は package の node_modules を使う。git に無いので、checkout に在るものを両方へ同じく繋ぐ
for modules in "$MUSEARCH"/*/node_modules; do
  [ -d "$modules" ] || continue
  package=$(basename "$(dirname "$modules")")
  for side in base new; do
    [ -d "$W/$side/$package" ] && [ ! -e "$W/$side/$package/node_modules" ] && ln -s "$modules" "$W/$side/$package/node_modules"
  done
done

# base: hex の 0.16.0 のまま(lock どおり)
(cd "$W/base/api" && "${WRAP[@]}" gleam run -m yumemi/gen -- . ..) > "$W/base.log" 2>&1
BASE_RC=$?
echo "base rc=$BASE_RC"

# new: yumemi を持つ全 package(api と面)の依存を新しい yumemi の path へ替え、lock を解き直す(第 41 条の lock の照らしを通す)
for toml in $(grep -l '^yumemi *=' "$W"/new/*/gleam.toml); do
  sed -i "s|^yumemi *=.*|yumemi = { path = \"$YUMEMI\" }|" "$toml"
  (cd "$(dirname "$toml")" && "${WRAP[@]}" gleam deps download) >> "$W/new-deps.log" 2>&1 \
    || echo "deps: $(dirname "$toml") で gleam deps download が失敗(new-deps.log)"
done
(cd "$W/new/api" && "${WRAP[@]}" gleam run -m yumemi/gen -- . ..) > "$W/new.log" 2>&1
NEW_RC=$?
echo "new rc=$NEW_RC"

EXCLUDES=(--exclude=build --exclude=.git --exclude=node_modules --exclude=gleam.toml --exclude=manifest.toml)
diff -r -q "${EXCLUDES[@]}" "$W/base" "$W/new" > "$W/diff.txt" 2>&1
DIFF_LINES=$(wc -l < "$W/diff.txt")
echo "diff: $DIFF_LINES 行($W/diff.txt)"

if [ "$DIFF_LINES" -ne 0 ]; then
  # base 同士の差(生成器の非決定)を切り分ける
  git -C "$MUSEARCH" worktree add --detach "$W/base2" "$COMMIT" > /dev/null 2>&1 || exit 1
  for modules in "$MUSEARCH"/*/node_modules; do
    [ -d "$modules" ] || continue
    package=$(basename "$(dirname "$modules")")
    [ -d "$W/base2/$package" ] && ln -s "$modules" "$W/base2/$package/node_modules"
  done
  (cd "$W/base2/api" && "${WRAP[@]}" gleam run -m yumemi/gen -- . ..) > "$W/base2.log" 2>&1
  echo "base2 rc=$?"
  diff -r -q "${EXCLUDES[@]}" "$W/base" "$W/base2" > "$W/diff-base.txt" 2>&1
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
