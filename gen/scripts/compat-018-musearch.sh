#!/usr/bin/env bash
# 0.18.0 の musearch の殻の照らし(契約 2026-12-02_10 の D0 §7 の Y1 の受け入れ (4))。musearch の staging を worktree に写し、
# gear の DO を app の `server.gleam` の `durable_objects` から gear heaven の `gleam.toml` へ移して、path の yumemi で `api` を
# 生成する。`api/src/gen/shell.mjs` の commit した字との差が次だけなら合格:
#
#   - 頭の hash の 1 行(`//// GENERATED from … [sha256:…]`。`server.gleam` の字が替わるので替わる)
#   - app の DO 4 つ(MusearchUserDo・MusearchChatDo・MusearchReleaseDo・MusearchSearchQuotaDo)の import 4 行と export 4 行が抜ける
#
# heaven の 2 行(`import { HeavenEgressDoAdapter } from '../../heaven/egress_do.mjs';` と
# `export const MusearchHeavenEgressDo=durableObject(HeavenEgressDoAdapter,['get']);`)は 1 字も替わらない。
#
# 生成の止め(exit 1〜4 の行)は、照らしの台の都合で出る次の 2 種だけなら合否に数えない(殻にも gear にも関わらない)。
# それ以外の止めの行が 1 つでもあれば、生成器が止めの道を通らずに落ちた(`停止コード:` の行が無い)なら不合格:
#
#   - 第 28・43 条の「file が priv/static に無い」(exit 3):面の priv/static の git に無い file(.gitignore)は worktree に写らない
#   - 面の client Out decoder の build の失敗(exit 1)のうち、kit が yumemi の旧い minor の範囲を要求するもの:生成器の作業用の
#     写しは git の kit(musearch-kit-image・ui)を git から降ろし直すので、下の範囲の書き替えが届かない(kit の範囲を上げるのは
#     musearch を 0.18 へ上げる便の仕事)
#
# 使い方: gen/scripts/compat-018-musearch.sh <musearch の checkout> <作業 dir> <新しい yumemi の dir> [commit]
#   commit の既定は origin/staging。作業 dir は空か無い dir を渡す。musearch の checkout の branch は替えない
#   (`git worktree add --detach` で写す)。worktree は残す(差を見るため)。片付けは最後に出す `git worktree remove` の 1 行
#
# 重い(musearch 1 本分の生成)ので各段を `systemd-run --user --scope -p MemoryMax=8G` で包む。
#
# 依存の解き方は compat-old-layout.sh の new の側と同じ:lock どおりに一度降ろして kit の写しを置き、木の中と降ろした写しの
# gleam.toml の yumemi の範囲を新しい版の minor(`>= 0.18.0 and < 0.19.0`)へ書き替え、yumemi を持つ package(api と面)は
# yumemi を path に替えて lock を解き直す。書き替えるのは gleam.toml と manifest.toml だけ。
set -u

if [ $# -lt 3 ]; then
  echo "使い方: $0 <musearch の checkout> <作業 dir> <新しい yumemi の dir> [commit]" >&2
  exit 2
fi
MUSEARCH=$(cd "$1" && pwd)
mkdir -p "$2"
W=$(cd "$2" && pwd)
YUMEMI=$(cd "$3" && pwd)
YUMEMI_VERSION=$(sed -n 's/^version *= *"\([0-9]*\.[0-9]*\.[0-9]*\)"$/\1/p' "$3/gleam.toml")
COMMIT=${4:-origin/staging}
WRAP=(systemd-run --user --scope -q -p MemoryMax=8G)
N="$W/new"

if [ -e "$N" ]; then
  echo "$N が既に在る(空の作業 dir を渡す)" >&2
  exit 2
fi
if ! grep -q '^name *= *"yumemi"' "$YUMEMI/gleam.toml" 2>/dev/null || [ -z "$YUMEMI_VERSION" ]; then
  echo "$YUMEMI/gleam.toml が yumemi の package でない(か version が読めない)" >&2
  exit 2
fi
NEW_MAJOR=${YUMEMI_VERSION%%.*}
NEW_MINOR=${YUMEMI_VERSION#*.}
NEW_MINOR=${NEW_MINOR%%.*}
NEW_RANGE=">= $NEW_MAJOR.$NEW_MINOR.0 and < $NEW_MAJOR.$((NEW_MINOR + 1)).0"

git -C "$MUSEARCH" worktree add --detach "$N" "$COMMIT" || exit 1

# 面の束ね(esbuild)は package の node_modules を使う。git に無いので、checkout に在るものを繋ぐ
for modules in "$MUSEARCH"/*/node_modules; do
  [ -d "$modules" ] || continue
  package=$(basename "$(dirname "$modules")")
  [ -d "$N/$package" ] && [ ! -e "$N/$package/node_modules" ] && ln -s "$modules" "$N/$package/node_modules"
done

# yumemi を持つ package(api と面)の dir
yumemi_packages() {
  local toml
  for toml in $(grep -l '^yumemi *=' "$N"/*/gleam.toml); do dirname "$toml"; done
}

