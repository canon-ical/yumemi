//// yumemi 1.0: every configuration record is opaque and built with a constructor function and `with_*` builders.
//// The runtime and the generated code read the records by field name, so these tests pin the field labels and the
//// defaults with `string.inspect`, which prints every field of a record.

import gleam/list
import gleam/option.{Some}
import gleam/string
import gleeunit/should
import yumemi/entry
import yumemi/front
import yumemi/front/attr
import yumemi/front/css
import yumemi/front/el
import yumemi/front/live
import yumemi/front/markdown
import yumemi/front/theme
import yumemi/gate
import yumemi/server
import yumemi/verbs

fn shown(value: a) -> String {
  string.inspect(value)
}

pub fn entry_builders_test() {
  entry.http("web", ["h"], "/api")
  |> shown
  |> should.equal(
    "Http(name: \"web\", hosts: [\"h\"], prefix: \"/api\", admit: Authenticated, subject: AnySubject, services: ReadOnly, pages: AllPages)",
  )
  entry.http("web", ["h"], "/api")
  |> entry.with_admit(entry.Anonymous)
  |> entry.with_subjects(entry.Subjects([1]))
  |> entry.with_services(entry.All)
  |> entry.with_pages(entry.NoPages)
  |> shown
  |> should.equal(
    "Http(name: \"web\", hosts: [\"h\"], prefix: \"/api\", admit: Anonymous, subject: Subjects([1]), services: All, pages: NoPages)",
  )
  let api =
    entry.http_api("api", ["h"], "/v1", entry.ApiKey(per_minute: 60))
    |> entry.with_pages(entry.NoPages)
  shown(api)
  |> should.equal(
    "HttpApi(name: \"api\", hosts: [\"h\"], prefix: \"/v1\", admit: Authenticated, subject: AnySubject, services: ReadOnly, credential: ApiKey(per_minute: 60), pages: NoPages)",
  )
  entry.credential(api) |> should.equal(entry.ApiKey(per_minute: 60))
  entry.credential(entry.http("web", [], "")) |> should.equal(entry.Session)
  entry.pages(api) |> should.equal(entry.NoPages)
  entry.mcp(entry.http_api("m", [], "", entry.SessionMcp)) |> should.be_true
  entry.mcp(api) |> should.be_false
}

pub fn front_builders_test() {
  let area =
    front.area("a", css.Scroller)
    |> front.with_pin(css.Top)
    |> front.with_area_style([css.Hide])
  shown(area)
  |> should.equal("Area(name: \"a\", flow: Scroller, pin: Top, style: [Hide])")
  shown(front.area("a", css.Scroller))
  |> should.equal("Area(name: \"a\", flow: Scroller, pin: NoPin, style: [])")
  let plain = front.area("a", css.Scroller)
  let frame: front.Frame(Nil, Nil) =
    front.frame([plain])
    |> front.with_placements([
      front.Fixed(area: "a", block: Nil, cell: front.Flow),
    ])
    |> front.with_cols([])
    |> front.with_rows([])
    |> front.with_template([["a"]])
    |> front.with_style([css.Hide])
  shown(frame)
  |> should.equal(
    "Frame(areas: [Area(name: \"a\", flow: Scroller, pin: NoPin, style: [])], placements: [Fixed(area: \"a\", block: Nil, cell: Flow)], cols: [], rows: [], template: [[\"a\"]], style: [Hide])",
  )
  front.frame_style(frame) |> should.equal([css.Hide])
  front.frame_style(front.frame([])) |> should.equal([])
  let layout =
    front.layout(frame)
    |> front.with_layout_vars([front.Var("v", front.CurrentRoute)])
    |> front.with_layout_pc(frame)
    |> front.with_layout_tablet(frame)
  { string.contains(shown(layout), "pc: Some(Frame(") } |> should.be_true
  { string.contains(shown(layout), "tablet: Some(Frame(") } |> should.be_true
  front.layout_vars(layout)
  |> should.equal([front.Var("v", front.CurrentRoute)])
  let page =
    front.page(layout, frame)
    |> front.with_of(Nil)
    |> front.with_theme("t")
    |> front.with_vars([front.Var("p", front.Path("p"))])
    |> front.with_pc(frame)
    |> front.with_tablet(frame)
  let text = shown(page)
  { string.starts_with(text, "Page(of: Some(Nil), layout: Layout(") }
  |> should.be_true
  { string.contains(text, "theme: Some(\"t\"), vars: [Var(name: \"p\"") }
  |> should.be_true
  { string.contains(text, "pc: Some(Frame(") } |> should.be_true
  { string.contains(text, "tablet: Some(Frame(") } |> should.be_true
}

