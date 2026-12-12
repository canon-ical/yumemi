//// GENERATED from entity.chat [sha256:da2c7087a47b] — do not edit

import gen/types/chat_id.{type ChatId}
import gen/types/title.{type Title}

pub type ChatDraft {
  ChatDraft(id: ChatId, title: Title)
}

pub type ChatCreated {
  ChatCreated(id: ChatId, title: Title)
}
