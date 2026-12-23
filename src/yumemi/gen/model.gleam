//// 生成器の内部モデル。★ から読み取った事実だけを持ち、出力の判断は emit 側に置く。

import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/auth_text
import yumemi/gen/naming

/// 値型(types.gleam の `pub const <name>: Spec`)。
pub type Backing {
  StringValue
  IntValue
}

pub type ValueType {
  ValueType(
    /// "article_id"
    name: String,
    /// "ArticleId"
    type_name: String,
    /// "Uuid" / "Pattern" / "Text" / "Markdown" / "MarkdownText" / "Range" / "Url"
    spec: String,
    backing: Backing,
    /// `Range(min:, max:)` の両端。Range 以外は None。
    range: Option(#(Int, Int)),
  )
}

pub fn backing_of(spec: String) -> Backing {
  case spec {
    "Range" -> IntValue
    _ -> StringValue
  }
}

/// 型の参照。module は import の道(`gen/types/title` など)。
pub type TypeRef {
  TypeRef(
    module: Option(String),
    name: String,
    /// `Sealed(String, StaffKey)` のような型引数。Property でも落とさない。
    parameters: List(TypeShape),
  )
}

/// ★ の型を root の鍵照合に使う形。module は import 解決後の道。
pub type TypeShape {
  NamedShape(module: Option(String), name: String, parameters: List(TypeShape))
  TupleShape(List(TypeShape))
}

pub type RelKind {
  Has
  Held
  Link
  Multi
}

pub type PropKind {
  /// has / held / link / multi
  RelProp(kind: RelKind, target_module: String, target_type: String)
  /// 値(gen/types の型、framework の型、Int / Bool / String / Float)
  ValueProp(type_ref: TypeRef)
  /// 構成子を持つ sum(列は <prop>_kind + 各 payload)
  SumProp(type_ref: TypeRef, payloads: List(TypeRef))
}

pub type Prop {
  Prop(
    /// "muse"
    name: String,
    optional: Bool,
    repeated: Bool,
    kind: PropKind,
  )
}

/// Entity の `yumemi/verbs` 宣言を、生成器が検証した形で保持する。
pub type VerbRule {
  UpdateRule(name: String, fields: List(String), at: VerbGate)
  AdvanceRule(bump: VerbBump)
  DeleteWhereRule(field: String)
  CreateManyRule
  AdvanceAllRule
}

pub type VerbGate {
  AnyPhase
  Only(List(String))
}

pub type VerbBump {
  Always
  BumpUnless(from: String, to: String)
}

pub type OrderedBy {
  OrderedBy(field: String, within: List(String))
}

/// 列 1本。Field の variant 1つと SQL の 1列が同じものを指す。
pub type FieldValue {
  RelValue(target_module: String, target_type: String)
  TypeValue(type_ref: TypeRef)
  PhaseValue(module: String)
  DatetimeValue
}

pub type FieldDef {
  FieldDef(
    /// "ArticleMuse"
    name: String,
    /// "Article"
    entity_name: String,
    /// "muse_id"
    column: String,
    optional: Bool,
    repeated: Bool,
    value: FieldValue,
  )
}

pub type Entity {
  Entity(
    /// module 名。"article" / "consent_version"
    module: String,
    /// From / Field の接頭辞。module 名の PascalCase
    name: String,
    /// レコード型の名。"Article" / "ConsentVersionRow"
    type_name: String,
    /// 表の名。module 名
    table: String,
    /// 表が載る schema。`server.storage` の `InSchema` が無ければ `yumemi/schema.app`
    schema: String,
    props: List(Prop),
    fields: List(FieldDef),
    /// verb SQL だけが使う補助列(例: Sealed の `<prop>_key_id`)。
    verb_fields: List(FieldDef),
    /// Lifecycle の相。無ければ空
    phases: List(String),
    /// key 関数が返す Property の名。組なら先頭
    key_prop: String,
    /// key の列名
    key_column: String,
    /// key 関数が返す Property の全て。複合 key を先頭列へ潰さない。
    key_props: List(String),
    /// key の列の全て。`key_props` と同じ順序。
    key_columns: List(String),
    /// key / path_key の戻り型。Service Args の照合に使う。
    key_type: Option(TypeShape),
    /// key が別にある Entity の path_key 戻り型。root はどちらも受ける。
    path_key_type: Option(TypeShape),
    /// path_key 関数が返す Property の全て。無ければ空。
    path_key_props: List(String),
    /// 入口での集合名(★ の `collection`)
    collection: String,
    subject: Bool,
    /// `Phase` の遷移辺。無ければ空。
    edges: List(#(String, String)),
    /// Entity に宣言された追加の verb 規則。
    verbs: List(VerbRule),
    /// 生成せず、手書きの実体へ委ねる verb 名。
    handwritten_verbs: List(String),
    /// 生成候補を持たない手書き verb 名(`manual_verbs`)。候補と一致したら exit 4。
    manual_verbs: List(String),
    /// reorder の宣言。無ければ None。
    ordered_by: Option(OrderedBy),
    /// put の鍵。無ければ空。
    upsert_key: List(String),
    /// create 時に実行側/DB が自動採番する key Property。明示が無ければ空。
    auto_key: List(String),
  )
}

/// ER の外にある module が HTTP の集合名を名乗る宣言。
pub type Collection {
  Collection(
    /// トップレベル module 名。`ledger` / `metrics`。
    module: String,
    /// 入口での集合名。`ledger_stores` / `metrics`。
    collection: String,
    /// 生成せず、手書きの実体へ委ねる verb 名。
    handwritten_verbs: List(String),
    /// 生成候補を持たない手書き verb 名(`manual_verbs`)。
    manual_verbs: List(String),
  )
}

pub fn field_by_name(entities: List(Entity), name: String) -> Option(FieldDef) {
  let all = list.flat_map(entities, fn(entity) { entity.fields })
  case list.find(all, fn(field) { field.name == name }) {
    Ok(field) -> Some(field)
    Error(_) -> None
  }
}

pub fn entity_by_name(entities: List(Entity), name: String) -> Option(Entity) {
  case list.find(entities, fn(entity) { entity.name == name }) {
    Ok(entity) -> Some(entity)
    Error(_) -> None
  }
}

pub fn entity_by_module(
  entities: List(Entity),
  module: String,
) -> Option(Entity) {
  case list.find(entities, fn(entity) { entity.module == module }) {
    Ok(entity) -> Some(entity)
    Error(_) -> None
  }
}

pub fn prop_by_name(entity: Entity, name: String) -> Option(Prop) {
  case list.find(entity.props, fn(prop) { prop.name == name }) {
    Ok(prop) -> Some(prop)
    Error(_) -> None
  }
}

pub fn field_for_prop(entity: Entity, name: String) -> Option(FieldDef) {
  let prefix = entity.name <> naming.pascal(name)
  case list.find(entity.fields, fn(field) { field.name == prefix }) {
    Ok(field) -> Some(field)
    Error(_) -> None
  }
}

pub fn has_lifecycle(entity: Entity) -> Bool {
  entity.phases != []
}

pub fn has_key(entity: Entity) -> Bool {
  entity.key_props != []
}

pub fn has_transitions(entity: Entity) -> Bool {
  entity.edges != []
}

pub fn advance_bump(entity: Entity) -> VerbBump {
  case
    list.find(entity.verbs, fn(rule) {
      case rule {
        AdvanceRule(..) -> True
        _ -> False
      }
    })
  {
    Ok(AdvanceRule(bump)) -> bump
    _ -> Always
  }
}

/// 読みの語彙。構成子は yumemi/query.gleam と1対1(`Pick` は `Select.columns` に畳む)。
pub type Operand {
  OpParam(String)
  OpNum(Int)
  OpStr(String)
  OpAt(String)
  OpPhase(entity: String, variant: String)
  OpKey(entity: String)
  OpCol(String)
}

pub type Cond {
  CEq(String, Operand)
  CNe(String, Operand)
  CLt(String, Operand)
  CLe(String, Operand)
  CGt(String, Operand)
  CGe(String, Operand)
  CIn(String, Operand)
  CContains(String, Operand)
  CIsNull(String)
  CNotNull(String)
  CIsTrue(String)
  CEqOrNull(String, Operand)
  CCurrentVersion(String, String)
  CHas(String, List(Cond))
  CHasNone(String, List(Cond))
}

pub type Agg {
  ACount
  ASum(String)
  AMin(String)
  AMax(String)
  AAvg(String)
}

pub type Group {
  GByField(String)
  GBucket(String, String)
  GVia(String)
}

pub type Order {
  ONearest(String, Operand)
  OAsc(String)
  ODesc(String)
  OAscAgg(Agg)
  ODescAgg(Agg)
}

pub type Along {
  LDistance
  LRank
  LRunning(Agg)
}

pub type Limit {
  LNoLimit
  LPaged(size: Operand, after: Operand)
  LFirst(Int)
  LFirstPerGroup(Int, Group)
}

pub type Select {
  Select(
    from: String,
    join: List(String),
    where: List(Cond),
    group: List(Group),
    having: List(#(String, Agg, Operand)),
    agg: List(Agg),
    along: List(Along),
    with: List(String),
    order: List(Order),
    limit: Limit,
    /// `join:` / `with:` の項のうち矢印として読めなかったもの(`join: <綴り>` の形)。
    unread: List(String),
    /// List の欄が literal でない・spread を持つ・`where` の条件が読めない、の名指し
    /// (`where の spread(..)` の形)。読めた項だけで SQL を出すと絞りや欄が黙って消える。
    unshaped: List(String),
    /// `q.Pick(columns:, select:)` で選んだ列(Field の名)。None は従来どおり全列。
    /// with の子の Entity の列も混ざる(`typing.owner` が行の列と子の列に分ける)。
    columns: Option(List(String)),
  )
}

pub type NamedQuery {
  NamedQuery(name: String, select: Select)
}

pub type Arg {
  Arg(name: String, type_: TypeShape)
}

/// `src/entry.gleam` の入口に宣言された認証媒体。
pub type Credential {
  SessionCredential
  ApiKeyCredential
  /// `SessionMcp`(0.15.0)── HTTP の側は `SessionCredential` と同じ、加えて MCP の口
  SessionMcpCredential
}

/// 入口に MCP の口があるか(`credential: SessionMcp`)。
pub fn entry_mcp(entry: Entry) -> Bool {
  entry.credential == SessionMcpCredential
}

pub type Admit {
  AnonymousAdmit
  AuthenticatedAdmit
}

pub type EntryServices {
  ReadOnlyServices
  AllServices
}

/// 入口が受ける subject の集合。型名は entry.gleam の構成子名をそのまま保持する。
pub type EntrySubjects {
  AnyEntrySubject
  NamedEntrySubjects(List(String))
}

pub type Entry {
  Entry(
    name: String,
    prefix: String,
    admit: Admit,
    subject: EntrySubjects,
    services: EntryServices,
    credential: Credential,
  )
}

/// Service でない HTTP の口。`src/server.gleam` の `attached` から読む(WGy ── 生成器は
/// `http_runtime.mjs` を読まない)。`name` は PascalCase、`who` は "anyone" / "party"。
pub type AttachedRoute {
  AttachedRoute(name: String, method: String, path: String, who: String)
}

/// `src/server.gleam` の `routes` の 1 行。method は "GET" などの大文字。
pub type ServerRoute {
  /// credential は `RouteVia` のときだけ Some("session" / "api_key")。
  OverrideRoute(
    service: String,
    method: String,
    path: String,
    credential: Option(String),
  )
  InternalRoute(service: String)
}

/// `src/server.gleam` の `aliases` の 1 行。
pub type ServerAlias {
  ServiceAlias(
    name: String,
    service: String,
    method: String,
    path: String,
    credential: String,
    external_id: Bool,
  )
  AttachedAlias(
    name: String,
    attached: String,
    method: String,
    path: String,
    credential: String,
    who: String,
  )
}

pub type CronJob {
  EachDue(service: String, query: String)
  HookedJob(service: String, hook: String)
  /// `Windowed`(B14、0.16.0)。生成は便 B14
  WindowedJob(service: String, windows: List(Window))
  /// `Rekey`(B12b、0.16.0)。生成は便 B12b
  RekeyJob(seal: String)
}

/// `server.Window`(B14)。`arg` は Args の欄の名。
pub type Window {
  PreviousDay(arg: String, zone: String)
  PreviousMonth(arg: String, zone: String)
  MonthsBefore(arg: String, months: Int, zone: String)
  HoursBefore(arg: String, hours: Int)
  ScheduledAt(arg: String)
}

pub type Cron {
  Cron(schedule: String, jobs: List(CronJob))
}

/// gear の Durable Object(0.18.0)。gear の `gleam.toml` の `[yumemi.targets.workers]` の `durable_objects` の 1 項で、
/// Workers の殻(`shell.mjs`)が `durableObject(adapter, methods)` で包み `class` の名で export する。`module` は gear の
/// `src/` からの Workers の module の道(表の `module`)。
pub type GearObject {
  GearObject(
    gear: String,
    module: String,
    class: String,
    adapter: String,
    methods: List(String),
  )
}

pub type Hook {
  Hook(name: String, module: String)
}

/// `server.connectors`。口だけ ── 型は ★。
pub type Connector {
  Connector(name: String, ports: List(ConnectorPort))
}

pub type ConnectorPort {
  CallPort(name: String, op: String)
  SendPort(name: String, op: String)
  EnqueuePort(name: String, kind: String)
  FetchPort(name: String, module: String, js: String, arity: Int)
  PurePort(name: String, module: String, js: String, arity: Int)
  /// `SystemCall`(B10、0.16.0)。生成は便 C9
  SystemPort(name: String, system: String, method: String)
  /// `AuthCall`(F1)。IdP(AuthSystem)を同期で呼ぶ口
  AuthCallPort(name: String, method: AuthCallKind)
  /// `AuthTask`(F1)。framework.auth_task に積む口
  AuthTaskPort(name: String, method: AuthTaskKind)
}

pub type AuthCallKind {
  AuthVerification
  AuthPartyOf
  AuthPartyInfo
  AuthNames
  AuthClientNames
  AuthCheckSiteKey
  AuthInvite
  AuthReissue
  AuthMail
  AuthCheckStart
  AuthCheckFinish
  AuthExchangeToken
  AuthEraseCall
  AuthDropCall
  AuthDisableCall
}

pub type AuthTaskKind {
  AuthErase
  AuthDrop
  AuthDisable
  AuthUnlink
  AuthProofRevoke
}

/// `server.reads` の 1 行(手書きの SQL の読み)。
pub type ManualRead {
  ManualRead(
    service: String,
    query: String,
    args: List(#(String, String)),
    returns: String,
    imports: List(String),
    hook: String,
  )
}

/// `server.reads` の `Read`(B1、0.16.0)。行の写しを生成器が書く読み。生成は便 B1a
pub type Read {
  Read(
    service: String,
    query: String,
    args: List(#(String, String)),
    returns: String,
    imports: List(String),
  )
}

/// `server.verbs` の 1 行(B2、0.16.0)。生成は便 B2a・B2b
pub type ManualVerb {
  ManualVerb(
    service: String,
    name: String,
    query: String,
    args: List(#(String, String)),
    lock: Bool,
    checks: List(String),
  )
}

/// `server.targets` の 1 行(0.16.0)。宣言が無ければ `Server.targets` は `None`(= `[Workers]` と読む)
pub type Target {
  WorkersTarget
  LambdaTarget(faces: List(FaceEntry))
}

pub type FaceEntry {
  FaceEntry(face: String, module: String)
}

/// `server.wakes`(B5)
pub type Wake {
  Wake(service: String, query: String)
}

/// `server.quotas`(B6)
pub type Quota {
  Quota(
    name: String,
    services: List(String),
    party: Int,
    browser: Int,
    zone: String,
  )
}

/// `server.challenge`(B8)。要件の `Challenged` は Service の `requires` から読む(reader/cms)
pub type Challenge {
  Challenge(field: String, secret: String, provider: String)
}

/// `server.systems`(B10)
pub type System {
  System(name: String, methods: List(SystemMethod))
}

pub type SystemMethod {
  SystemMethod(name: String, service: String, fields: List(String))
}

/// `server.blobs`(B11)
pub type Blobs {
  Blobs(
    store: String,
    record_party: Bool,
    orphan_hours: Int,
    /// 外れた媒体を戻して消すか(B11b r2、既定の宣言は False)
    reclaim: Bool,
    access: List(BlobAccess),
  )
}

/// `server.edge`(B11c)。`images` は Workers の Images の binding の名
pub type Edge {
  Edge(images: Option(String), cache: Option(EdgeCache))
}

pub type EdgeCache {
  EdgeCache(env: String, seconds: Int)
}

pub type BlobAccess {
  BlobAccess(kind: String, service: String, fields: List(String))
}

/// `server.seals`(B12a)
pub type Seal {
  Seal(name: String, kek: String, previous: Option(String), dek: SealKey)
}

pub type SealKey {
  PerOwner(entity: String)
}

/// `server.failures`(B13)
pub type Failure {
  StatusFailure(code: String, status: Int)
  ServiceStatusFailure(service: String, code: String, status: Int)
  ConstraintFailure(name: String, code: String)
}

/// `server.intake`(B15)
pub type Intake {
  EmptyIsNone(service: String)
  Idempotent(service: String, enabled: Bool)
  Origins(entry: String, env: String)
}

/// `server.roots` の 1 行(root の形の上書き)。
pub type RootShape {
  Rootless(service: String)
  OwnRoot(service: String)
  RootOf(service: String, entity: String)
  WithVersion(service: String)
  Carried(service: String, name: String, type_: String, import_: String)
  QueueParty(service: String, party: String)
}

/// `server.storage` の 1 行(Entity の器と列の写像)。entity は module 名。
pub type Storage {
  InSchema(entity: String, schema: String)
  DerivedProp(entity: String, property: String)
  ReadFrom(entity: String, relation: String)
  ColumnName(entity: String, property: String, column: String)
  TextSum(entity: String, property: String, values: List(#(String, String)))
  SplitColumns(
    entity: String,
    property: String,
    columns: List(#(String, String)),
  )
  ArrayColumn(entity: String, property: String, element: String)
}

/// `src/server.gleam` の宣言。`declared` は module があったか(無い app は back の表を出さない)。
pub type Server {
  Server(
    declared: Bool,
    routes: List(ServerRoute),
    aliases: List(ServerAlias),
    cron: List(Cron),
    hooks: List(Hook),
    connectors: List(Connector),
    storage: List(Storage),
    reads: List(ManualRead),
    roots: List(RootShape),
    attached_roles: List(AttachedRole),
    browser: Option(BrowserCookie),
    /// 入口の主体の集合の検査を外す Service の名(`subject_free`)
    subject_free: List(String),
    /// 同意の種類の名(`consents`、0.12)
    consents: List(String),
    /// 画像の variant の表(`media`、0.12)
    media: Option(Media),
    /// 面の門の数える口(0.12)。`src/server.gleam` の宣言でなく、生成器が面の `src/gate.gleam` から足す
    counted: List(Counted),
    /// 札を出す読みの Service の名(0.14.1)。どこかの面の Page で `Live` に置かれた Block の読み。`src/server.gleam`
    /// の宣言でなく、生成器が面の Page から足す(`counted` と同じ)
    live_reads: List(String),
    // ── 0.16.0 の語(便 D0 が読みだけを置く。生成は語ごとの便)──
    /// 指し先(`targets`)。宣言が無ければ `None` で、`[Workers]` と読み、生成物は 0.15.0 と 1 字も変わらない。
    /// `Some([])` は空の宣言(第 58 条で止める)
    targets: Option(List(Target)),
    /// `reads` の `Read`(B1)。`ManualRead` は `reads` に残す
    generated_reads: List(Read),
    /// `verbs`(B2)
    verbs: List(ManualVerb),
    /// `wakes`(B5)
    wakes: List(Wake),
    /// `quotas`(B6)
    quotas: List(Quota),
    /// `before`(B7)
    before: List(String),
    /// `challenge`(B8)
    challenge: Option(Challenge),
    /// `systems`(B10)
    systems: List(System),
    /// `blobs`(B11)
    blobs: Option(Blobs),
    /// `edge`(B11c)
    edge: Option(Edge),
    /// `seals`(B12a)
    seals: List(Seal),
    /// `failures`(B13)
    failures: List(Failure),
    /// `intake`(B15)
    intake: List(Intake),
    /// 殻が import する gear の指し先ごとの module(G3)。`#(指し先, "<gear>/<道>")`、指し先は "workers"・"lambda"。
    /// `src/server.gleam` の宣言でなく、生成器が app の lock の gear から足す(`counted` と同じ)。gear の無い app は []
    gear_shells: List(#(String, String)),
    /// gear の Durable Object(0.18.0)。`src/server.gleam` の宣言でなく、生成器が app の lock の gear の `gleam.toml` から
    /// 足す(`gear_shells` と同じ)。Workers を宣言しない app と、DO を宣言した gear の無い app は []
    gear_objects: List(GearObject),
    /// DB の口(`database`、0.20.0)。宣言が無ければ `None` で、Neon の HTTP と読み、生成物は 0.19.0 と 1 字も変わらない
    database: Option(Database),
    /// 認証の宣言(`auth`、F1)。宣言が無ければ `None` で、既存アプリは 1 バイトも変わらない
    auth: Option(Auth),
  )
}

/// DB の口(0.20.0)。`PostgresDatabase` の `env` は接続を引く env の名
pub type Database {
  NeonHttpDatabase
  PostgresDatabase(env: String)
}

// ── Auth 宣言モデル(F1) ────────────────────────────────────────────────────

pub type Auth {
  Auth(
    host: AuthHost,
    cookie: AuthCookie,
    methods: List(AuthMethod),
    same_email: SameEmail,
    same_email_missing: Bool,
    phone: Option(Phone),
    mail: Option(Mail),
    human: Option(HumanCheck),
    session_days: Int,
    clients: List(OAuthClient),
    no_subject: NoSubject,
    names: List(NameExposure),
    brand: Brand,
    texts: auth_text.Texts,
    security_txt: Option(SecurityTxt),
    short_tokens: Option(ShortTokens),
  )
}

pub type AuthHost {
  OwnHost(env: String)
  SharedHost(entry: String)
}

pub type AuthCookie {
  CookieDomain(env: String)
  HostOnly
}

pub type AuthMethod {
  PasswordMethod(policy: PasswordPolicy)
  GoogleMethod
  GitHubMethod
}

pub type PasswordPolicy {
  PasswordPolicy(
    memory_kib: Int,
    iterations: Int,
    parallelism: Int,
    lock_failures: Int,
    lock_seconds: Int,
    min_length: Int,
    max_length: Int,
    require_letter_and_digit: Bool,
  )
}

pub type SameEmail {
  Separate
  Merge
}

pub type Phone {
  FirebasePhone(
    project_id: String,
    api_key: String,
    daily_budget: String,
    allowed_prefixes: List(String),
    required: String,
    after_email: Bool,
    test_numbers: Option(String),
  )
}

pub type Mail {
  Mail(binding: String, from: String, daily_budget: Int, zone: String)
}

pub type HumanCheck {
  HumanCheck(on: List(HumanGate), site_key: String)
}

pub type HumanGate {
  SignUpGate
  SignInGate
  ResetRequestGate
  VerifyResendGate
  ResetResendGate
  PhoneSendGate
  PhoneResendGate
}

pub type OAuthClient {
  DcrClient(entries: List(String), redirects: String)
  CimdClient(
    entries: List(String),
    redirects: String,
    refuse_domains: List(String),
  )
  StaticClient(
    id: String,
    name: String,
    redirects: StaticRedirects,
    secret: Option(String),
    entries: List(String),
  )
  IdentityClient(
    path: String,
    client_id: String,
    client_secret: String,
    redirect_uri: String,
  )
}

pub type StaticRedirects {
  LoopbackRedirects
  FromEnvRedirects(env: String)
  FixedRedirectUris(uris: List(String))
}

pub type NoSubject {
  RefuseNoSubject
  SendToNoSubject(path: String)
}

pub type NameExposure {
  ShowLogin
  ShowName
  ShowEmail
}

pub type Brand {
  Brand(name: String, face: String, logo: Option(String))
  GateBrand(
    name: String,
    face: String,
    logo: Option(String),
    css: Option(String),
  )
}

pub type SecurityTxt {
  SecurityTxt(contact: String, expires: String, languages: String)
}

pub type ShortTokens {
  ShortTokens(
    kek: String,
    exchange: Option(TokenExchange),
    viewer: Option(ViewerToken),
  )
}

pub type TokenExchange {
  TokenExchange(
    typ: String,
    ttl_seconds: Int,
    actor: String,
    audience: AudiencePattern,
  )
}

pub type AudiencePattern {
  HttpsSubdomain(domain_env: String, label: SubdomainShape)
  HttpsHostFromEnv(host_env: String)
}

pub type SubdomainShape {
  DnsLabel
  LowerAlnum(length: Int)
}

pub type ViewerToken {
  ViewerToken(
    domain_env: String,
    callback_path: String,
    typ: String,
    ttl_seconds: Int,
  )
}

/// 面の門の `pageview`(0.12)。`face` は面(= 入口)の名。
pub type Counted {
  Counted(
    face: String,
    only: List(GateWhen),
    fields: List(PageviewField),
    sink: PageviewSink,
  )
}

/// 門の条件(`WhenDeclared(kind)` / `WhenSignedIn`)。
pub type GateWhen {
  WhenDeclared(kind: String)
  WhenSignedIn
}

pub type PageviewField {
  NavKindField
  ClientAtField
  PathField
  PreviousField
  ReferrerField
  /// `FromQuery(name, param, Slug(max))`
  FromQueryField(name: String, param: String, max: Int)
}

pub type PageviewSink {
  StoreSink(
    resolve: Option(String),
    rollup_by: List(String),
    exclude_when: List(String),
  )
  ServiceSink(service: String)
}

/// `src/server.gleam` の `media`(0.12)。
pub type Media {
  Media(path: String, variants: List(MediaVariant), theme_background: String)
}

pub type MediaVariant {
  MediaVariant(name: String, width: Int, height: Option(Int), fit: String)
}

/// `src/server.gleam` の `attached_roles` の 1 行(WGy r4、0.12)。`role` は framework の JS の綴り
/// (`declare` / `needs_declared` / `read_session` / `switch_subject` / `tail_path`)、`kind` は申告の種類(他の役は "")。
pub type AttachedRole {
  AttachedRole(attached: String, role: String, kind: String)
}

/// `src/server.gleam` の `browser`(WGy r4、0.12)。
pub type BrowserCookie {
  BrowserCookie(
    cookie: String,
    key_binding: String,
    max_age_days: Int,
    declarations: List(Declaration),
  )
}

/// `consent` は `ConsentDeclaration` の同意の名(B9、0.16.0)。`Declaration` なら None
pub type Declaration {
  Declaration(
    kind: String,
    claim: String,
    max_age_days: Int,
    consent: Option(String),
  )
}

pub fn empty_server() -> Server {
  Server(
    declared: False,
    routes: [],
    aliases: [],
    cron: [],
    hooks: [],
    connectors: [],
    storage: [],
    reads: [],
    roots: [],
    attached_roles: [],
    browser: None,
    subject_free: [],
    consents: [],
    media: None,
    counted: [],
    live_reads: [],
    targets: None,
    generated_reads: [],
    verbs: [],
    wakes: [],
    quotas: [],
    before: [],
    challenge: None,
    systems: [],
    blobs: None,
    edge: None,
    seals: [],
    failures: [],
    intake: [],
    gear_shells: [],
    gear_objects: [],
    database: None,
    auth: None,
  )
}

pub fn server_route(server: Server, service: String) -> Option(ServerRoute) {
  list.find(server.routes, fn(route) {
    case route {
      OverrideRoute(service: name, ..) -> name == service
      InternalRoute(service: name) -> name == service
    }
  })
  |> option.from_result
}

pub type Effect {
  ReadEffect
  WriteEffect
}

/// allow の `who`。Entity は Service の第一引数へ写す主体。
pub type Subject {
  SubjectEntity(module: String, type_name: String)
  SubjectAnonymous
  SubjectParty
  SubjectSystem
}

pub type Service {
  Service(
    module: String,
    /// Type at the second parameter of `Service(Args, Out, Error)`.
    out_type: Option(TypeRef),
    params: List(String),
    queries: List(NamedQuery),
    args: List(Arg),
    allow_module: Option(String),
    subjects: List(Subject),
    effect: Effect,
    faces: List(String),
    faces_declared: Bool,
  )
}

/// 矢印。関係 Property 1つにつき1本。
pub type Arrow {
  Arrow(
    /// "ArticleToMuse"
    name: String,
    from_entity: String,
    prop: String,
    target_entity: String,
    kind: RelKind,
    optional: Bool,
  )
}

/// allow 句 1 つ。`who` / `at` / `owner` は構成子の名のまま持つ。
pub type Clause {
  Clause(who: String, at: ClauseAt, owner: String)
  /// 句が読めなかった(構成子でない式など)。読みへ allow 句を入れる時に exit 4。
  UnreadClause(text: String)
}

pub type ClauseAt {
  AnyPhaseAt
  /// `Only([...])` の相の構成子名。
  OnlyAt(List(String))
  UnreadAt(text: String)
}

pub type App {
  App(
    value_types: List(ValueType),
    entities: List(Entity),
    collections: List(Collection),
    services: List(Service),
    arrows: List(Arrow),
    /// `with:` に書かれた Held の逆向き(親 -> 子)。`arrows` には混ぜない ──
    /// join / Has / root の矢印 read は順向きだけを見る。
    reverse_arrows: List(Arrow),
    /// Service ごとの allow 句(module 名 -> 句)。
    clauses: List(#(String, List(Clause))),
    entries: List(Entry),
    attached: List(AttachedRoute),
    /// `src/server.gleam` の宣言(HTTP の上書き・別名・cron・DO・hook)。
    server: Server,
    /// Entity / ER 外 module の手書き verb 名。header と警告に使う。
    handwritten_verbs: List(#(String, List(String))),
    /// ER 外 module の `manual_verbs`。header に載せ、警告は出さない。
    manual_verbs: List(#(String, List(String))),
    /// 0.17.0:置き場を移した Service・Entity の内の鍵 -> 本当の道(`gen/layout`)。旧い並びだけの app は []
    moved: List(#(String, String)),
  )
}

pub fn arrow_by_name(arrows: List(Arrow), name: String) -> Option(Arrow) {
  case list.find(arrows, fn(arrow) { arrow.name == name }) {
    Ok(arrow) -> Some(arrow)
    Error(_) -> None
  }
}

pub fn value_type_by_name(
  types: List(ValueType),
  type_name: String,
) -> Option(ValueType) {
  case list.find(types, fn(value) { value.type_name == type_name }) {
    Ok(value) -> Some(value)
    Error(_) -> None
  }
}

/// 順序列の宣言上の値域。`Int` は int4 の全域、`Range` は宣言の両端。それ以外は None。
pub fn order_bounds(prop: Prop, types: List(ValueType)) -> Option(#(Int, Int)) {
  case prop.kind {
    ValueProp(type_ref: TypeRef(module: None, name: "Int", ..)) ->
      Some(#(-2_147_483_648, 2_147_483_647))
    ValueProp(type_ref: TypeRef(module: Some(path), name: name, ..)) ->
      case string.starts_with(path, "gen/types/") {
        True ->
          case value_type_by_name(types, name) {
            Some(ValueType(spec: "Range", range: Some(bounds), ..)) ->
              Some(bounds)
            _ -> None
          }
        False -> None
      }
    _ -> None
  }
}