pub fn live_builders_test() {
  live.after(ok: live.Stay, error: live.ReloadPage(Some("x")))
  |> shown
  |> should.equal("After(ok: Stay, error: ReloadPage(notice: Some(\"x\")))")
  live.reloads(read: 1, on: ["f"])
  |> shown
  |> should.equal("Reloads(read: 1, on: [\"f\"])")
}

pub fn theme_defaults_builders_test() {
  theme.defaults(background: "#000000", text: "#ffffff", accent: "#ff0000")
  |> shown
  |> should.equal(
    "Defaults(background: \"#000000\", text: \"#ffffff\", accent: \"#ff0000\", background_image: None)",
  )
  theme.defaults(background: "#000000", text: "#ffffff", accent: "#ff0000")
  |> theme.with_background_image("bg.png")
  |> shown
  |> should.equal(
    "Defaults(background: \"#000000\", text: \"#ffffff\", accent: \"#ff0000\", background_image: Some(\"bg.png\"))",
  )
}

pub fn gate_builders_test() {
  gate.new(gate.sign_in("/s"))
  |> shown
  |> should.equal(
    "Gate(sign_in: SignIn(path: \"/s\", fallback_origin: \"\"), rules: [], redirects: [], csp: [], pageview: NoPageview)",
  )
  let rule =
    gate.rule([gate.Every], [gate.SignedIn(gate.Deny(403, "no"))])
    |> gate.except([gate.Exact("/w")])
  shown(rule)
  |> should.equal(
    "Rule(pages: [Every], except: [Exact(path: \"/w\")], checks: [SignedIn(fail: Deny(status: 403, body: \"no\"))])",
  )
  let redirect = gate.redirect([gate.Every], gate.WhenSignedIn, gate.Fixed("/"))
  let csp = gate.csp([gate.Every], [gate.ImgSrc(["a.com"])])
  let view =
    gate.pageview([gate.Every], [gate.Path], gate.ToService("s"))
    |> gate.with_only([gate.WhenSignedIn])
  shown(view)
  |> should.equal(
    "Pageview(pages: [Every], only: [WhenSignedIn], fields: [Path], sink: ToService(service: \"s\"))",
  )
  gate.no_pageview()
  |> gate.with_only([gate.WhenSignedIn])
  |> shown
  |> should.equal("NoPageview")
  gate.new(gate.sign_in("/s") |> gate.with_fallback_origin("https://x"))
  |> gate.with_rules([rule])
  |> gate.with_redirects([redirect])
  |> gate.with_csp([csp])
  |> gate.with_pageview(view)
  |> shown
  |> should.equal(
    "Gate(sign_in: SignIn(path: \"/s\", fallback_origin: \"https://x\"), rules: ["
    <> shown(rule)
    <> "], redirects: ["
    <> shown(redirect)
    <> "], csp: ["
    <> shown(csp)
    <> "], pageview: "
    <> shown(view)
    <> ")",
  )
}

pub fn verbs_order_builders_test() {
  verbs.order("pos")
  |> shown
  |> should.equal("Order(field: \"pos\", within: [])")
  verbs.order("pos")
  |> verbs.within(["parent"])
  |> shown
  |> should.equal("Order(field: \"pos\", within: [\"parent\"])")
}

