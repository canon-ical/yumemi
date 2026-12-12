//// GENERATED from entity declarations / named Select values [sha256:6d2c87e680a0] — do not edit

import entity/article
import entity/category
import entity/chat
import entity/message
import entity/staff
import entity/tag
import gen/query/field
import gen/query/from
import gleam/option.{type Option}
import yumemi/er.{type Key}
import yumemi/time.{type Datetime}

/// From lives in gen/query/from. It is a separate module only to split the namespace.
pub type From =
  from.From

/// Field lives in gen/query/field.
pub type Field =
  field.Field

/// One forward arrow (child -> parent) per relation Property. At the end come the reverse arrows of Held
/// written in `with:` (parent -> a List of children).
pub type Arrow {
  ArticleToCategory
  ArticleToTags
  MessageToChat
}

pub type Operand(p) {
  Param(p)
  Num(Int)
  Str(String)
  At(Datetime)
  PhaseOfArticle(article.Phase)
  KeyOfArticle(Key(article.Article))
  KeyOfCategory(Key(category.Category))
  KeyOfChat(Key(chat.Chat))
  KeyOfMessage(Key(message.Message))
  KeyOfStaff(Key(staff.Staff))
  KeyOfTag(Key(tag.Tag))
  Col(Field)
}

pub type Cond(p) {
  CurrentVersion(Field, Field)
  Eq(Field, Operand(p))
  Ne(Field, Operand(p))
  Lt(Field, Operand(p))
  Le(Field, Operand(p))
  Gt(Field, Operand(p))
  Ge(Field, Operand(p))
  In(Field, Operand(p))
  Contains(Field, Operand(p))
  IsNull(Field)
  NotNull(Field)
  IsTrue(Field)
  EqOrNull(Field, Operand(p))
  Has(Arrow, List(Cond(p)))
  HasNone(Arrow, List(Cond(p)))
}

pub type Agg {
  Count
  Sum(Field)
  Min(Field)
  Max(Field)
  Avg(Field)
}

pub type CondAgg(p) {
  AggGt(Agg, Operand(p))
  AggGe(Agg, Operand(p))
  AggLt(Agg, Operand(p))
  AggLe(Agg, Operand(p))
  AggEq(Agg, Operand(p))
}

pub type Unit {
  Day
  Week
  Month
}

pub type Group {
  ByField(Field)
  Bucket(Field, Unit)
  Via(Arrow)
}

pub type Order(p) {
  Nearest(Field, Operand(p))
  Asc(Field)
  Desc(Field)
  AscAgg(Agg)
  DescAgg(Agg)
}

pub type Along {
  Distance
  Rank(per: Option(Group))
  Running(Agg, per: Option(Group))
}

pub type Limit(p) {
  NoLimit
  Paged(size: Operand(p), after: Operand(p))
  First(Int)
  FirstPerGroup(Int, Group)
}

/// `Pick` picks the columns to return. Write `Select` directly in `select`; a row becomes a record of the picked columns.
/// Mixing columns of a with child into `columns` makes that child a record of only the picked columns too.
pub type Select(p) {
  Select(
    from: From,
    join: List(Arrow),
    where: List(Cond(p)),
    group: List(Group),
    having: List(CondAgg(p)),
    agg: List(Agg),
    along: List(Along),
    with: List(Arrow),
    order: List(Order(p)),
    limit: Limit(p),
  )
  Pick(columns: List(Field), select: Select(p))
}
