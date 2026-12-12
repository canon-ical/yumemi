//// 業務付き CMS の機能の宣言の検査(0.12、51 v6 第 32・33・36・37・39・40 条)。
////
//// - 申告:門の `Declared` / `WhenDeclared`・要件の `Declared`・役の `Declare` / `NeedsDeclared` の kind が
////   `browser.declarations` に無い、`browser` の宣言が無い(第 32 条)。`Declaration` の重なり・綴り・期間(第 33 条)
//// - 数える口:`ToService` の Service と Args(第 36 条)、`Store` の `resolve` と欄・`browser` の宣言(第 37 条)
//// - media の variant の名と `theme_background`(第 39 条)
//// - 同意:要件と門の `Consented` / `ConsentedFor` の kind が `consents` に無い(第 40 条)
////
//// 面の門の検査(`gate_notes`)は面ごとに、back の宣言の検査(`notes`)は app に 1 回。

import glance
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/string
import yumemi/gen/emit/blobs
import yumemi/gen/emit/http as http_emit
import yumemi/gen/glance_util as g
import yumemi/gen/model
import yumemi/gen/reader/gate
import yumemi/gen/source.{type Unit}
import yumemi/gen/stop.{type Note, Note}

/// Service の `pub const requires` の 1 項(`Declared` / `Consented` / `ConsentedFor`、0.16.0 の `Challenged`)。
/// `Challenged` は `kind` を持たず、`action` を `kind` に入れる(0.16.0 B8)。
pub type Requirement {
  Requirement(service: String, constructor: String, kind: String)
}

/// back の Service の要件を読む。kind が文字列の literal でない項は kind "" で返す(検査で名指す)。
pub fn requirements(units: List(Unit)) -> List(Requirement) {
  units
  |> list.filter(fn(unit) { string.starts_with(unit.path, "service/") })
  |> list.flat_map(fn(unit) {
    let service = string.drop_start(unit.path, string.length("service/"))
    case g.find_constant(unit.module, "requires") {
      None -> []
      Some(constant) ->
        g.list_elements(constant.value)
        |> list.map(fn(item) {
          let constructor = option.unwrap(g.ctor_name(item), "")
          let kind =
            case g.labelled(item, "kind"), g.labelled(item, "action") {
              Some(value), _ | None, Some(value) -> Some(value)
              None, None -> list.first(g.args(item)) |> option.from_result
            }
            |> option.then(g.string_value)
            |> option.unwrap("")
          Requirement(service: service, constructor: constructor, kind: kind)
        })
    }
  })
}

fn declared_kinds(app: model.App) -> Option(List(String)) {
  option.map(app.server.browser, fn(browser) {
    list.map(browser.declarations, fn(d) { d.kind })
  })
}

fn declaration_note(app: model.App, kind: String, where: String) -> List(Note) {
  case declared_kinds(app) {
    None -> [
      Note(
        stop.Conflict,
        where
          <> ": the browser declaration \""
          <> kind
          <> "\" has no `browser` declaration in src/server.gleam (browser declarations are baked into the signed browser cookie)",
      ),
    ]
    Some(kinds) ->
      case list.contains(kinds, kind) {
        True -> []
        False -> [
          Note(
            stop.Conflict,
            where
              <> ": the browser declaration \""
              <> kind
              <> "\" is not in browser.declarations of src/server.gleam (declared kinds: "
              <> string.join(kinds, ", ")
              <> ")",
          ),
        ]
      }
  }
}

fn consent_note(app: model.App, kind: String, where: String) -> List(Note) {
  case list.contains(app.server.consents, kind) {
    True -> []
    False -> [
      Note(
        stop.Conflict,
        where
          <> ": the consent \""
          <> kind
          <> "\" is not in `consents` of src/server.gleam (declared kinds: "
          <> string.join(app.server.consents, ", ")
          <> ")",
      ),
    ]
  }
}