pub fn server_route_and_alias_builders_test() {
  shown(server.route("s", server.Get, "/p"))
  |> should.equal("Route(service: \"s\", method: Get, path: \"/p\")")
  server.route("s", server.Get, "/p")
  |> server.with_route_credential(server.ApiKey)
  |> shown
  |> should.equal(
    "RouteVia(service: \"s\", method: Get, path: \"/p\", credential: ApiKey)",
  )
  shown(server.internal("s")) |> should.equal("Internal(service: \"s\")")
  server.internal("s")
  |> server.with_route_credential(server.ApiKey)
  |> shown
  |> should.equal("Internal(service: \"s\")")
  server.alias("n", "s", server.Post, "/p")
  |> shown
  |> should.equal(
    "Alias(name: \"n\", service: \"s\", method: Post, path: \"/p\", credential: Session, external_id: False)",
  )
  server.alias("n", "s", server.Post, "/p")
  |> server.with_alias_credential(server.ApiKey)
  |> server.with_external_id(True)
  |> shown
  |> should.equal(
    "Alias(name: \"n\", service: \"s\", method: Post, path: \"/p\", credential: ApiKey, external_id: True)",
  )
  server.attached_alias("n", "a", server.Get, "/p")
  |> shown
  |> should.equal(
    "AttachedAlias(name: \"n\", attached: \"a\", method: Get, path: \"/p\", credential: Session, who: Anyone)",
  )
  server.attached_alias("n", "a", server.Get, "/p")
  |> server.with_alias_credential(server.ApiKey)
  |> server.with_alias_who(server.Party)
  |> shown
  |> should.equal(
    "AttachedAlias(name: \"n\", attached: \"a\", method: Get, path: \"/p\", credential: ApiKey, who: Party)",
  )
  server.attached("a", server.Get, "/p")
  |> shown
  |> should.equal(
    "Attached(name: \"a\", method: Get, path: \"/p\", who: Anyone)",
  )
  server.attached("a", server.Get, "/p")
  |> server.with_who(server.Party)
  |> shown
  |> should.equal(
    "Attached(name: \"a\", method: Get, path: \"/p\", who: Party)",
  )
}

pub fn server_plain_constructors_test() {
  shown(server.cron("* * * * *", [server.Rekey("s")]))
  |> should.equal("Cron(schedule: \"* * * * *\", jobs: [Rekey(seal: \"s\")])")
  shown(server.hook("n", "hooks"))
  |> should.equal("Hook(name: \"n\", module: \"hooks\")")
  shown(server.connector("c", [server.Call("a", "op")]))
  |> should.equal(
    "Connector(name: \"c\", ports: [Call(name: \"a\", op: \"op\")])",
  )
  shown(server.face_entry("www", "worker/entry"))
  |> should.equal("FaceEntry(face: \"www\", module: \"worker/entry\")")
  shown(server.wake("s", "due"))
  |> should.equal("Wake(service: \"s\", query: \"due\")")
  shown(server.challenge("token", "SECRET", "PROVIDER"))
  |> should.equal(
    "Challenge(field: \"token\", secret: \"SECRET\", provider: \"PROVIDER\")",
  )
  shown(server.system("sys", [server.system_method("m", "s", ["a"])]))
  |> should.equal(
    "System(name: \"sys\", methods: [SystemMethod(name: \"m\", service: \"s\", fields: [\"a\"])])",
  )
  shown(server.blob_access("photo", "s", ["f"]))
  |> should.equal(
    "BlobAccess(kind: \"photo\", service: \"s\", fields: [\"f\"])",
  )
  shown(server.edge_cache("E", 60))
  |> should.equal("EdgeCache(env: \"E\", seconds: 60)")
}

