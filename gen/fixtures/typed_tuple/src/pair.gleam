//// アプリの組の別名(B1c の `Read` の returns)。`returns` に `pair.Labelled` と書くと、別名を辿って組を列の位置で写す。

// ★ src/pair.gleam
import gleam/option.{type Option}

pub type Labelled =
  #(String, Option(Int), List(String))