/// 面の門の申告と同意の綴り(第 32・40 条)。
pub fn gate_notes(
  app: model.App,
  face_name: String,
  declared: gate.Gate,
) -> List(Note) {
  let where = face_name <> "/gate"
  let checks = list.flat_map(declared.rules, fn(rule) { rule.checks })
  let whens =
    list.append(
      list.map(declared.redirects, fn(redirect) { redirect.when }),
      case declared.pageview {
        Some(pageview) -> pageview.only
        None -> []
      },
    )
  list.flatten([
    list.flat_map(checks, fn(check) {
      case check {
        gate.Declared(kind: kind, ..) -> declaration_note(app, kind, where)
        gate.Consented(kind: kind, ..) -> consent_note(app, kind, where)
        _ -> []
      }
    }),
    list.flat_map(whens, fn(when) {
      case when {
        model.WhenDeclared(kind) -> declaration_note(app, kind, where)
        model.WhenSignedIn -> []
      }
    }),
  ])
  |> list.unique
}

/// back の宣言の検査(第 32・33・36・37・39・40 条)と、`ToService` の逃げ道の数(警告)。
pub fn notes(app: model.App, units: List(Unit)) -> List(Note) {
  list.flatten([
    requirement_notes(app, units),
    challenge_notes(app, units),
    quota_notes(app),
    role_notes(app),
    declaration_notes(app),
    consent_declaration_notes(app),
    counted_notes(app, units),
    media_notes(app),
    blobs.notes(app, units),
  ])
}

fn requirement_notes(app: model.App, units: List(Unit)) -> List(Note) {
  requirements(units)
  |> list.flat_map(fn(requirement) {
    let where = "service." <> requirement.service <> " requires"
    case requirement.constructor, requirement.kind {
      "Declared", "" | "Consented", "" | "ConsentedFor", "" -> [
        Note(
          stop.Conflict,
          where
            <> ": write the kind of "
            <> requirement.constructor
            <> " as a string literal",
        ),
      ]
      "Declared", kind -> declaration_note(app, kind, where)
      "Consented", kind | "ConsentedFor", kind -> consent_note(app, kind, where)
      "Challenged", _ -> []
      constructor, _ -> [
        Note(
          stop.Conflict,
          where
            <> ": the item `"
            <> constructor
            <> "` is none of Declared, Consented and ConsentedFor (the 0.11 requirement names were removed in 0.12)",
        ),
      ]
    }
  })
}

/// 人の確かめ(0.16.0 B8、第 70 条)。要件 `Challenged(action)` は業者の宣言 `challenge` を要し、`action` は業者が
/// widget に載せられる字(英数字・`_` の 32 字まで ── Turnstile は `-` も通すが reCAPTCHA は通さない)の literal。token は本文で運ぶので、読みの Service(GET で本文を
/// 持たない)には置けず、`challenge.field` は Service の Args の欄と重ならない。`field` は英小文字・数字・`_` の名。
fn challenge_notes(app: model.App, units: List(Unit)) -> List(Note) {
  let field_notes = case app.server.challenge {
    Some(challenge) ->
      case snake_name(challenge.field) {
        True -> []
        False -> [
          Note(
            stop.Conflict,
            "server.gleam: the challenge field \""
              <> challenge.field
              <> "\" is not a [a-z_][a-z0-9_]* name (article 70)",
          ),
        ]
      }
    None -> []
  }
  let requirement_notes =
    requirements(units)
    |> list.filter(fn(requirement) { requirement.constructor == "Challenged" })
    |> list.flat_map(fn(requirement) {
      let where = "service." <> requirement.service <> " requires Challenged"
      let service =
        list.find(app.services, fn(service) {
          service.module == requirement.service
        })
      list.flatten([
        case app.server.challenge {
          None -> [
            where
            <> ": no provider is declared — write pub const challenge: server.Challenge in src/server.gleam",
          ]
          Some(challenge) ->
            case service {
              Ok(service) ->
                case
                  list.any(service.args, fn(arg) { arg.name == challenge.field })
                {
                  True -> [
                    where
                    <> ": the Service's Args has a field named like the challenge field \""
                    <> challenge.field
                    <> "\" — take the token out of that field of the body",
                  ]
                  False -> []
                }
              Error(_) -> []
            }
        },
        case requirement.kind {
          "" -> [where <> ": write the action as a string literal"]
          action ->
            case action_name(action) {
              True -> []
              False -> [
                where
                <> ": the action \""
                <> action
                <> "\" is not a name of up to 32 letters, digits and _ (it would not fit both the Turnstile and the reCAPTCHA widget)",
              ]
            }
        },
        case service {
          Ok(model.Service(effect: model.ReadEffect, ..)) -> [
            where
            <> ": it is on a read Service — the token travels in the body, so put it only on a write Service",
          ]
          _ -> []
        },
      ])
      |> list.map(fn(text) { Note(stop.Conflict, article_in(text, 70)) })
    })
  list.append(field_notes, requirement_notes)
}

