//// 認証宣言(`server.auth` および `AuthCall`/`AuthTask` port)の静的検査条文 ── Articles 92〜104。
//// (`spec-01` 仮番 91〜103 を、0.20.0 `database.gleam` の Article 91 の後へ +1 シフトして採番。)
////
//// `app.server.auth == None` かつ `connectors` に `AuthCall`/`AuthTask` が無く、
//// `src/server.gleam` 以外の module に誤置された `pub const auth` も無い場合、
//// `notes` は空リスト `[]` を返し既存アプリに 1 行も影響しない。

import glance
import gleam/int
import gleam/list
import gleam/option.{None, Some}
import gleam/string
import yumemi/gen/face
import yumemi/gen/glance_util as g
import yumemi/gen/model.{type App}
import yumemi/gen/naming
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}
import yumemi/gen/targets

pub type Context {
  Context(
    units: List(Unit),
    entry_pages: List(#(String, face.Pages)),
    face_dirs: List(#(String, String)),
    face_page_routes: List(#(String, List(String))),
    face_units: List(#(String, List(Unit))),
    app_queries: List(#(String, String)),
    file_exists: fn(String) -> Bool,
    read_file: fn(String) -> Result(String, Nil),
  )
}

pub fn empty_context() -> Context {
  Context(
    units: [],
    entry_pages: [],
    face_dirs: [],
    face_page_routes: [],
    face_units: [],
    app_queries: [],
    file_exists: fn(_) { False },
    read_file: fn(_) { Error(Nil) },
  )
}

const subject_sql_files = [
  "framework/session_resolve_staff", "framework/session_subject_staff",
  "framework/session_onboard", "framework/grant_resolve",
  "framework/grant_subjects",
]

const fixed_secret_names = [
  "PEPPER", "EMAIL_HMAC", "PHONE_HMAC", "PROOF_HMAC", "KEK_IDP",
  "YUMEMI_APP_SYSTEM_KEY", "YUMEMI_AUTH_SYSTEM_KEY",
]

const reserved_identity_paths = [
  "/oauth/authorize", "/oauth/token", "/oauth/register", "/oauth/revoke",
  "/oauth/viewer",
]

pub fn notes(app: App, ctx: Context) -> List(Note) {
  let misplaced = misplaced_auth_notes(ctx)
  let port_notes = article_103_notes(app, ctx)
  case app.server.auth {
    None -> list.flatten([misplaced, port_notes])
    Some(auth) ->
      list.flatten([
        article_92_notes(auth),
        article_93_notes(auth),
        article_94_notes(app, auth, ctx),
        article_95_notes(app, auth),
        article_96_notes(app, auth),
        article_97_notes(app, auth),
        article_98_notes(app, auth),
        article_99_notes(app, auth, ctx),
        article_100_notes(app, auth),
        article_101_notes(app, ctx),
        article_102_notes(app, auth),
        port_notes,
        article_104_notes(app, misplaced),
      ])
  }
}

// ── Article 92 (旧 91): methods / session_days / PasswordPolicy / names ─────

fn article_92_notes(auth: model.Auth) -> List(Note) {
  let method_tags =
    list.map(auth.methods, fn(m) {
      case m {
        model.PasswordMethod(..) -> "Password"
        model.GoogleMethod -> "Google"
        model.GitHubMethod -> "GitHub"
      }
    })
  let methods_notes = case auth.methods {
    [] -> [
      conflict(
        92,
        "auth.methods is empty or lists (none) more than once",
        "declare at least one method and each method at most once",
      ),
    ]
    _ ->
      repeated(method_tags)
      |> list.map(fn(tag) {
        conflict(
          92,
          "auth.methods is empty or lists " <> tag <> " more than once",
          "declare at least one method and each method at most once",
        )
      })
  }
  let session_notes = case auth.session_days < 1 || auth.session_days > 365 {
    True -> [
      conflict(
        92,
        "auth.session_days is "
          <> int.to_string(auth.session_days)
          <> ", outside 1..365",
        "write session_days between 1 and 365",
      ),
    ]
    False -> []
  }
  let policy_notes =
    list.flat_map(auth.methods, fn(m) {
      case m {
        model.PasswordMethod(policy: p) -> password_policy_notes(p)
        _ -> []
      }
    })
  let name_tags =
    list.map(auth.names, fn(n) {
      case n {
        model.ShowLogin -> "ShowLogin"
        model.ShowName -> "ShowName"
        model.ShowEmail -> "ShowEmail"
      }
    })
  let names_notes =
    repeated(name_tags)
    |> list.map(fn(item) {
      conflict(
        92,
        "auth.names lists " <> item <> " more than once",
        "list each NameExposure once",
      )
    })
  list.flatten([methods_notes, session_notes, policy_notes, names_notes])
}

fn password_policy_notes(p: model.PasswordPolicy) -> List(Note) {
  let checks = [
    #(
      "memory_kib",
      p.memory_kib,
      p.memory_kib >= 4096 && p.memory_kib <= 1_048_576,
    ),
    #("iterations", p.iterations, p.iterations >= 1 && p.iterations <= 32),
    #("parallelism", p.parallelism, p.parallelism >= 1 && p.parallelism <= 16),
    #("lock_failures", p.lock_failures, p.lock_failures >= 1),
    #("lock_seconds", p.lock_seconds, p.lock_seconds >= 1),
    #(
      "min_length",
      p.min_length,
      p.min_length >= 1 && p.min_length <= p.max_length,
    ),
    #(
      "max_length",
      p.max_length,
      p.max_length >= p.min_length && p.max_length <= 256,
    ),
  ]
  checks
  |> list.filter_map(fn(row) {
    let #(field, val, ok) = row
    case ok {
      True -> Error(Nil)
      False ->
        Ok(conflict(
          92,
          "auth.methods Password policy "
            <> field
            <> " is "
            <> int.to_string(val),
          "keep memory_kib in 4096..1048576, iterations in 1..32, parallelism in 1..16, lock_failures >= 1, lock_seconds >= 1, and 1 <= min_length <= max_length <= 256",
        ))
    }
  })
}

// ── Article 93 (旧 92): same_email 必須 (Missing, exit 3) ───────────────────

fn article_93_notes(auth: model.Auth) -> List(Note) {
  case auth.same_email_missing {
    True -> [
      missing(
        93,
        "auth has no same_email",
        "choose server.Separate or server.Merge explicitly; yumemi provides no default",
      ),
    ]
    False -> []
  }
}

// ── Article 94 (旧 93): host / cookie / 予約パス ────────────────────────────

fn article_94_notes(app: App, auth: model.Auth, ctx: Context) -> List(Note) {
  let host_cookie_notes = case auth.host, auth.cookie {
    model.OwnHost(..), model.HostOnly -> [
      conflict(
        94,
        "auth pairs OwnHost with HostOnly",
        "use CookieDomain(env: \"COOKIE_DOMAIN\") with OwnHost, or move IdP to SharedHost(entry: ..)",
      ),
    ]
    _, _ -> []
  }
  let shared_notes = case auth.host {
    model.SharedHost(entry: name) -> {
      let ok = case list.find(app.entries, fn(e) { e.name == name }) {
        Error(_) -> False
        Ok(e) ->
          case e.credential {
            model.ApiKeyCredential -> False
            model.SessionCredential | model.SessionMcpCredential ->
              case lookup_entry_pages(ctx, name) {
                face.NoPages -> False
                face.AllPages | face.UndeclaredPages -> True
              }
          }
      }
      case ok {
        True -> []
        False -> [
          conflict(
            94,
            "auth SharedHost(entry: \""
              <> name
              <> "\") is not a Session/SessionMcp entry with AllPages",
            "name an AllPages Session entry from src/entry.gleam",
          ),
        ]
      }
    }
    model.OwnHost(..) -> []
  }
  let paths =
    list.flatten([
      list.map(app.entries, fn(e) {
        #("entry " <> e.name <> " prefix", e.prefix)
      }),
      case app.server.media {
        Some(media) -> [#("media", media.path)]
        None -> []
      },
      list.filter_map(app.server.routes, fn(route) {
        case route {
          model.OverrideRoute(service: s, path: p, ..) ->
            Ok(#("route " <> s, p))
          model.InternalRoute(..) -> Error(Nil)
        }
      }),
      list.map(app.server.aliases, fn(alias) {
        case alias {
          model.ServiceAlias(name: n, path: p, ..) -> #("alias " <> n, p)
          model.AttachedAlias(name: n, path: p, ..) -> #("alias " <> n, p)
        }
      }),
      list.map(app.attached, fn(route) {
        #("attached " <> naming.snake(route.name), route.path)
      }),
    ])
  let overlap_notes =
    paths
    |> list.filter_map(fn(row) {
      let #(what, path) = row
      case idp_reserved_space(path) {
        None -> Error(Nil)
        Some(space) ->
          Ok(conflict(
            94,
            what
              <> " path \""
              <> path
              <> "\" overlaps the IdP reserved space ("
              <> space
              <> ")",
            "move it outside /auth, /oauth and the IdP /.well-known paths",
          ))
      }
    })
  list.flatten([host_cookie_notes, shared_notes, overlap_notes])
}

fn idp_reserved_space(path: String) -> option.Option(String) {
  case
    path == "/auth" || string.starts_with(path, "/auth/"),
    path == "/oauth" || string.starts_with(path, "/oauth/"),
    path == "/.well-known/oauth-authorization-server"
    || string.starts_with(path, "/.well-known/oauth-authorization-server/"),
    path == "/.well-known/jwks.json"
    || string.starts_with(path, "/.well-known/jwks.json/"),
    path == "/.well-known/security.txt"
    || string.starts_with(path, "/.well-known/security.txt/")
  {
    True, _, _, _, _ -> Some("/auth")
    _, True, _, _, _ -> Some("/oauth")
    _, _, True, _, _ -> Some("/.well-known/oauth-authorization-server")
    _, _, _, True, _ -> Some("/.well-known/jwks.json")
    _, _, _, _, True -> Some("/.well-known/security.txt")
    _, _, _, _, _ -> None
  }
}

// ── Article 95 (旧 94): mail ────────────────────────────────────────────────

fn article_95_notes(app: App, auth: model.Auth) -> List(Note) {
  let has_password =
    list.any(auth.methods, fn(m) {
      case m {
        model.PasswordMethod(..) -> True
        _ -> False
      }
    })
  let has_mail_port =
    list.any(all_auth_call_kinds(app), fn(k) {
      case k {
        model.AuthInvite | model.AuthReissue | model.AuthMail -> True
        _ -> False
      }
    })
  case auth.mail {
    None ->
      case has_password || has_mail_port {
        True -> [
          conflict(
            95,
            "auth has mail: None while Password or Invite/Reissue/SendMail is declared",
            "declare mail: Some(server.Mail(..))",
          ),
        ]
        False -> []
      }
    Some(mail) ->
      case mail.daily_budget < 0 || mail.zone == "" {
        True -> [
          conflict(
            95,
            "auth.mail has invalid daily_budget or empty zone",
            "set daily_budget >= 0 and a non-empty IANA time zone such as \"Asia/Tokyo\"",
          ),
        ]
        False -> []
      }
  }
}

// ── Article 96 (旧 95): human ───────────────────────────────────────────────

fn article_96_notes(app: App, auth: model.Auth) -> List(Note) {
  case auth.human {
    None -> []
    Some(human) -> {
      let challenge_notes = case app.server.challenge {
        None -> [
          conflict(
            96,
            "auth declares human: Some(..) without pub const challenge",
            "declare pub const challenge: server.Challenge or set human: None",
          ),
        ]
        Some(_) -> []
      }
      let gate_tags =
        list.map(human.on, fn(g) {
          case g {
            model.SignUpGate -> "SignUpGate"
            model.SignInGate -> "SignInGate"
            model.ResetRequestGate -> "ResetRequestGate"
            model.VerifyResendGate -> "VerifyResendGate"
            model.ResetResendGate -> "ResetResendGate"
            model.PhoneSendGate -> "PhoneSendGate"
            model.PhoneResendGate -> "PhoneResendGate"
          }
        })
      let on_notes = case human.on {
        [] -> [
          conflict(
            96,
            "auth.human.on is empty or lists (none) more than once",
            "use server.every_send, list each gate once, or set human: None",
          ),
        ]
        _ ->
          repeated(gate_tags)
          |> list.map(fn(gate) {
            conflict(
              96,
              "auth.human.on is empty or lists " <> gate <> " more than once",
              "use server.every_send, list each gate once, or set human: None",
            )
          })
      }
      list.flatten([challenge_notes, on_notes])
    }
  }
}

// ── Article 97 (旧 96): phone ───────────────────────────────────────────────

fn article_97_notes(app: App, auth: model.Auth) -> List(Note) {
  let phone_ports =
    all_auth_call_kinds(app)
    |> list.filter_map(fn(k) {
      case k {
        model.AuthCheckStart -> Ok("CheckStart")
        model.AuthCheckFinish -> Ok("CheckFinish")
        model.AuthCheckSiteKey -> Ok("CheckSiteKey")
        _ -> Error(Nil)
      }
    })
    |> list.unique
  case auth.phone {
    None ->
      list.map(phone_ports, fn(method) {
        conflict(
          97,
          "connectors declares " <> method <> " while auth.phone is None",
          "declare phone: Some(server.FirebasePhone(..)) or remove the port",
        )
      })
    Some(model.FirebasePhone(allowed_prefixes: prefixes, ..)) ->
      case prefixes {
        [] -> [
          conflict(
            97,
            "auth.phone allowed_prefixes is empty or contains \"\" outside +[1-9][0-9]{1,14}",
            "list explicit E.164 prefixes such as \"+8170\", \"+8180\", \"+8190\"",
          ),
        ]
        _ ->
          prefixes
          |> list.filter(fn(p) { !is_e164_prefix(p) })
          |> list.map(fn(p) {
            conflict(
              97,
              "auth.phone allowed_prefixes is empty or contains \""
                <> p
                <> "\" outside +[1-9][0-9]{1,14}",
              "list explicit E.164 prefixes such as \"+8170\", \"+8180\", \"+8190\"",
            )
          })
      }
  }
}

fn is_e164_prefix(p: String) -> Bool {
  case string.to_graphemes(p) {
    ["+", first, ..rest] ->
      string.contains("123456789", first)
      && list.length(rest) >= 1
      && list.length(rest) <= 14
      && list.all(rest, is_digit)
    _ -> False
  }
}

// ── Article 98 (旧 97): clients / SessionMcp / IdentityClient ───────────────

fn article_98_notes(app: App, auth: model.Auth) -> List(Note) {
  let mcp_entries =
    app.entries
    |> list.filter(fn(e) { e.credential == model.SessionMcpCredential })
    |> list.map(fn(e) { e.name })
  let mcp_clients =
    list.filter(auth.clients, fn(c) {
      case c {
        model.DcrClient(..) | model.CimdClient(..) | model.StaticClient(..) ->
          True
        model.IdentityClient(..) -> False
      }
    })
  let match_notes = case mcp_entries != [], mcp_clients != [] {
    True, False | False, True -> [
      conflict(
        98,
        "SessionMcp entries and auth.clients MCP declarations do not match",
        "declare Dcr, Cimd or Static clients when and only when src/entry.gleam has a SessionMcp entry",
      ),
    ]
    _, _ -> []
  }
  let dcr_count =
    list.count(auth.clients, fn(c) {
      case c {
        model.DcrClient(..) -> True
        _ -> False
      }
    })
  let cimd_count =
    list.count(auth.clients, fn(c) {
      case c {
        model.CimdClient(..) -> True
        _ -> False
      }
    })
  let static_ids =
    list.filter_map(auth.clients, fn(c) {
      case c {
        model.StaticClient(id: id, ..) -> Ok(id)
        _ -> Error(Nil)
      }
    })
  let dup_dcr_cimd = case dcr_count > 1 || cimd_count > 1 {
    True -> [
      conflict(
        98,
        "auth.clients has duplicate Dcr/Cimd or invalid Static(\"\")",
        "declare Dcr and Cimd at most once, keep Static id in [A-Za-z0-9_-]{1,64} unique, name in 1..100 chars, and RedirectUris in 1..10 items",
      ),
    ]
    False -> []
  }
  let dup_static_ids =
    repeated(static_ids)
    |> list.map(fn(id) {
      conflict(
        98,
        "auth.clients has duplicate Dcr/Cimd or invalid Static(\""
          <> id
          <> "\")",
        "declare Dcr and Cimd at most once, keep Static id in [A-Za-z0-9_-]{1,64} unique, name in 1..100 chars, and RedirectUris in 1..10 items",
      )
    })
  let static_field_notes =
    list.flat_map(auth.clients, fn(c) {
      case c {
        model.StaticClient(id: id, name: name, redirects: redirects, ..) -> {
          let bad_id = !is_static_id(id)
          let name_len = string.length(name)
          let bad_name = name_len < 1 || name_len > 100
          let bad_uris = case redirects {
            model.FixedRedirectUris(uris) -> {
              let len = list.length(uris)
              len < 1 || len > 10
            }
            _ -> False
          }
          case bad_id || bad_name || bad_uris {
            True -> [
              conflict(
                98,
                "auth.clients has duplicate Dcr/Cimd or invalid Static(\""
                  <> id
                  <> "\")",
                "declare Dcr and Cimd at most once, keep Static id in [A-Za-z0-9_-]{1,64} unique, name in 1..100 chars, and RedirectUris in 1..10 items",
              ),
            ]
            False -> []
          }
        }
        _ -> []
      }
    })
  let entries_notes =
    list.filter_map(mcp_clients, fn(c) {
      let #(label, entries) = case c {
        model.DcrClient(entries: es, ..) -> #("Dcr", es)
        model.CimdClient(entries: es, ..) -> #("Cimd", es)
        model.StaticClient(id: id, entries: es, ..) -> #(
          "Static(\"" <> id <> "\")",
          es,
        )
        model.IdentityClient(..) -> #("IdentityClient", [])
      }
      let ok =
        entries != []
        && repeated(entries) == []
        && list.all(entries, fn(e) { list.contains(mcp_entries, e) })
      case ok {
        True -> Error(Nil)
        False ->
          Ok(conflict(
            98,
            "auth.clients "
              <> label
              <> " entries must be non-empty unique SessionMcp entries",
            "list only SessionMcp entries from src/entry.gleam",
          ))
      }
    })
  let third_party_entries =
    list.flat_map(auth.clients, fn(c) {
      case c {
        model.DcrClient(entries: es, ..) | model.CimdClient(entries: es, ..) ->
          es
        _ -> []
      }
    })
    |> list.unique
  let overlap_notes =
    list.flat_map(auth.clients, fn(c) {
      case c {
        model.StaticClient(id: id, entries: es, ..) ->
          es
          |> list.filter(fn(e) { list.contains(third_party_entries, e) })
          |> list.map(fn(e) {
            conflict(
              98,
              "Static(\""
                <> id
                <> "\") shares entry \""
                <> e
                <> "\" with Dcr or Cimd",
              "separate first-party Static entries from third-party Dcr/Cimd entries",
            )
          })
        _ -> []
      }
    })
  let identity_paths =
    list.filter_map(auth.clients, fn(c) {
      case c {
        model.IdentityClient(path: p, ..) -> Ok(p)
        _ -> Error(Nil)
      }
    })
  let dup_id_paths = repeated(identity_paths)
  let identity_notes =
    identity_paths
    |> list.filter(fn(p) {
      !string.starts_with(p, "/oauth/")
      || string.ends_with(p, "/")
      || list.contains(reserved_identity_paths, p)
      || list.contains(dup_id_paths, p)
    })
    |> list.unique
    |> list.map(fn(p) {
      conflict(
        98,
        "IdentityClient path \"" <> p <> "\" is invalid or reserved",
        "start with /oauth/ without a trailing slash and avoid /oauth/{authorize,token,register,revoke,viewer} and duplicates",
      )
    })
  list.flatten([
    match_notes,
    dup_dcr_cimd,
    dup_static_ids,
    static_field_notes,
    entries_notes,
    overlap_notes,
    identity_notes,
  ])
}

fn is_static_id(id: String) -> Bool {
  let len = string.length(id)
  len >= 1
  && len <= 64
  && list.all(string.to_graphemes(id), fn(ch) {
    is_alpha(ch) || is_digit(ch) || ch == "_" || ch == "-"
  })
}

// ── Article 99 (旧 98): brand / logo SVG / no_subject / security_txt ────────

fn article_99_notes(app: App, auth: model.Auth, ctx: Context) -> List(Note) {
  let brand = auth.brand
  let face_is_all_pages = case
    list.find(app.entries, fn(e) { e.name == brand.face })
  {
    Error(_) -> False
    Ok(e) ->
      case e.credential {
        model.ApiKeyCredential -> False
        model.SessionCredential | model.SessionMcpCredential ->
          lookup_entry_pages(ctx, brand.face) == face.AllPages
      }
  }
  let brand_notes = case brand.name == "" || !face_is_all_pages {
    True -> [
      conflict(
        99,
        "auth.brand face \""
          <> brand.face
          <> "\" is not an AllPages entry or brand.name is empty",
        "name a non-empty brand.name and an AllPages face entry",
      ),
    ]
    False -> []
  }
  let face_dir = list.key_find(ctx.face_dirs, brand.face)
  let file_notes = case face_dir {
    Error(_) ->
      case face_is_all_pages {
        True -> [
          missing(
            99,
            "auth.brand file " <> brand.face <> " is missing",
            "place the face package and the logo SVG under <face>/priv/static/",
          ),
        ]
        False -> []
      }
    Ok(dir) ->
      case brand.logo {
        None -> []
        Some(logo) -> {
          let full = dir <> "/priv/static/" <> logo
          case string.ends_with(string.lowercase(logo), ".svg") {
            False -> [
              conflict(
                99,
                "auth.brand.logo \""
                  <> logo
                  <> "\" must be a script-free .svg file",
                "provide a static .svg without <script>, javascript: or event attributes",
              ),
            ]
            True ->
              case ctx.file_exists(full) {
                False -> [
                  missing(
                    99,
                    "auth.brand file "
                      <> brand.face
                      <> "/priv/static/"
                      <> logo
                      <> " is missing",
                    "place the face package and the logo SVG under <face>/priv/static/",
                  ),
                ]
                True ->
                  case ctx.read_file(full) {
                    Ok(content) ->
                      case svg_has_active_content(content) {
                        True -> [
                          conflict(
                            99,
                            "auth.brand.logo \""
                              <> logo
                              <> "\" must be a script-free .svg file",
                            "provide a static .svg without <script>, javascript: or event attributes",
                          ),
                        ]
                        False -> []
                      }
                    Error(_) -> []
                  }
              }
          }
        }
      }
  }
  let no_subject_notes = case auth.no_subject {
    model.RefuseNoSubject -> []
    model.SendToNoSubject(path: p) -> {
      let valid_shape = is_face_relative_path(p)
      let in_routes = case list.key_find(ctx.face_page_routes, brand.face) {
        Ok(routes) -> list.contains(routes, p)
        Error(_) -> False
      }
      case valid_shape && in_routes {
        True -> []
        False -> [
          conflict(
            99,
            "auth.no_subject SendTo(\""
              <> p
              <> "\") is not a page route of face \""
              <> brand.face
              <> "\" outside /auth and /oauth",
            "point SendTo to an existing page path of the brand face",
          ),
        ]
      }
    }
  }
  let security_txt_notes = case auth.security_txt {
    None -> []
    Some(st) -> {
      let ok =
        single_line_nonempty(st.contact)
        && single_line_nonempty(st.expires)
        && single_line_nonempty(st.languages)
        && {
          string.starts_with(st.contact, "mailto:")
          || string.starts_with(st.contact, "https://")
        }
      case ok {
        True -> []
        False -> [
          conflict(
            99,
            "auth.security_txt has an empty/multiline field or contact outside mailto:/https://",
            "write single-line values and start contact with mailto: or https://",
          ),
        ]
      }
    }
  }
  list.flatten([brand_notes, file_notes, no_subject_notes, security_txt_notes])
}

fn svg_has_active_content(content: String) -> Bool {
  let lower = string.lowercase(content)
  string.contains(lower, "<script")
  || string.contains(lower, "javascript:")
  || has_event_handler_attr(string.to_graphemes(lower), False)
}

/// 単語境界直後に `on[a-z]+=` が現れるかを検査する(`content=` 等は誤検知しない)。
fn has_event_handler_attr(chars: List(String), in_word: Bool) -> Bool {
  case chars {
    [] -> False
    ["o", "n", next, ..rest] if !in_word ->
      case is_lower(next) {
        True ->
          case after_on_letters(rest) {
            True -> True
            False -> has_event_handler_attr(rest, True)
          }
        False -> has_event_handler_attr([next, ..rest], True)
      }
    [ch, ..rest] ->
      has_event_handler_attr(
        rest,
        is_alpha(ch) || is_digit(ch) || ch == "_" || ch == "-",
      )
  }
}

fn after_on_letters(chars: List(String)) -> Bool {
  case chars {
    ["=", ..] -> True
    [ch, ..rest] ->
      case is_lower(ch) {
        True -> after_on_letters(rest)
        False -> False
      }
    [] -> False
  }
}

fn is_face_relative_path(p: String) -> Bool {
  string.starts_with(p, "/")
  && !string.starts_with(p, "//")
  && p != "/auth"
  && !string.starts_with(p, "/auth/")
  && p != "/oauth"
  && !string.starts_with(p, "/oauth/")
  && !string.contains(p, "\\")
  && !string.contains(p, "?")
  && !string.contains(p, "#")
  && !has_control_char(p)
}

fn single_line_nonempty(s: String) -> Bool {
  s != "" && !string.contains(s, "\n") && !string.contains(s, "\r")
}

fn has_control_char(s: String) -> Bool {
  string.to_utf_codepoints(s)
  |> list.any(fn(cp) {
    let n = string.utf_codepoint_to_int(cp)
    n < 32 || n == 127
  })
}

// ── Article 100 (旧 99): short_tokens ───────────────────────────────────────

fn article_100_notes(app: App, auth: model.Auth) -> List(Note) {
  let has_exchange_port =
    list.contains(all_auth_call_kinds(app), model.AuthExchangeToken)
  let has_proof_revoke_port =
    list.contains(all_auth_task_kinds(app), model.AuthProofRevoke)
  case auth.short_tokens {
    None ->
      list.flatten([
        case has_exchange_port {
          True -> [
            conflict(
              100,
              "connectors declares ExchangeToken without matching auth.short_tokens declaration",
              "declare short_tokens (and exchange) or remove the port",
            ),
          ]
          False -> []
        },
        case has_proof_revoke_port {
          True -> [
            conflict(
              100,
              "connectors declares ProofRevoke without matching auth.short_tokens declaration",
              "declare short_tokens (and exchange) or remove the port",
            ),
          ]
          False -> []
        },
      ])
    Some(st) -> {
      let empty = case st.exchange, st.viewer {
        None, None -> [
          conflict(
            100,
            "auth.short_tokens has neither exchange nor viewer",
            "enable exchange, viewer, or set short_tokens: None",
          ),
        ]
        _, _ -> []
      }
      let typ_notes = case st.exchange, st.viewer {
        Some(ex), Some(vw) ->
          case
            ex.typ == vw.typ || ex.typ == "" || vw.typ == "" || ex.actor == ""
          {
            True -> [
              conflict(
                100,
                "auth.short_tokens exchange and viewer share typ \""
                  <> ex.typ
                  <> "\" or have an empty typ/actor",
                "give exchange and viewer distinct non-empty typ strings",
              ),
            ]
            False -> []
          }
        Some(ex), None ->
          case ex.typ == "" || ex.actor == "" {
            True -> [
              conflict(
                100,
                "auth.short_tokens exchange and viewer share typ \""
                  <> ex.typ
                  <> "\" or have an empty typ/actor",
                "give exchange and viewer distinct non-empty typ strings",
              ),
            ]
            False -> []
          }
        None, Some(vw) ->
          case vw.typ == "" {
            True -> [
              conflict(
                100,
                "auth.short_tokens exchange and viewer share typ \""
                  <> vw.typ
                  <> "\" or have an empty typ/actor",
                "give exchange and viewer distinct non-empty typ strings",
              ),
            ]
            False -> []
          }
        None, None -> []
      }
      let range_notes = {
        let bad_ex = case st.exchange {
          None -> False
          Some(ex) ->
            ex.ttl_seconds < 1
            || ex.ttl_seconds > 86_400
            || case ex.audience {
              model.HttpsSubdomain(label: model.LowerAlnum(n), ..) ->
                n < 1 || n > 63
              _ -> False
            }
        }
        let bad_vw = case st.viewer {
          None -> False
          Some(vw) ->
            vw.ttl_seconds < 1
            || vw.ttl_seconds > 86_400
            || !is_face_relative_path(vw.callback_path)
        }
        case bad_ex || bad_vw {
          True -> [
            conflict(
              100,
              "auth.short_tokens has ttl_seconds outside 1..86400, LowerAlnum outside 1..63 or callback_path not starting with /",
              "fix the range or path",
            ),
          ]
          False -> []
        }
      }
      let port_notes = case has_exchange_port, st.exchange {
        True, None -> [
          conflict(
            100,
            "connectors declares ExchangeToken without matching auth.short_tokens declaration",
            "declare short_tokens (and exchange) or remove the port",
          ),
        ]
        _, _ -> []
      }
      list.flatten([empty, typ_notes, range_notes, port_notes])
    }
  }
}

// ── Article 101 (旧 100): subject Entity / storage schema "auth" ────────────

fn article_101_notes(app: App, ctx: Context) -> List(Note) {
  let all_overridden =
    list.all(subject_sql_files, fn(name) {
      list.any(ctx.app_queries, fn(q) { q.0 == name })
    })
  let subject_notes = case all_overridden {
    True -> []
    False ->
      app.entities
      |> list.filter(fn(e) { e.subject })
      |> list.filter_map(fn(e) {
        let single_key = list.length(e.key_props) == 1
        let has_party_id =
          list.any(e.props, fn(p) {
            case p.kind {
              model.ValueProp(type_ref: model.TypeRef(name: "PartyId", ..)) ->
                True
              _ -> False
            }
          })
        case single_key && has_party_id {
          True -> Error(Nil)
          False ->
            Ok(conflict(
              101,
              "Subject Entity "
                <> e.module
                <> " must have a single-column key and a PartyId property to derive auth SQL",
              "add party: PartyId and a single key to "
                <> e.module
                <> ", or provide handwritten db/queries/framework/*.sql",
            ))
        }
      })
  }
  let schema_notes =
    list.filter_map(app.server.storage, fn(row) {
      case row {
        model.InSchema(entity: e, schema: "auth") ->
          Ok(conflict(
            101,
            "storage InSchema(entity: \""
              <> e
              <> "\", schema: \"auth\") uses the reserved IdP schema",
            "place App entities in schema \"app\" or another non-auth schema",
          ))
        _ -> Error(Nil)
      }
    })
  list.flatten([subject_notes, schema_notes])
}

// ── Article 102 (旧 101): env / secret / binding 妥当性と役割衝突 ──────────

fn article_102_notes(app: App, auth: model.Auth) -> List(Note) {
  let lambda = has_lambda(app)
  // #(name, kind: "vars" | "secret" | "binding", role)
  let rows = auth_env_rows(app, auth)
  let invalid_notes =
    rows
    |> list.filter_map(fn(row) {
      let #(name, _, role) = row
      case targets.env_name(name), lambda && targets.lambda_name(name) {
        False, _ | _, True ->
          Ok(conflict(
            102,
            "the env name "
              <> name
              <> " of "
              <> role
              <> " in auth is invalid or reserved by Lambda",
            "use [A-Z][A-Z0-9_]* and avoid AWS_* and Lambda runtime variables",
          ))
        True, False -> Error(Nil)
      }
    })
    |> list.unique
  // 固定秘密鍵名を vars / binding に流用した場合を止める
  let fixed_collision_notes =
    rows
    |> list.filter_map(fn(row) {
      let #(name, kind, role) = row
      case kind != "secret" && list.contains(fixed_secret_names, name) {
        True ->
          Ok(conflict(
            102,
            name
              <> " is used for incompatible roles ("
              <> role
              <> " and fixed secret "
              <> name
              <> ") in auth",
            "assign distinct names to each binding, vars and secret",
          ))
        False -> Error(Nil)
      }
    })
  // 役割同士の衝突チェック(short_tokens.kek と KEK_IDP は AAD 分離のため許可)。
  // 衝突は同じ名を別の種類(binding / vars / secret)で使うこと(spec-01 の例 mail.binding == mail.from、
  // human.site_key == challenge.secret)。同じ種類の値を複数の欄で共用するのは衝突にしない
  // (spec-06 の Dleam は OAUTH_REDIRECT_URIS を Dcr と Cimd で、TENANT_DOMAIN / VIEWER_DOMAIN を
  // Cimd.refuse_domains と short_tokens で共用し、全条文を通る宣言として書かれている)
  let grouped_names = rows |> list.map(fn(row) { row.0 }) |> list.unique
  let collision_notes =
    grouped_names
    |> list.filter_map(fn(name) {
      let matching = list.filter(rows, fn(r) { r.0 == name })
      case matching {
        [#(_, kind1, r1), ..rest] ->
          case list.find(rest, fn(r) { r.1 != kind1 }) {
            Ok(#(_, _, r2)) ->
              Ok(conflict(
                102,
                name
                  <> " is used for incompatible roles ("
                  <> r1
                  <> " and "
                  <> r2
                  <> ") in auth",
                "assign distinct names to each binding, vars and secret",
              ))
            Error(_) -> Error(Nil)
          }
        [] -> Error(Nil)
      }
    })
  list.flatten([invalid_notes, fixed_collision_notes, collision_notes])
}

fn auth_env_rows(
  app: App,
  auth: model.Auth,
) -> List(#(String, String, String)) {
  list.flatten([
    case auth.host {
      model.OwnHost(env: e) -> [#(e, "vars", "host")]
      model.SharedHost(..) -> []
    },
    case auth.cookie {
      model.CookieDomain(env: e) -> [#(e, "vars", "cookie")]
      model.HostOnly -> []
    },
    case auth.phone {
      None -> []
      Some(model.FirebasePhone(
        project_id: pid,
        api_key: api_key,
        daily_budget: budget,
        required: req,
        test_numbers: test_nums,
        ..,
      )) -> [
        #(pid, "vars", "phone.project_id"),
        #(api_key, "secret", "phone.api_key"),
        #(budget, "vars", "phone.daily_budget"),
        #(req, "vars", "phone.required"),
        ..case test_nums {
          Some(tn) -> [#(tn, "secret", "phone.test_numbers")]
          None -> []
        }
      ]
    },
    case auth.mail {
      None -> []
      Some(model.Mail(binding: b, from: f, ..)) -> [
        #(b, "binding", "mail.binding"),
        #(f, "vars", "mail.from"),
      ]
    },
    case auth.human {
      None -> []
      Some(model.HumanCheck(site_key: sk, ..)) -> [
        #(sk, "vars", "human.site_key"),
      ]
    },
    case app.server.challenge {
      None -> []
      Some(ch) -> [
        #(ch.secret, "secret", "challenge.secret"),
        #(ch.provider, "vars", "challenge.provider"),
      ]
    },
    list.flat_map(auth.clients, fn(c) {
      case c {
        model.DcrClient(redirects: r, ..) -> [#(r, "vars", "Dcr.redirects")]
        model.CimdClient(redirects: r, refuse_domains: rd, ..) -> [
          #(r, "vars", "Cimd.redirects"),
          ..list.map(rd, fn(d) { #(d, "vars", "Cimd.refuse_domains") })
        ]
        model.StaticClient(id: id, redirects: r, secret: s, ..) ->
          list.flatten([
            case r {
              model.FromEnvRedirects(env: e) -> [
                #(e, "vars", "Static(" <> id <> ").redirects"),
              ]
              _ -> []
            },
            case s {
              Some(sec) -> [#(sec, "secret", "Static(" <> id <> ").secret")]
              None -> []
            },
          ])
        model.IdentityClient(
          path: p,
          client_id: cid,
          client_secret: csec,
          redirect_uri: ru,
        ) -> [
          #(cid, "vars", "IdentityClient(" <> p <> ").client_id"),
          #(csec, "secret", "IdentityClient(" <> p <> ").client_secret"),
          #(ru, "vars", "IdentityClient(" <> p <> ").redirect_uri"),
        ]
      }
    }),
    case auth.short_tokens {
      None -> []
      Some(st) ->
        list.flatten([
          // spec-01: KEK_IDP と同じ env 名を指定しても AAD で分離されるため共用可
          case st.kek == "KEK_IDP" {
            True -> []
            False -> [#(st.kek, "secret", "short_tokens.kek")]
          },
          case st.exchange {
            None -> []
            Some(ex) ->
              case ex.audience {
                model.HttpsSubdomain(domain_env: e, ..) -> [
                  #(e, "vars", "short_tokens.exchange.audience.domain_env"),
                ]
                model.HttpsHostFromEnv(host_env: e) -> [
                  #(e, "vars", "short_tokens.exchange.audience.host_env"),
                ]
              }
          },
          case st.viewer {
            None -> []
            Some(vw) -> [
              #(vw.domain_env, "vars", "short_tokens.viewer.domain_env"),
            ]
          },
        ])
    },
  ])
}

// ── Article 103 (旧 102): AuthCall / AuthTask 呼び出し検査 ──────────────────

fn article_103_notes(app: App, ctx: Context) -> List(Note) {
  let ports =
    app.server.connectors
    |> list.flat_map(fn(c) {
      list.filter_map(c.ports, fn(p) {
        case p {
          model.AuthCallPort(name: n, method: m) ->
            Ok(#(c.name, n, True, Some(m), None))
          model.AuthTaskPort(name: n, method: m) ->
            Ok(#(c.name, n, False, None, Some(m)))
          _ -> Error(Nil)
        }
      })
    })
  case app.server.auth {
    None ->
      list.map(ports, fn(p) {
        conflict(
          103,
          "connectors declares AuthCall/AuthTask \""
            <> p.1
            <> "\" without pub const auth",
          "declare pub const auth: server.Auth first",
        )
      })
    Some(auth) -> {
      let has_google = list.contains(auth.methods, model.GoogleMethod)
      let has_github = list.contains(auth.methods, model.GitHubMethod)
      let task_ports =
        list.filter_map(ports, fn(p) {
          case p.4 {
            Some(_) -> Ok(#(p.0, p.1))
            None -> Error(Nil)
          }
        })
      let destructive_ports =
        list.filter_map(ports, fn(p) {
          case p.3 {
            Some(model.AuthEraseCall)
            | Some(model.AuthDropCall)
            | Some(model.AuthDisableCall) -> Ok(#(p.0, p.1))
            _ -> Error(Nil)
          }
        })
      let has_unlink_port =
        list.any(ports, fn(p) { p.4 == Some(model.AuthUnlink) })
      let service_notes =
        list.flat_map(app.services, fn(service) {
          case
            list.find(ctx.units, fn(u) {
              u.path == "service/" <> service.module
            })
          {
            Error(_) -> []
            Ok(unit) -> {
              let calls = connector_calls_in_module(unit.module)
              let read_task_notes = case service.effect {
                model.ReadEffect ->
                  task_ports
                  |> list.filter(fn(tp) { list.any(calls, fn(c) { c == tp }) })
                  |> list.map(fn(tp) {
                    Note(
                      class: stop.Conflict,
                      text: service.module
                        <> ": Read Service calls AuthTask \""
                        <> tp.1
                        <> "\" (article 103) — AuthTask stages a database row and may only be applied in a Write Service",
                    )
                  })
                model.WriteEffect -> []
              }
              let destructive_notes = case
                service.subjects == [model.SubjectSystem]
              {
                True -> []
                False ->
                  destructive_ports
                  |> list.filter(fn(dp) { list.any(calls, fn(c) { c == dp }) })
                  |> list.map(fn(dp) {
                    Note(
                      class: stop.Conflict,
                      text: service.module
                        <> ": synchronous destructive AuthCall \""
                        <> dp.1
                        <> "\" is only allowed in a Service whose allow is [System] (article 103) — use AuthTask in user-facing Write Services, or restrict this Service's allow to [System]",
                    )
                  })
              }
              let ctors = ctor_refs_in_module(unit.module)
              let github_lookup_notes = case
                !has_github && list.contains(ctors, "ByGitHubLogin")
              {
                True -> [
                  conflict(
                    103,
                    service.module
                      <> " uses ByGitHubLogin requires GitHub in auth.methods",
                    "add the upstream method to auth.methods",
                  ),
                ]
                False -> []
              }
              let unlink_upstream_notes = case has_unlink_port {
                False -> []
                True ->
                  list.flatten([
                    case !has_google && list.contains(ctors, "GoogleProvider") {
                      True -> [
                        conflict(
                          103,
                          service.module
                            <> " uses GoogleProvider with Unlink requires Google in auth.methods",
                          "add the upstream method to auth.methods",
                        ),
                      ]
                      False -> []
                    },
                    case !has_github && list.contains(ctors, "GitHubProvider") {
                      True -> [
                        conflict(
                          103,
                          service.module
                            <> " uses GitHubProvider with Unlink requires GitHub in auth.methods",
                          "add the upstream method to auth.methods",
                        ),
                      ]
                      False -> []
                    },
                  ])
              }
              list.flatten([
                read_task_notes,
                destructive_notes,
                github_lookup_notes,
                unlink_upstream_notes,
              ])
            }
          }
        })
      let unlink_no_upstream = case
        has_unlink_port && !has_google && !has_github
      {
        True -> [
          conflict(
            103,
            "connectors Unlink requires Google/GitHub in auth.methods",
            "add the upstream method to auth.methods",
          ),
        ]
        False -> []
      }
      list.flatten([service_notes, unlink_no_upstream])
    }
  }
}

// ── Article 104 (旧 103): auth の置き場所と Session/SessionMcp 入口 ─────────

fn misplaced_auth_notes(ctx: Context) -> List(Note) {
  let back_misplaced =
    ctx.units
    |> list.filter(fn(u) { u.path != "server" })
    |> list.filter_map(fn(u) {
      case g.find_constant(u.module, "auth") {
        Some(c) if c.publicity == glance.Public ->
          Ok(Note(
            class: stop.Conflict,
            text: u.path
              <> ".gleam: pub const auth is declared outside src/server.gleam (article 104) — move pub const auth to the backend's src/server.gleam",
          ))
        _ -> Error(Nil)
      }
    })
  let face_misplaced =
    ctx.face_units
    |> list.flat_map(fn(pair) {
      let #(face_name, units) = pair
      units
      |> list.filter_map(fn(u) {
        case g.find_constant(u.module, "auth") {
          Some(c) if c.publicity == glance.Public ->
            Ok(Note(
              class: stop.Conflict,
              text: face_name
                <> "/src/"
                <> u.path
                <> ".gleam: pub const auth is declared outside src/server.gleam (article 104) — move pub const auth to the backend's src/server.gleam",
            ))
          _ -> Error(Nil)
        }
      })
    })
  list.append(back_misplaced, face_misplaced)
}

fn article_104_notes(app: App, misplaced: List(Note)) -> List(Note) {
  let has_session_entry =
    list.any(app.entries, fn(e) {
      case e.credential {
        model.SessionCredential | model.SessionMcpCredential -> True
        model.ApiKeyCredential -> False
      }
    })
  let entry_notes = case has_session_entry {
    True -> []
    False -> [
      conflict(
        104,
        "auth is declared but src/entry.gleam has no Session or SessionMcp entry",
        "declare at least one Session or SessionMcp entry",
      ),
    ]
  }
  list.append(misplaced, entry_notes)
}

// ── AST 走査ヘルパ ──────────────────────────────────────────────────────────

fn connector_calls_in_module(module: glance.Module) -> List(#(String, String)) {
  // gen/connector/<cname> の import から (local_qualifier, cname) と unqualified fn -> cname を集める
  let #(qualified, unqualified) =
    list.fold(module.imports, #([], []), fn(acc, imp) {
      let def = imp.definition
      case string.split_once(def.module, "gen/connector/") {
        Ok(#("", cname)) -> {
          let qual = case def.alias {
            Some(glance.Named(name)) -> name
            _ ->
              case list.last(string.split(cname, "/")) {
                Ok(last) -> last
                Error(_) -> cname
              }
          }
          let unq =
            list.filter_map(def.unqualified_values, fn(v) {
              let local = case v.alias {
                Some(a) -> a
                None -> v.name
              }
              Ok(#(local, #(cname, v.name)))
            })
          #([#(qual, cname), ..acc.0], list.append(unq, acc.1))
        }
        _ -> acc
      }
    })
  case qualified == [] && unqualified == [] {
    True -> []
    False ->
      module.functions
      |> list.flat_map(fn(f) {
        stmts_connector_calls(f.definition.body, qualified, unqualified)
      })
      |> list.unique
  }
}

fn stmts_connector_calls(
  stmts: List(glance.Statement),
  qualified: List(#(String, String)),
  unqualified: List(#(String, #(String, String))),
) -> List(#(String, String)) {
  list.flat_map(stmts, fn(stmt) {
    case stmt {
      glance.Expression(expr) ->
        expr_connector_calls(expr, qualified, unqualified)
      glance.Assignment(value: expr, ..) ->
        expr_connector_calls(expr, qualified, unqualified)
      glance.Use(function: expr, ..) ->
        expr_connector_calls(expr, qualified, unqualified)
      glance.Assert(expression: expr, message: msg, ..) ->
        list.append(
          expr_connector_calls(expr, qualified, unqualified),
          case msg {
            Some(m) -> expr_connector_calls(m, qualified, unqualified)
            None -> []
          },
        )
    }
  })
}

fn expr_connector_calls(
  expr: glance.Expression,
  qualified: List(#(String, String)),
  unqualified: List(#(String, #(String, String))),
) -> List(#(String, String)) {
  case expr {
    glance.FieldAccess(
      container: glance.Variable(name: qual, ..),
      label: label,
      ..,
    ) ->
      case list.key_find(qualified, qual) {
        Ok(cname) -> [#(cname, label)]
        Error(_) -> []
      }
    glance.Variable(name: name, ..) ->
      case list.key_find(unqualified, name) {
        Ok(pair) -> [pair]
        Error(_) -> []
      }
    glance.Call(function: func, arguments: args, ..) ->
      list.append(
        expr_connector_calls(func, qualified, unqualified),
        list.flat_map(args, fn(arg) {
          field_expr_calls(arg, qualified, unqualified)
        }),
      )
    glance.Fn(body: body, ..) ->
      stmts_connector_calls(body, qualified, unqualified)
    glance.Block(statements: body, ..) ->
      stmts_connector_calls(body, qualified, unqualified)
    glance.Case(subjects: subjects, clauses: clauses, ..) ->
      list.append(
        list.flat_map(subjects, expr_connector_calls(_, qualified, unqualified)),
        list.flat_map(clauses, fn(cl) {
          expr_connector_calls(cl.body, qualified, unqualified)
        }),
      )
    glance.List(elements: elems, rest: rest, ..) ->
      list.append(
        list.flat_map(elems, expr_connector_calls(_, qualified, unqualified)),
        case rest {
          Some(r) -> expr_connector_calls(r, qualified, unqualified)
          None -> []
        },
      )
    glance.Tuple(elements: elems, ..) ->
      list.flat_map(elems, expr_connector_calls(_, qualified, unqualified))
    glance.BinaryOperator(left: l, right: r, ..) ->
      list.append(
        expr_connector_calls(l, qualified, unqualified),
        expr_connector_calls(r, qualified, unqualified),
      )
    glance.NegateBool(value: v, ..) | glance.NegateInt(value: v, ..) ->
      expr_connector_calls(v, qualified, unqualified)
    glance.FieldAccess(container: c, ..) ->
      expr_connector_calls(c, qualified, unqualified)
    glance.TupleIndex(tuple: t, ..) ->
      expr_connector_calls(t, qualified, unqualified)
    glance.RecordUpdate(record: r, fields: fields, ..) ->
      list.append(
        expr_connector_calls(r, qualified, unqualified),
        list.flat_map(fields, fn(f) {
          case f.item {
            Some(i) -> expr_connector_calls(i, qualified, unqualified)
            None -> []
          }
        }),
      )
    glance.FnCapture(
      function: func,
      arguments_before: b,
      arguments_after: a,
      ..,
    ) ->
      list.flatten([
        expr_connector_calls(func, qualified, unqualified),
        list.flat_map(b, field_expr_calls(_, qualified, unqualified)),
        list.flat_map(a, field_expr_calls(_, qualified, unqualified)),
      ])
    _ -> []
  }
}

fn field_expr_calls(
  field: glance.Field(glance.Expression),
  qualified: List(#(String, String)),
  unqualified: List(#(String, #(String, String))),
) -> List(#(String, String)) {
  case field {
    glance.LabelledField(item: i, ..) | glance.UnlabelledField(item: i) ->
      expr_connector_calls(i, qualified, unqualified)
    glance.ShorthandField(..) -> []
  }
}

fn ctor_refs_in_module(module: glance.Module) -> List(String) {
  module.functions
  |> list.flat_map(fn(f) { stmts_ctor_refs(f.definition.body) })
  |> list.unique
}

fn stmts_ctor_refs(stmts: List(glance.Statement)) -> List(String) {
  list.flat_map(stmts, fn(stmt) {
    case stmt {
      glance.Expression(e) -> expr_ctor_refs(e)
      glance.Assignment(value: e, ..) -> expr_ctor_refs(e)
      glance.Use(function: e, ..) -> expr_ctor_refs(e)
      glance.Assert(expression: e, message: m, ..) ->
        list.append(expr_ctor_refs(e), case m {
          Some(x) -> expr_ctor_refs(x)
          None -> []
        })
    }
  })
}

fn expr_ctor_refs(expr: glance.Expression) -> List(String) {
  case expr {
    glance.Variable(name: name, ..) -> [name]
    glance.FieldAccess(container: c, label: label, ..) -> [
      label,
      ..expr_ctor_refs(c)
    ]
    glance.Call(function: func, arguments: args, ..) ->
      list.append(
        expr_ctor_refs(func),
        list.flat_map(args, fn(arg) {
          case arg {
            glance.LabelledField(item: i, ..)
            | glance.UnlabelledField(item: i) -> expr_ctor_refs(i)
            glance.ShorthandField(..) -> []
          }
        }),
      )
    glance.Fn(body: body, ..) -> stmts_ctor_refs(body)
    glance.Block(statements: body, ..) -> stmts_ctor_refs(body)
    glance.Case(subjects: subjects, clauses: clauses, ..) ->
      list.append(
        list.flat_map(subjects, expr_ctor_refs),
        list.flat_map(clauses, fn(cl) { expr_ctor_refs(cl.body) }),
      )
    glance.List(elements: elems, rest: rest, ..) ->
      list.append(list.flat_map(elems, expr_ctor_refs), case rest {
        Some(r) -> expr_ctor_refs(r)
        None -> []
      })
    glance.Tuple(elements: elems, ..) -> list.flat_map(elems, expr_ctor_refs)
    glance.BinaryOperator(left: l, right: r, ..) ->
      list.append(expr_ctor_refs(l), expr_ctor_refs(r))
    glance.NegateBool(value: v, ..) | glance.NegateInt(value: v, ..) ->
      expr_ctor_refs(v)
    glance.TupleIndex(tuple: t, ..) -> expr_ctor_refs(t)
    glance.RecordUpdate(record: r, fields: fields, ..) ->
      list.append(
        expr_ctor_refs(r),
        list.flat_map(fields, fn(f) {
          case f.item {
            Some(i) -> expr_ctor_refs(i)
            None -> []
          }
        }),
      )
    glance.FnCapture(
      function: func,
      arguments_before: b,
      arguments_after: a,
      ..,
    ) ->
      list.flatten([
        expr_ctor_refs(func),
        list.flat_map(b, fn(arg) {
          case arg {
            glance.LabelledField(item: i, ..)
            | glance.UnlabelledField(item: i) -> expr_ctor_refs(i)
            glance.ShorthandField(..) -> []
          }
        }),
        list.flat_map(a, fn(arg) {
          case arg {
            glance.LabelledField(item: i, ..)
            | glance.UnlabelledField(item: i) -> expr_ctor_refs(i)
            glance.ShorthandField(..) -> []
          }
        }),
      ])
    _ -> []
  }
}

// ── 共通ヘルパ ──────────────────────────────────────────────────────────────

fn all_auth_call_kinds(app: App) -> List(model.AuthCallKind) {
  app.server.connectors
  |> list.flat_map(fn(c) {
    list.filter_map(c.ports, fn(p) {
      case p {
        model.AuthCallPort(method: m, ..) -> Ok(m)
        _ -> Error(Nil)
      }
    })
  })
}

fn all_auth_task_kinds(app: App) -> List(model.AuthTaskKind) {
  app.server.connectors
  |> list.flat_map(fn(c) {
    list.filter_map(c.ports, fn(p) {
      case p {
        model.AuthTaskPort(method: m, ..) -> Ok(m)
        _ -> Error(Nil)
      }
    })
  })
}

fn lookup_entry_pages(ctx: Context, name: String) -> face.Pages {
  case list.key_find(ctx.entry_pages, name) {
    Ok(p) -> p
    Error(_) -> face.UndeclaredPages
  }
}

fn has_lambda(app: App) -> Bool {
  case app.server.targets {
    Some(ts) -> targets.has_lambda(ts)
    None -> False
  }
}

fn repeated(items: List(String)) -> List(String) {
  items
  |> list.filter(fn(item) {
    list.length(list.filter(items, fn(other) { other == item })) > 1
  })
  |> list.unique
}

fn is_lower(ch: String) -> Bool {
  string.contains("abcdefghijklmnopqrstuvwxyz", ch)
}

fn is_alpha(ch: String) -> Bool {
  string.contains("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", ch)
}

fn is_digit(ch: String) -> Bool {
  string.contains("0123456789", ch)
}

fn conflict(article: Int, fact: String, fix: String) -> Note {
  Note(
    class: stop.Conflict,
    text: "server.gleam: "
      <> fact
      <> " (article "
      <> int.to_string(article)
      <> ") — "
      <> fix,
  )
}

fn missing(article: Int, fact: String, fix: String) -> Note {
  Note(
    class: stop.Missing,
    text: "server.gleam: "
      <> fact
      <> " (article "
      <> int.to_string(article)
      <> ") — "
      <> fix,
  )
}
