//// IdP コア SQL 辞書(F6 で拡張)。

import yumemi/gen/model.{type App}

/// コア SQL エントリ `(key, sql)` の一覧。
pub fn entries(_app: App) -> List(#(String, String)) {
  []
}
