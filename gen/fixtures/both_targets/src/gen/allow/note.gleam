//// GENERATED from allow.note [sha256:c327f898bd22] — do not edit

import yumemi/party.{type PartyId}

pub type Who {
  Anyone
  System
}

pub type At {
  AnyPhase
}

pub type Owner {
  NoOwner
}

pub type Clause {
  Clause(who: Who, at: At, owner: Owner)
}

pub type PartyActor {
  PartyActor(party: PartyId)
}

pub type SystemActor {
  SystemActor
}

pub type Actor {
  AnyActor
}

pub type AnyActor =
  Actor
