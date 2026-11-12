// yumemi-016-b14 ── `Windowed` の窓の時刻帯の名(第 82 条)。生成器の Node の Intl が読む名を返す。読めない名・時差の字(`+09:00`)は ''。
const named = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

export function zone_read(name) {
  if (!named.test(name)) return "";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return "";
  }
}
