//// Entity Message ── Chat の発言(yumemi-016-b12a の fixture)。本文は持ち主(Chat)の DEK で封じる。AAD は runtime が
//// Entity の名(`message`)と Chat の鍵と行の鍵から組む。

// ★ src/entity/message.gleam
import entity/chat.{type Chat}
import yumemi/er.{type Held}
import yumemi/sealed.{type OwnerKey, type Sealed}
import gen/types/message_id.{type MessageId}

pub type Message {
  Message(id: MessageId, chat: Held(Chat), body: Sealed(String, OwnerKey))
}

pub fn key(it: Message) -> MessageId {
  it.id
}

pub const collection: String = "messages"