# ── 1. 宣言を移す(M1 の (2) と同じ手)──────────────────────────────────────────────────
# gear heaven:[yumemi.targets.workers] の module の行の後に durable_objects の 3 行
HEAVEN="$N/gear/heaven/gleam.toml"
if ! grep -q '^module = "egress_do"$' "$HEAVEN"; then
  echo "$HEAVEN に module = \"egress_do\" の行が無い(heaven の形が設計の前提と違う)" >&2
  exit 1
fi
sed -i '/^module = "egress_do"$/a\
durable_objects = [\
  { class = "MusearchHeavenEgressDo", adapter = "HeavenEgressDoAdapter", methods = ["get"] },\
]' "$HEAVEN"

# api の server.gleam:durable_objects の const を丸ごと(`pub const durable_objects` から次の行頭の `]` まで)と、
# import の DurableObject を消す
SERVER="$N/api/src/server.gleam"
node -e '
const fs = require("fs");
const file = process.argv[1];
let text = fs.readFileSync(file, "utf8");
const start = text.indexOf("\npub const durable_objects: List(server.DurableObject) = [\n");
if (start < 0) { console.error("server.gleam に durable_objects の const が無い"); process.exit(1); }
const end = text.indexOf("\n]\n", start);
if (end < 0) { console.error("durable_objects の const の閉じが無い"); process.exit(1); }
text = text.slice(0, start) + text.slice(end + 2);
const before = text;
text = text.replace(/\bDurableObject, /, "");
if (text === before) { console.error("import の DurableObject が無い"); process.exit(1); }
if (/\bDurableObject\b/.test(text.replace(/\/\/.*$/gm, ""))) { console.error("server.gleam に DurableObject の字が残る"); process.exit(1); }
fs.writeFileSync(file, text);
' "$SERVER" || exit 1
echo "宣言を移した: gear/heaven/gleam.toml に durable_objects、api/src/server.gleam から durable_objects と import の DurableObject"

# ── 2. 依存を path の yumemi へ ───────────────────────────────────────────────────────────
for dir in $(yumemi_packages); do
  (cd "$dir" && "${WRAP[@]}" gleam deps download) >> "$W/deps.log" 2>&1 \
    || echo "deps: $dir で gleam deps download が失敗(deps.log)"
done
for toml in $(find "$N" -name gleam.toml -not -path '*/node_modules/*' -not -path '*/.git/*' \( -not -path '*/build/*' -o -path '*/build/packages/*' \)); do
  if grep -q '^yumemi *= *"' "$toml"; then
    sed -i "s|^yumemi *= *\".*\"|yumemi = \"$NEW_RANGE\"|" "$toml"
    echo "${toml#"$W"/}" >> "$W/ranges.txt"
  fi
done
echo "yumemi の範囲を \"$NEW_RANGE\" に書き替えた gleam.toml $(wc -l < "$W/ranges.txt" 2>/dev/null || echo 0) 個($W/ranges.txt)"
for dir in $(yumemi_packages); do
  sed -i "s|^yumemi *=.*|yumemi = { path = \"$YUMEMI\" }|" "$dir/gleam.toml"
  if [ -f "$dir/manifest.toml" ]; then
    sed -i -e '/^  { name = "yumemi", /d' -e "s|^yumemi *=.*|yumemi = { path = \"$YUMEMI\" }|" "$dir/manifest.toml"
  fi
  (cd "$dir" && "${WRAP[@]}" gleam deps download) >> "$W/deps.log" 2>&1 \
    || echo "deps: $dir で gleam deps download が失敗(deps.log)"
  grep -q "^  { name = \"yumemi\", .*source = \"local\", path = " "$dir/manifest.toml" 2>/dev/null \
    || echo "deps: $dir の lock の yumemi が path になっていない"
done

