import yumemi/front/el

pub type In =
  Nil

pub type Arg {
  Arg(failure: String, route: String)
}

pub fn view(_it: In, arg: Arg) -> el.Element {
  el.text(arg.failure <> arg.route)
}
