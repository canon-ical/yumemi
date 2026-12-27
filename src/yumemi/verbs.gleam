//// The vocabulary of an entity's `verbs` declaration: how each step of an entity behaves.
//// Step rules belong to the entity, not to a service or to SQL.
////
//// Reference: <https://yumemi.dev/references/model>

/// The rule of one step. `phase` is the entity's phase type.
pub type Rule(phase) {
  /// Names a step that changes values.
  Update(name: String, fields: List(String), at: Gate(phase))
  /// How a phase-advancing step bumps the version. Without it the version always bumps.
  Advance(bump: Bump(phase))
  /// Set deletion by a non-parent column; derives `delete_<entity>_by_<field>`.
  DeleteWhere(field: String)
  /// Set creation; derives `create_<entities>` taking a list of drafts.
  CreateMany
  /// Advancing every row at once. Not supported; declaring it stops the generator.
  AdvanceAll
}

/// The phases in which a step may run.
pub type Gate(phase) {
  AnyPhase
  Only(List(phase))
}

/// When a phase-advancing step bumps the version.
pub type Bump(phase) {
  Always
  BumpUnless(from: phase, to: phase)
}

/// The ordering column of a reorder declaration and the scope it reorders within.
pub opaque type Order {
  Order(field: String, within: List(String))
}

/// An order over `field`, scoped to the whole table.
pub fn order(field: String) -> Order {
  Order(field:, within: [])
}

/// Limits the reorder scope to rows sharing the given fields.
pub fn within(order: Order, fields: List(String)) -> Order {
  Order(..order, within: fields)
}