# ── 3. 生成 ─────────────────────────────────────────────────────────────────────────
(cd "$N/api" && "${WRAP[@]}" gleam run -m yumemi/gen -- . ..) > "$W/gen.log" 2>&1
GEN_RC=$?
echo "生成 rc=$GEN_RC($W/gen.log)"
VERSION_RE=${YUMEMI_VERSION//./\\.}
STOPS=$(grep -cE '^\[exit [1-9]' "$W/gen.log")
ENV_STATIC=$(grep -cE '^\[exit 3 宣言の不足\] .*: file が priv/static に無い\(第 (28|43) 条\)$' "$W/gen.log")
ENV_KIT=$(grep -cE "^\[exit 1 生成器の不足\] [a-z_]+: client Out decoder 用 Gleam build に失敗した .* requires yumemi >= [0-9.]+ and < [0-9.]+ - You require yumemi $VERSION_RE" "$W/gen.log")
OTHER_STOPS=$((STOPS - ENV_STATIC - ENV_KIT))
STOP_LINE=$(grep -c "^停止コード: $GEN_RC\$" "$W/gen.log")
echo "止めの行 $STOPS(台の都合:priv/static に無い $ENV_STATIC・kit の yumemi の範囲 $ENV_KIT、ほか $OTHER_STOPS)"
if [ "$OTHER_STOPS" -ne 0 ]; then
  grep -E '^\[exit [1-9]' "$W/gen.log" \
    | grep -vE '^\[exit 3 宣言の不足\] .*: file が priv/static に無い\(第 (28|43) 条\)$' \
    | grep -vE "^\[exit 1 生成器の不足\] [a-z_]+: client Out decoder 用 Gleam build に失敗した .* requires yumemi >= [0-9.]+ and < [0-9.]+ - You require yumemi $VERSION_RE" \
    | head -n 20
fi
# 生成が合格に数えられるのは rc=0 か、止めの行が台の都合の 2 種だけで、生成器が止めの道(`停止コード:` の行)で終えたとき
GEN_OK=1
if [ "$GEN_RC" -eq 0 ] || { [ "$OTHER_STOPS" -eq 0 ] && [ "$STOPS" -gt 0 ] && [ "$STOP_LINE" -eq 1 ]; }; then
  GEN_OK=0
fi

# ── 4. 殻の差 ─────────────────────────────────────────────────────────────────────────
git -C "$N" diff -U0 -- api/src/gen/shell.mjs > "$W/shell.diff"
grep '^+' "$W/shell.diff" | grep -v '^+++ ' | sed 's/^+//' > "$W/shell.added"
grep '^-' "$W/shell.diff" | grep -v '^--- ' | sed 's/^-//' > "$W/shell.removed"
HEAD_LINE='^//// GENERATED from entry\.entries / server\.gleam / framework Cloudflare adapter \[sha256:[0-9a-f]*\] — 手で編集しない$'
ADDED=$(wc -l < "$W/shell.added")
ADDED_HEAD=$(grep -c "$HEAD_LINE" "$W/shell.added")
REMOVED=$(wc -l < "$W/shell.removed")
REMOVED_HEAD=$(grep -c "$HEAD_LINE" "$W/shell.removed")
REMOVED_IMPORTS=$(grep -cE "^import \{ (UserDoAdapter|ChatDoAdapter|ReleaseDoAdapter|SearchQuotaDoAdapter) \} from '\.\./[a-z_]+\.mjs';$" "$W/shell.removed")
REMOVED_EXPORTS=$(grep -cE "^export const Musearch(User|Chat|Release|SearchQuota)Do=durableObject\((UserDoAdapter|ChatDoAdapter|ReleaseDoAdapter|SearchQuotaDoAdapter),\[" "$W/shell.removed")
SHELL="$N/api/src/gen/shell.mjs"
HEAVEN_IMPORT=$(grep -cFx "import { HeavenEgressDoAdapter } from '../../heaven/egress_do.mjs';" "$SHELL")
HEAVEN_EXPORT=$(grep -cFx "export const MusearchHeavenEgressDo=durableObject(HeavenEgressDoAdapter,['get']);" "$SHELL")
echo "殻の差: 足した $ADDED 行(頭の hash $ADDED_HEAD)、抜けた $REMOVED 行(頭の hash $REMOVED_HEAD・app の DO の import $REMOVED_IMPORTS・export $REMOVED_EXPORTS)($W/shell.diff)"
echo "heaven の行: import $HEAVEN_IMPORT・export $HEAVEN_EXPORT"
echo "ほかの生成物の差(参考。0.17.1 の client.mjs の分などが出うる、受け入れは殻だけ):"
git -C "$N" diff --stat -- . ':(exclude)*/gleam.toml' ':(exclude)*/manifest.toml' ':(exclude)gleam.toml' ':(exclude)manifest.toml' | tail -n 20

if [ "$GEN_OK" -eq 0 ] && [ "$ADDED" -eq 1 ] && [ "$ADDED_HEAD" -eq 1 ] && [ "$REMOVED" -eq 9 ] && [ "$REMOVED_HEAD" -eq 1 ] \
  && [ "$REMOVED_IMPORTS" -eq 4 ] && [ "$REMOVED_EXPORTS" -eq 4 ] && [ "$HEAVEN_IMPORT" -eq 1 ] && [ "$HEAVEN_EXPORT" -eq 1 ]; then
  echo "合格: 殻の差は頭の hash の 1 行と、app の DO の import 4 行・export 4 行が抜けることだけ。heaven の 2 行はそのまま(生成の止めは台の都合の $ENV_STATIC・$ENV_KIT 行だけ)"
  RESULT=0
else
  echo "不合格: 上の数を見る(期待は 生成 rc=0 か止めの行が台の都合の 2 種だけ、足した 1 行(頭の hash)、抜けた 9 行(頭の hash 1・import 4・export 4)、heaven の行 1・1)"
  RESULT=1
fi
echo "片付け: git -C $MUSEARCH worktree remove --force $N"
exit $RESULT
