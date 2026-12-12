//// GENERATED from entity declarations [sha256:e13f090ef0a2] — do not edit

import entity/article
import entity/category
import entity/chat
import entity/message
import entity/tag
import gen/types/category_name.{type CategoryName}
import gen/types/chat_id.{type ChatId}
import gen/types/message_id.{type MessageId}
import gen/types/slug.{type Slug}
import gen/types/tag_name.{type TagName}
import yumemi/er.{type Key}
import yumemi/io.{type Context, type Promise}

@external(javascript, "./operations_ffi.mjs", "new_id")
fn seeded_new_id(context: Context, scalar: String) -> Promise(id)

pub fn article(id: Slug) -> Key(article.Article) {
  er.key(slug.to_string(id))
}

pub fn category(id: CategoryName) -> Key(category.Category) {
  er.key(category_name.to_string(id))
}

pub fn chat(id: ChatId) -> Key(chat.Chat) {
  er.key(chat_id.to_string(id))
}

pub fn new_chat() -> fn(Context) -> Promise(ChatId) {
  fn(context) { seeded_new_id(context, "chat_id") }
}

pub fn message(id: MessageId) -> Key(message.Message) {
  er.key(message_id.to_string(id))
}

pub fn new_message() -> fn(Context) -> Promise(MessageId) {
  fn(context) { seeded_new_id(context, "message_id") }
}

pub fn tag(id: TagName) -> Key(tag.Tag) {
  er.key(tag_name.to_string(id))
}
