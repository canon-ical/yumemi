//// Status Block ── 字だけ。
import yumemi/front/el

pub type In =
  Nil

pub fn view(_it: In) -> el.Element {
  el.text("status: ok")
}
