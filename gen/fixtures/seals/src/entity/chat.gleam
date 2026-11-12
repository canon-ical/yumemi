//// Entity Chat ── 封じの持ち主(yumemi-016-b12a の fixture)。Chat ごとに DEK を 1 本持ち、`seals` の KEK で包む。

// ★ src/entity/chat.gleam
import gen/types/chat_id.{type ChatId}
import gen/types/title.{type Title}

pub type Chat {
  Chat(id: ChatId, title: Title)
}

pub fn key(it: Chat) -> ChatId {
  it.id
}

pub const collection: String = "chats"
