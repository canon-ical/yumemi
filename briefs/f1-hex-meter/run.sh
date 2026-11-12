#!/bin/sh
# F1 の計測:root の `gleam test` を 1 回、shim と記録の proxy の下で回す。使い方:sh run.sh <log の dir> <port>
# 終わると <log>/test.txt・gleam.tsv(gleam の起動ごと)・proxy.tsv(CONNECT ごと)・done が残る。
set -u
root=$(cd "$(dirname "$0")/../.." && pwd)
log=$1; port=$2
mkdir -p "$log"; : > "$log/gleam.tsv"; : > "$log/proxy.tsv"; rm -f "$log/done"
node "$root/briefs/f1-hex-meter/proxy.mjs" "$port" "$log/proxy.tsv" & proxy=$!
real=$(command -v gleam)
cd "$root"
start=$(date +%s)
PATH="$root/briefs/f1-hex-meter:$PATH" F1_LOG_DIR="$log" F1_PROXY_PORT="$port" F1_REAL_GLEAM="$real" \
  gleam test > "$log/test.txt" 2>&1
echo "exit $? seconds $(( $(date +%s) - start ))" > "$log/done"
kill "$proxy"