pub fn server_read_and_verb_builders_test() {
  server.read("s", "q", "List(T)")
  |> shown
  |> should.equal(
    "Read(service: \"s\", query: \"q\", args: [], returns: \"List(T)\", imports: [])",
  )
  server.read("s", "q", "List(T)")
  |> server.with_read_args([#("id", "Id")])
  |> server.with_read_imports(["entity/t"])
  |> shown
  |> should.equal(
    "Read(service: \"s\", query: \"q\", args: [#(\"id\", \"Id\")], returns: \"List(T)\", imports: [\"entity/t\"])",
  )
  server.read("s", "q", "List(T)")
  |> server.with_read_args([#("id", "Id")])
  |> server.with_read_hook("map")
  |> server.with_read_imports(["entity/t"])
  |> shown
  |> should.equal(
    "ManualRead(service: \"s\", query: \"q\", args: [#(\"id\", \"Id\")], returns: \"List(T)\", imports: [\"entity/t\"], hook: \"map\")",
  )
  server.manual_verb("s", "n", "q")
  |> shown
  |> should.equal(
    "ManualVerb(service: \"s\", name: \"n\", query: \"q\", args: [], lock: False, checks: [])",
  )
  server.manual_verb("s", "n", "q")
  |> server.with_verb_args([#("a", "Int")])
  |> server.with_verb_lock(True)
  |> server.with_verb_checks(["c"])
  |> shown
  |> should.equal(
    "ManualVerb(service: \"s\", name: \"n\", query: \"q\", args: [#(\"a\", \"Int\")], lock: True, checks: [\"c\"])",
  )
}

pub fn server_cookie_media_and_limits_builders_test() {
  let consent = server.declaration("adult", "at", 30)
  shown(consent)
  |> should.equal(
    "Declaration(kind: \"adult\", claim: \"at\", max_age_days: 30, consent: None)",
  )
  let with_consent = server.with_consent(consent, "age")
  shown(with_consent)
  |> should.equal(
    "Declaration(kind: \"adult\", claim: \"at\", max_age_days: 30, consent: Some(\"age\"))",
  )
  server.browser_cookie("c", "KEY", 90)
  |> shown
  |> should.equal(
    "BrowserCookie(cookie: \"c\", key_binding: \"KEY\", max_age_days: 90, declarations: [])",
  )
  server.browser_cookie("c", "KEY", 90)
  |> server.with_declarations([consent])
  |> shown
  |> should.equal(
    "BrowserCookie(cookie: \"c\", key_binding: \"KEY\", max_age_days: 90, declarations: ["
    <> shown(consent)
    <> "])",
  )
  server.image_variant("w", 100)
  |> shown
  |> should.equal(
    "ImageVariant(name: \"w\", width: 100, height: None, fit: ScaleDown)",
  )
  let variant =
    server.image_variant("w", 100)
    |> server.with_height(50)
    |> server.with_fit(server.Cover)
  shown(variant)
  |> should.equal(
    "ImageVariant(name: \"w\", width: 100, height: Some(50), fit: Cover)",
  )
  server.media("/media", [variant])
  |> shown
  |> should.equal(
    "Media(path: \"/media\", variants: ["
    <> shown(variant)
    <> "], theme_background: \"\")",
  )
  server.media("/media", [])
  |> server.with_theme_background("w")
  |> shown
  |> should.equal(
    "Media(path: \"/media\", variants: [], theme_background: \"w\")",
  )
  server.quota("q", ["s"], "Asia/Tokyo")
  |> shown
  |> should.equal(
    "Quota(name: \"q\", services: [\"s\"], party: 0, browser: 0, zone: \"Asia/Tokyo\")",
  )
  server.quota("q", ["s"], "Asia/Tokyo")
  |> server.with_party_limit(5)
  |> server.with_browser_limit(2)
  |> shown
  |> should.equal(
    "Quota(name: \"q\", services: [\"s\"], party: 5, browser: 2, zone: \"Asia/Tokyo\")",
  )
}

pub fn server_blobs_edge_and_seal_builders_test() {
  server.blobs("BUCKET")
  |> shown
  |> should.equal(
    "Blobs(store: \"BUCKET\", record_party: False, orphan_hours: 24, reclaim: False, access: [])",
  )
  server.blobs("BUCKET")
  |> server.with_record_party(True)
  |> server.with_orphan_hours(48)
  |> server.with_reclaim(True)
  |> server.with_blob_access([server.blob_access("photo", "s", ["f"])])
  |> shown
  |> should.equal(
    "Blobs(store: \"BUCKET\", record_party: True, orphan_hours: 48, reclaim: True, access: [BlobAccess(kind: \"photo\", service: \"s\", fields: [\"f\"])])",
  )
  shown(server.edge()) |> should.equal("Edge(images: None, cache: None)")
  server.edge()
  |> server.with_images("IMAGES")
  |> server.with_edge_cache(server.edge_cache("EDGE", 60))
  |> shown
  |> should.equal(
    "Edge(images: Some(\"IMAGES\"), cache: Some(EdgeCache(env: \"EDGE\", seconds: 60)))",
  )
  server.seal("s", "KEK", server.PerOwner("owner"))
  |> shown
  |> should.equal(
    "Seal(name: \"s\", kek: \"KEK\", previous: None, dek: PerOwner(entity: \"owner\"))",
  )
  server.seal("s", "KEK", server.PerOwner("owner"))
  |> server.with_previous_kek("OLD")
  |> shown
  |> should.equal(
    "Seal(name: \"s\", kek: \"KEK\", previous: Some(\"OLD\"), dek: PerOwner(entity: \"owner\"))",
  )
}

pub fn server_port_has_no_auth_constructors_test() {
  // `Port` has six constructors; the auth ports moved to the identity provider package.
  [
    server.Call("a", "op"),
    server.Send("a", "op"),
    server.Enqueue("a", "kind"),
    server.Fetch("a", "m", "f", 1),
    server.Pure("a", "m", "f", 1),
    server.SystemCall("a", "sys", "m"),
  ]
  |> list.map(fn(port) {
    case port {
      server.Call(..) -> 1
      server.Send(..) -> 2
      server.Enqueue(..) -> 3
      server.Fetch(..) -> 4
      server.Pure(..) -> 5
      server.SystemCall(..) -> 6
    }
  })
  |> should.equal([1, 2, 3, 4, 5, 6])
}

/// Every option of `markdown.Options` has a builder; the reading follows the option.
pub fn markdown_options_builders_test() {
  let options =
    markdown.outline()
    |> markdown.with_front_matter(False)
    |> markdown.with_trim_lines(False)
    |> markdown.with_count_blanks(True)
    |> markdown.with_headings([#(1, 4)])
    |> markdown.with_rules(markdown.OnlyDashes)
    |> markdown.with_bullets(["+"])
    |> markdown.with_number_marks([")"])
    |> markdown.with_number_start(True)
    |> markdown.with_nesting(False)
    |> markdown.with_code_blocks(True)
    |> markdown.with_quotes(True)
    |> markdown.with_tables(True)
    |> markdown.with_line_breaks(markdown.BreakLines)
    |> markdown.with_marks([markdown.StrongMark])
    |> markdown.with_links(markdown.WebLinks)
  shown(options)
  |> should.equal(
    "Options(front_matter: False, trim_lines: False, count_blanks: True, headings: [#(1, 4)], rules: OnlyDashes, bullets: [\"+\"], number_marks: [\")\"], number_start: True, nesting: False, code_blocks: True, quotes: True, tables: True, line_breaks: BreakLines, marks: [StrongMark], links: WebLinks)",
  )
  markdown.blocks("# t\n+ a\n3) b\n---", options)
  |> should.equal([
    markdown.Heading(4, [markdown.Plain("t")]),
    markdown.Bullets([
      [markdown.Paragraph([[markdown.Plain("a")]])],
    ]),
    markdown.Numbered(3, [
      [markdown.Paragraph([[markdown.Plain("b")]])],
    ]),
    markdown.Rule,
  ])
}

/// All 19 element kinds of `markdown.Look` have a builder: each part tags its element with a data attribute.
pub fn markdown_look_builders_test() {
  let part = fn(name) {
    markdown.part(css.class([]))
    |> markdown.with_attributes([attr.data("part", name)])
  }
  let look =
    markdown.look()
    |> markdown.with_heading(fn(level) {
      part("heading" <> string.inspect(level))
    })
    |> markdown.with_paragraph(part("paragraph"))
    |> markdown.with_blank(part("blank"))
    |> markdown.with_code(part("code"))
    |> markdown.with_code_frame(Some(part("code_frame")))
    |> markdown.with_quote(part("quote"))
    |> markdown.with_bullet_list(part("bullets"))
    |> markdown.with_numbered(part("numbered"))
    |> markdown.with_item(part("item"))
    |> markdown.with_table(part("table"))
    |> markdown.with_table_frame(Some(part("table_frame")))
    |> markdown.with_header_cell(part("header_cell"))
    |> markdown.with_cell(part("cell"))
    |> markdown.with_rule(part("rule"))
    |> markdown.with_strong(part("strong"))
    |> markdown.with_emphasis(part("emphasis"))
    |> markdown.with_code_span(part("code_span"))
    |> markdown.with_link(part("link"))
    |> markdown.with_spaces(markdown.KeepSpaces)
  let text =
    "# T\n\np **s** *e* `c` [l](/x)\n\n\n> q\n\n- a\n\n1. b\n\n```\nx\n```\n\n| h |\n|---|\n| c |\n\n---\n\nsp  ace"
  let html =
    el.to_string(markdown.view(
      text,
      markdown.document() |> markdown.with_count_blanks(True),
      look,
    ))
  [
    "heading1", "paragraph", "blank", "code", "code_frame", "quote", "bullets",
    "numbered", "item", "table", "table_frame", "header_cell", "cell", "rule",
    "strong", "emphasis", "code_span", "link",
  ]
  |> list.filter(fn(name) {
    !string.contains(html, "data-part=\"" <> name <> "\"")
  })
  |> should.equal([])
  // `KeepSpaces` turns the run of two spaces into non-breaking spaces.
  string.contains(html, "sp\u{a0}\u{a0}ace") |> should.be_true
}