@external(javascript, "../../gen_ffi.mjs", "iana_zone")
fn iana_zone(name: String) -> Bool

/// 回数の天井(0.16.0 B6、第 71 条)。名は英小文字・数字・`_` の名で `quotas` の中で 1 つ、`services` は 1 つ以上で全部が
/// 在る Service、上限は 0 以上(0 は「その主体には使わせない」)、`zone` は IANA の時刻帯の名(`Area/Location` の形か
/// `UTC`)。`+09:00` のようなずれの字・`JST` のような略称は受けない ── 夏時刻の在る地域で暦日の区切りがずれ、略称は
/// 地域で意味が割れる。綴りは大文字小文字まで正しいものだけ(`Asia/tokyo` は断る)。`browser` が 0 より大きい天井は
/// browser の印(`browser: BrowserCookie`)の宣言を要する ── 無ければ印が焼かれず、上限は飾りで匿名の要求はいつも 429。
fn quota_notes(app: model.App) -> List(Note) {
  let quotas = app.server.quotas
  list.flat_map(quotas, fn(quota) {
    let where = "server.gleam: quotas \"" <> quota.name <> "\""
    list.flatten([
      case snake_name(quota.name) {
        True -> []
        False -> [where <> ": name is not a [a-z_][a-z0-9_]* name"]
      },
      case list.count(quotas, fn(other) { other.name == quota.name }) > 1 {
        True -> [where <> ": name appears more than once in quotas"]
        False -> []
      },
      case quota.services {
        [] -> [where <> ": services is empty"]
        services ->
          list.filter_map(services, fn(service) {
            case list.any(app.services, fn(row) { row.module == service }) {
              True -> Error(Nil)
              False ->
                Ok(
                  where
                  <> ": \""
                  <> service
                  <> "\" in services is not a Service",
                )
            }
          })
      },
      case quota.party < 0 || quota.browser < 0 {
        True -> [where <> ": a limit (party or browser) is negative"]
        False -> []
      },
      case quota.browser > 0, app.server.browser {
        True, None -> [
          where
          <> ": browser is above 0 but no browser mark (BrowserCookie) is declared, so anonymous requests always get 429"
          <> " — set browser to 0, or declare browser",
        ]
        _, _ -> []
      },
      case iana_zone(quota.zone) {
        True -> []
        False -> [
          where
          <> ": the zone \""
          <> quota.zone
          <> "\" is not an IANA time zone name (the form Asia/Tokyo or UTC, spelled with the right case)",
        ]
      },
    ])
    |> list.unique
    |> list.map(fn(text) { Note(stop.Conflict, article_in(text, 71)) })
  })
}

/// `<事実> (article N) — <直し方>`。直し方(` — ` の後)が無ければ条を末尾に置く。
fn article_in(text: String, number: Int) -> String {
  let article = " (article " <> int.to_string(number) <> ")"
  case string.split_once(text, " — ") {
    Ok(#(fact, fix)) -> fact <> article <> " — " <> fix
    Error(_) -> text <> article
  }
}

fn snake_name(name: String) -> Bool {
  case string.to_graphemes(name) {
    [] -> False
    [first, ..rest] ->
      string.contains("abcdefghijklmnopqrstuvwxyz_", first)
      && list.all(rest, fn(c) {
        string.contains("abcdefghijklmnopqrstuvwxyz0123456789_", c)
      })
  }
}

fn action_name(name: String) -> Bool {
  let graphemes = string.to_graphemes(name)
  graphemes != []
  && list.length(graphemes) <= 32
  && list.all(graphemes, fn(c) {
    string.contains(
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_",
      c,
    )
  })
}

fn role_notes(app: model.App) -> List(Note) {
  app.server.attached_roles
  |> list.flat_map(fn(row) {
    case row.role {
      "declare" | "needs_declared" ->
        declaration_note(
          app,
          row.kind,
          "server.gleam: attached_roles " <> row.attached,
        )
      _ -> []
    }
  })
}

fn declaration_notes(app: model.App) -> List(Note) {
  case app.server.browser {
    None -> []
    Some(browser) -> {
      let kinds = list.map(browser.declarations, fn(d) { d.kind })
      let claims = list.map(browser.declarations, fn(d) { d.claim })
      list.flatten([
        kinds
          |> list.filter(fn(kind) { list.count(kinds, fn(k) { k == kind }) > 1 })
          |> list.unique
          |> list.map(fn(kind) {
            "the browser declaration kind \"" <> kind <> "\" appears twice"
          }),
        claims
          |> list.filter(fn(claim) {
            list.count(claims, fn(c) { c == claim }) > 1
          })
          |> list.unique
          |> list.map(fn(claim) {
            "the browser declaration claim \"" <> claim <> "\" appears twice"
          }),
        browser.declarations
          |> list.filter_map(fn(d) {
            case
              gate.slug_name(d.kind),
              d.claim != "" && d.claim != "id",
              d.max_age_days >= 1 && d.max_age_days <= browser.max_age_days
            {
              True, True, True -> Error(Nil)
              False, _, _ ->
                Ok(
                  "the browser declaration kind \""
                  <> d.kind
                  <> "\" is not [a-z][a-z0-9_]*",
                )
              _, False, _ ->
                Ok(
                  "the claim of \""
                  <> d.kind
                  <> "\" must be a name that is neither empty nor id",
                )
              _, _, False ->
                Ok(
                  "the max_age_days "
                  <> int.to_string(d.max_age_days)
                  <> " of \""
                  <> d.kind
                  <> "\" is outside 1 to the cookie's max_age_days ("
                  <> int.to_string(browser.max_age_days)
                  <> ")",
                )
            }
          }),
      ])
      |> list.map(fn(text) {
        Note(stop.Conflict, "server.gleam: browser: " <> text)
      })
    }
  }
}

/// `ConsentDeclaration` の同意の名(0.16.0 B9)は `consents` の名(第 32 条の同意の綴りと同じ止め)。
fn consent_declaration_notes(app: model.App) -> List(Note) {
  case app.server.browser {
    None -> []
    Some(browser) ->
      list.flat_map(browser.declarations, fn(d) {
        case d.consent {
          Some(consent) ->
            consent_note(
              app,
              consent,
              "server.gleam: ConsentDeclaration(kind: \""
                <> d.kind
                <> "\") in browser.declarations",
            )
          None -> []
        }
      })
  }
}

/// 送る本文の欄の名 -> 必ず載るか(`kind`・`client_at`・`path` と framework の `id` は必ず、他は載らないことがある)。
fn event_fields(fields: List(model.PageviewField)) -> List(#(String, Bool)) {
  [
    #("id", True),
    ..list.flat_map(fields, fn(field) {
      let required = case field {
        model.NavKindField | model.ClientAtField | model.PathField -> True
        _ -> False
      }
      list.map(gate.field_names(field), fn(name) { #(name, required) })
    })
  ]
}

fn service_unit(units: List(Unit), service: String) -> Option(Unit) {
  list.find(units, fn(unit) { unit.path == "service/" <> service })
  |> option.from_result
}

/// custom type `name` の最初の構成子の (欄の名, 型) の並び。
fn record_fields(unit: Unit, name: String) -> List(#(String, glance.Type)) {
  case g.find_custom_type(unit.module, name) {
    Some(custom) ->
      case custom.variants {
        [variant, ..] ->
          list.filter_map(variant.fields, fn(field) {
            case g.variant_field_label(field) {
              Some(label) -> Ok(#(label, g.variant_field_type(field)))
              None -> Error(Nil)
            }
          })
        [] -> []
      }
    None -> []
  }
}

fn counted_notes(app: model.App, units: List(Unit)) -> List(Note) {
  app.server.counted
  |> list.flat_map(fn(counted) {
    let where = counted.face <> "/gate: pageview"
    case counted.sink {
      model.ServiceSink(service) ->
        case service_unit(units, service) {
          None -> [
            Note(
              stop.Conflict,
              where
                <> ": the Service of ToService(\""
                <> service
                <> "\") is not there",
            ),
          ]
          Some(unit) -> {
            let fields = event_fields(counted.fields)
            let args = record_fields(unit, "Args")
            let mismatched =
              list.filter_map(args, fn(arg) {
                let #(name, type_) = arg
                case list.key_find(fields, name) {
                  Error(_) ->
                    Ok(
                      "the Args field `"
                      <> name
                      <> "` is not among the fields built from fields (the fields that can be built: "
                      <> string.join(list.map(fields, fn(f) { f.0 }), ", ")
                      <> ")",
                    )
                  Ok(True) -> Error(Nil)
                  Ok(False) ->
                    case g.type_name(type_) {
                      Some("Option") -> Error(Nil)
                      _ ->
                        Ok(
                          "the Args field `"
                          <> name
                          <> "` may be absent, so take it as an Option",
                        )
                    }
                }
              })
              |> list.map(fn(text) {
                Note(
                  stop.Conflict,
                  where <> ": ToService(\"" <> service <> "\"): " <> text,
                )
              })
            // 第 36 条:event の id は必ず受ける(id の再送の検出は Service の側)。欄の型は event の値から decode できる型
            let id = case list.key_find(args, "id") {
              Ok(_) -> []
              Error(_) -> [
                Note(
                  stop.Missing,
                  where
                    <> ": ToService(\""
                    <> service
                    <> "\"): Args has no field `id` (the event's id tells resends apart)",
                ),
              ]
            }
            // 第 36 条:受け口は句を `anyone` / `party` に絞るので、どちらも無い Service には event が届かない
            // (`As(..)` だけ・`system` の Service は記録が黙って全部消える)
            let clause = case list.key_find(app.clauses, service) {
              Error(_) -> []
              Ok(clauses) ->
                case
                  list.any(clauses, fn(item) {
                    case item {
                      model.Clause(who: "Anyone", ..)
                      | model.Clause(who: "Party", ..)
                      | model.UnreadClause(..) -> True
                      model.Clause(..) -> False
                    }
                  })
                {
                  True -> []
                  False -> [
                    Note(
                      stop.Missing,
                      where
                        <> ": ToService(\""
                        <> service
                        <> "\"): the Service's allow has no `Anyone` or `Party` clause (the receiver lets events through by these 2 clauses)",
                    ),
                  ]
                }
            }
            let typed = case
              list.find(app.services, fn(row) { row.module == service })
            {
              Error(_) -> []
              Ok(row) ->
                list.filter_map(row.args, fn(arg) {
                  case list.key_find(fields, arg.name) {
                    Error(_) -> Error(Nil)
                    Ok(_) ->
                      case
                        http_emit.decodes_from_event(
                          app,
                          units,
                          row,
                          arg,
                          arg.name,
                        )
                      {
                        Ok(False) ->
                          Ok(Note(
                            stop.Conflict,
                            where
                              <> ": ToService(\""
                              <> service
                              <> "\"): the type of the Args field `"
                              <> arg.name
                              <> "` cannot be decoded from the event's value (the event's field is a string"
                              <> case arg.name {
                              "kind" ->
                                " with the 3 values initial, reload and spa"
                              _ -> ""
                            }
                              <> "; take it as a String, a value type, a hook"
                              <> case arg.name {
                              "client_at" -> ", a Datetime"
                              "kind" -> ", an enum with the 3 values"
                              _ -> ""
                            }
                              <> ")",
                          ))
                        _ -> Error(Nil)
                      }
                  }
                })
            }
            let mark = case
              http_emit.carries_browser(app, service),
              app.server.browser
            {
              True, None -> [
                Note(
                  stop.Missing,
                  where
                    <> ": ToService(\""
                    <> service
                    <> "\") carries the browser mark to the root, but src/server.gleam has no `browser` declaration",
                ),
              ]
              _, _ -> []
            }
            // 逃げ道 ToService の数は面ごとの逃げ道の 1 行に入る(0.12 段 C、emit/front の surface_notes)
            list.flatten([id, clause, mismatched, typed, mark])
          }
        }
      model.StoreSink(
        resolve: resolve,
        rollup_by: rollup_by,
        exclude_when: exclude,
      ) -> {
        let browser = case app.server.browser {
          None -> [
            Note(
              stop.Missing,
              where
                <> ": Store: src/server.gleam has no `browser` declaration (the unique mark cannot be baked)",
            ),
          ]
          Some(_) -> []
        }
        // 第 37 条:器は path で数える(訪問の入口・path の次元)。fields に `Path` が無い Store は止める
        let browser = case list.contains(counted.fields, model.PathField) {
          True -> browser
          False ->
            list.append(browser, [
              Note(
                stop.Missing,
                where
                  <> ": Store: fields has no Path (the store counts per path)",
              ),
            ])
        }
        let dims = case resolve {
          None ->
            list.map(list.append(rollup_by, exclude), fn(name) {
              Note(
                stop.Conflict,
                where
                  <> ": Store: no resolve Service returns the field `"
                  <> name
                  <> "` (None)",
              )
            })
          Some(service) ->
            case service_unit(units, service) {
              None -> [
                Note(
                  stop.Conflict,
                  where
                    <> ": Store: the resolve Service is not there: "
                    <> service,
                ),
              ]
              Some(unit) -> {
                let out = record_fields(unit, "Out")
                let args = record_fields(unit, "Args")
                list.flatten([
                  case list.map(args, fn(arg) { arg.0 }) {
                    ["path"] -> []
                    _ -> [
                      Note(
                        stop.Conflict,
                        where
                          <> ": Store: the Args of resolve (service."
                          <> service
                          <> ") must be the one field `path`",
                      ),
                    ]
                  },
                  list.filter_map(rollup_by, fn(name) {
                    case list.key_find(out, name) {
                      Ok(_) -> Error(Nil)
                      Error(_) ->
                        Ok(Note(
                          stop.Conflict,
                          where
                            <> ": Store: rollup_by `"
                            <> name
                            <> "` is not in the Out of service."
                            <> service,
                        ))
                    }
                  }),
                  list.filter_map(exclude, fn(name) {
                    case list.key_find(out, name) {
                      Ok(type_) ->
                        case g.type_name(type_) {
                          Some("Bool") -> Error(Nil)
                          _ ->
                            Ok(Note(
                              stop.Conflict,
                              where
                                <> ": Store: exclude_when `"
                                <> name
                                <> "` is not a Bool",
                            ))
                        }
                      Error(_) ->
                        Ok(Note(
                          stop.Conflict,
                          where
                            <> ": Store: exclude_when `"
                            <> name
                            <> "` is not in the Out of service."
                            <> service,
                        ))
                    }
                  }),
                ])
              }
            }
        }
        list.append(browser, dims)
      }
    }
  })
}

fn media_notes(app: model.App) -> List(Note) {
  case app.server.media {
    None -> []
    Some(media) -> {
      let names = list.map(media.variants, fn(variant) { variant.name })
      list.flatten([
        names
          |> list.filter(fn(name) { list.count(names, fn(n) { n == name }) > 1 })
          |> list.unique
          |> list.map(fn(name) {
            "the variant name \"" <> name <> "\" appears twice"
          }),
        names
          |> list.filter(fn(name) { !gate.slug_name(name) })
          |> list.map(fn(name) {
            "the variant name \"" <> name <> "\" is not [a-z][a-z0-9_]*"
          }),
        case list.contains(names, media.theme_background) {
          True -> []
          False -> [
            "theme_background \""
            <> media.theme_background
            <> "\" is not in variants",
          ]
        },
      ])
      |> list.map(fn(text) {
        Note(stop.Conflict, "server.gleam: media: " <> text)
      })
    }
  }
}
