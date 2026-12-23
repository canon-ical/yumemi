//// yumemi auth IdP standard HTML UI CSS/SVG generator (spec-03).
//// Derives all 11 `--auth-*` CSS custom properties from `brand.face`'s `front.shell`
//// using WCAG 2.1 relative luminance and contrast ratio, computes the SHA-256 CSP
//// `style-src` hash, and prepares sanitized inline SVG logo header HTML.

import gleam/float
import gleam/int
import gleam/list
import gleam/option.{type Option, None, Some}
import gleam/result
import gleam/string
import simplifile
import yumemi/gen/model
import yumemi/gen/reader/front as front_reader

@external(javascript, "../../gen_ffi.mjs", "sha256_base64")
pub fn sha256_base64(text: String) -> String

/// All 11 CSS custom properties derived for the IdP standard HTML theme.
pub type Palette {
  Palette(
    bg: String,
    text: String,
    accent: String,
    on_accent: String,
    color_scheme: String,
    surface: String,
    muted: String,
    rule: String,
    control: String,
    danger: String,
    backdrop: String,
  )
}

/// Generated brand UI assets ready to bake into `src/gen/auth/config.mjs`.
pub type BrandUi {
  BrandUi(
    palette: Palette,
    page_css: String,
    style_src: String,
    brand_header_html: String,
    /// `""` for the classic band layout (`Brand`), `"gate"` for `GateBrand`.
    layout: String,
    /// Logo markup placed at the top of `<main>` in the gate layout; `""` for `Brand`.
    brand_logo_html: String,
  )
}

/// Build brand UI assets from `front.shell` and an optional raw SVG logo string.
pub fn build(
  brand_name: String,
  shell: front_reader.Shell,
  logo_svg: Option(String),
) -> BrandUi {
  build_from_colors(
    brand_name,
    shell.background,
    shell.text,
    shell.accent,
    logo_svg,
  )
}

/// Build brand UI assets from raw `#rrggbb` color strings and an optional SVG logo.
pub fn build_from_colors(
  brand_name: String,
  background: String,
  text: String,
  accent: String,
  logo_svg: Option(String),
) -> BrandUi {
  let palette = derive_palette_from_colors(background, text, accent)
  let css = page_css(palette)
  BrandUi(
    palette: palette,
    page_css: css,
    style_src: style_src(css),
    brand_header_html: brand_header_html(brand_name, logo_svg),
    layout: "",
    brand_logo_html: "",
  )
}

/// Turn band-layout assets into gate-layout assets: no `<header class="band">`, the logo
/// goes to the top of `<main>`, and `css` (when given) replaces the default page CSS exactly.
pub fn to_gate(
  ui: BrandUi,
  brand_name: String,
  logo_svg: Option(String),
  css: Option(String),
) -> BrandUi {
  let page = case css {
    Some(text) -> text
    None -> ui.page_css
  }
  BrandUi(
    ..ui,
    page_css: page,
    style_src: style_src(page),
    brand_header_html: "",
    layout: "gate",
    brand_logo_html: brand_logo_html(brand_name, logo_svg),
  )
}

/// Default (no front shell found) UI assets for a brand. `GateBrand` gets the gate layout
/// with the default CSS and the escaped brand title.
pub fn default_for_brand(brand: model.Brand) -> BrandUi {
  let base =
    build_from_colors(brand.name, "#ffffff", "#111111", "#111111", None)
  case brand {
    model.Brand(..) -> base
    model.GateBrand(name: name, ..) -> to_gate(base, name, None, None)
  }
}

/// Load a brand logo SVG from `<face_dir>/priv/static/<rel_path>` and build UI assets.
pub fn build_for_brand(
  brand: model.Brand,
  shell: front_reader.Shell,
  face_dir: String,
) -> Result(BrandUi, String) {
  use logo_svg <- result.try(case brand.logo {
    None -> Ok(None)
    Some(rel_path) -> load_logo_svg(face_dir, rel_path) |> result.map(Some)
  })
  let base = build(brand.name, shell, logo_svg)
  case brand {
    model.Brand(..) -> Ok(base)
    model.GateBrand(name: name, css: css, ..) -> {
      use css_text <- result.try(case css {
        None -> Ok(None)
        Some(rel_path) -> load_page_css(face_dir, rel_path) |> result.map(Some)
      })
      Ok(to_gate(base, name, logo_svg, css_text))
    }
  }
}

/// Read `<face_dir>/priv/static/<rel_path>` (leading `/` stripped) as the exact page CSS.
/// Only newlines are touched: CRLF and lone CR become LF, as the HTML parser does before
/// CSP hashes the `<style>` text, so `style_src` matches what the browser computes.
pub fn load_page_css(
  face_dir: String,
  rel_path: String,
) -> Result(String, String) {
  let full_path = static_path(face_dir, rel_path)
  case simplifile.read(full_path) {
    Ok(content) ->
      Ok(
        content
        |> string.replace("\r\n", "\n")
        |> string.replace("\r", "\n"),
      )
    Error(_) -> Error("failed to read brand page CSS: " <> full_path)
  }
}

fn static_path(face_dir: String, rel_path: String) -> String {
  strip_trailing_slashes(face_dir)
  <> "/priv/static/"
  <> strip_leading_slashes(rel_path)
}

/// Read `<face_dir>/priv/static/<rel_path>` (leading `/` stripped) as UTF-8.
pub fn load_logo_svg(
  face_dir: String,
  rel_path: String,
) -> Result(String, String) {
  let full_path = static_path(face_dir, rel_path)
  case simplifile.read(full_path) {
    Ok(content) -> Ok(content)
    Error(_) -> Error("failed to read brand logo SVG: " <> full_path)
  }
}

/// Derive all 11 `--auth-*` CSS custom properties from a `front.Shell`.
pub fn derive_palette(shell: front_reader.Shell) -> Palette {
  derive_palette_from_colors(shell.background, shell.text, shell.accent)
}

/// Derive all 11 `--auth-*` CSS custom properties from `#rrggbb` strings.
pub fn derive_palette_from_colors(
  background: String,
  text: String,
  accent: String,
) -> Palette {
  let bg_rgb = parse_hex_rgb_or_default(background, #(255, 255, 255))
  let text_rgb = parse_hex_rgb_or_default(text, #(17, 17, 17))
  let accent_rgb = parse_hex_rgb_or_default(accent, #(17, 17, 17))

  let bg_hex = rgb_to_hex(bg_rgb)
  let text_hex = rgb_to_hex(text_rgb)
  let accent_hex = rgb_to_hex(accent_rgb)

  let l_bg = rgb_luminance(bg_rgb)
  let l_accent = rgb_luminance(accent_rgb)
  let cr_accent_bg = contrast_ratio(l_accent, l_bg)

  let l_white = 1.0
  let l_near_black = rgb_luminance(#(0x11, 0x11, 0x11))
  let on_accent = case cr_accent_bg >=. 4.5 {
    True -> bg_hex
    False ->
      case
        contrast_ratio(l_accent, l_white)
        >=. contrast_ratio(l_accent, l_near_black)
      {
        True -> "#ffffff"
        False -> "#111111"
      }
  }

  let color_scheme = case l_bg >=. 0.25 {
    True -> "light"
    False -> "dark"
  }

  let surface = case l_bg >=. 0.5 {
    True -> "color-mix(in oklab,#ffffff 70%,var(--auth-bg))"
    False -> "color-mix(in oklab,var(--auth-text) 7%,var(--auth-bg))"
  }

  let #(ar, ag, ab) = accent_rgb
  let is_red_accent =
    int.to_float(ar) >. int.to_float(ag) *. 1.5
    && int.to_float(ar) >. int.to_float(ab) *. 1.3

  let danger = case cr_accent_bg >=. 4.5 && is_red_accent {
    True -> "var(--auth-accent)"
    False ->
      case l_bg >=. 0.25 {
        True -> "#b42318"
        False -> "#f97066"
      }
  }

  Palette(
    bg: bg_hex,
    text: text_hex,
    accent: accent_hex,
    on_accent: on_accent,
    color_scheme: color_scheme,
    surface: surface,
    muted: "color-mix(in oklab,var(--auth-text) 66%,var(--auth-bg))",
    rule: "color-mix(in oklab,var(--auth-text) 18%,var(--auth-bg))",
    control: "color-mix(in oklab,var(--auth-text) 38%,var(--auth-bg))",
    danger: danger,
    backdrop: "color-mix(in oklab,var(--auth-text) 55%,transparent)",
  )
}

/// Compute WCAG 2.1 relative luminance for a `#rrggbb` color string.
pub fn relative_luminance(hex: String) -> Result(Float, Nil) {
  case parse_hex_rgb(hex) {
    Ok(rgb) -> Ok(rgb_luminance(rgb))
    Error(_) -> Error(Nil)
  }
}

/// Compute WCAG 2.1 contrast ratio between two relative luminances.
pub fn contrast_ratio(l1: Float, l2: Float) -> Float {
  let lighter = float.max(l1, l2)
  let darker = float.min(l1, l2)
  { lighter +. 0.05 } /. { darker +. 0.05 }
}

/// Compute CSP `style-src` token `'sha256-<base64>'` for the exact `page_css` body.
pub fn style_src(css: String) -> String {
  "'sha256-" <> sha256_base64(css) <> "'"
}

/// Render the exact inline `<style>` body containing all 11 `--auth-*` CSS variables.
pub fn page_css(palette: Palette) -> String {
  ":root{\n"
  <> "color-scheme:"
  <> palette.color_scheme
  <> ";\n"
  <> "--auth-color-scheme:"
  <> palette.color_scheme
  <> ";\n"
  <> "--auth-bg:"
  <> palette.bg
  <> ";--auth-text:"
  <> palette.text
  <> ";--auth-accent:"
  <> palette.accent
  <> ";--auth-on-accent:"
  <> palette.on_accent
  <> ";\n"
  <> "--auth-surface:"
  <> palette.surface
  <> ";--auth-muted:"
  <> palette.muted
  <> ";\n"
  <> "--auth-rule:"
  <> palette.rule
  <> ";--auth-control:"
  <> palette.control
  <> ";\n"
  <> "--auth-danger:"
  <> palette.danger
  <> ";--auth-backdrop:"
  <> palette.backdrop
  <> ";\n"
  <> "}\n"
  <> "*,*::before,*::after{box-sizing:border-box;}\n"
  <> "body{margin:0;background:var(--auth-bg);color:var(--auth-text);font-family:\"Noto Sans JP\",system-ui,-apple-system,\"Segoe UI\",sans-serif;font-size:1rem;font-weight:400;line-height:1.75;-webkit-font-smoothing:antialiased;}\n"
  <> ".band{display:flex;align-items:center;justify-content:center;min-height:56px;padding:8px 16px;background:var(--auth-accent);color:var(--auth-on-accent);}\n"
  <> ".wordmark{display:block;width:160px;max-width:100%;max-height:36px;height:auto;}\n"
  <> ".brand-title{font-size:1.125rem;font-weight:600;letter-spacing:.02em;color:var(--auth-on-accent);}\n"
  <> ".content{max-width:390px;margin:0 auto;padding:24px 16px 32px;}\n"
  <> "h1{margin:0 0 16px;font-size:1.5rem;font-weight:600;line-height:1.35;overflow-wrap:anywhere;}\n"
  <> "p{margin:0 0 16px;}\n"
  <> "form{margin:0 0 20px;}\n"
  <> ".field{margin:0 0 16px;}\n"
  <> ".field label{display:block;font-size:.875rem;font-weight:600;line-height:1.5;}\n"
  <> ".field input{display:block;width:100%;min-height:48px;margin-top:8px;padding:11px 16px;border:1px solid var(--auth-control);border-radius:4px;background:var(--auth-surface);color:var(--auth-text);font-family:inherit;font-size:1rem;font-weight:400;line-height:1.5;}\n"
  <> ".field .hint{display:block;margin-top:8px;font-size:.875rem;line-height:1.5;color:var(--auth-muted);}\n"
  <> "a{color:var(--auth-accent);text-decoration:underline;text-underline-offset:.2em;}\n"
  <> ":where(a,button,input):focus-visible{outline:2px solid var(--auth-text);outline-offset:3px;}\n"
  <> ".age,.fine{font-size:.875rem;line-height:1.5;color:var(--auth-muted);}\n"
  <> ".grecaptcha-badge{visibility:hidden;}\n"
  <> ".cf-turnstile,.yumemi-human-recaptcha{margin:0 0 16px;}\n"
  <> ".notice{padding:12px 16px;border:1px solid var(--auth-rule);border-radius:4px;background:var(--auth-surface);line-height:1.5;}\n"
  <> ".error{padding:12px 16px;border:1px solid var(--auth-danger);border-radius:4px;background:var(--auth-surface);color:var(--auth-danger);font-weight:600;line-height:1.5;}\n"
  <> ".error::before{content:\"\u{ff01}\";font-weight:600;margin-right:.25rem;}\n"
  <> ".error a{color:inherit;}\n"
  <> ".submit{margin:0;}\n"
  <> ".submit button{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:48px;padding:12px 16px;border:1px solid var(--auth-accent);border-radius:4px;background:var(--auth-accent);color:var(--auth-on-accent);font-family:inherit;font-size:.875rem;font-weight:600;line-height:1.5;white-space:nowrap;cursor:pointer;}\n"
  <> ".submit-secondary button{background:var(--auth-surface);color:var(--auth-text);border-color:var(--auth-control);}\n"
  <> ".divider{margin:20px 0;border:0;border-top:1px solid var(--auth-rule);}\n"
  <> ".link{font-size:.875rem;line-height:1.5;}\n"
  <> ".sending{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--auth-backdrop);}\n"
  <> ".sending[hidden]{display:none;}\n"
  <> ".sending-box{width:100%;max-width:320px;padding:24px 16px;border:1px solid var(--auth-rule);border-radius:4px;background:var(--auth-surface);color:var(--auth-text);text-align:center;}\n"
  <> ".sending-spin{display:block;width:24px;height:24px;margin:0 auto 12px;border:3px solid var(--auth-rule);border-top-color:var(--auth-accent);border-radius:50%;}\n"
  <> ".sending-title{margin:0;font-size:1rem;font-weight:600;line-height:1.5;}\n"
  <> ".sending-note{margin:8px 0 0;font-size:.875rem;line-height:1.5;color:var(--auth-muted);}\n"
  <> ".sending-note[hidden]{display:none;}\n"
  <> "@media (prefers-reduced-motion:no-preference){.sending-spin{animation:sending-spin 900ms linear infinite;}@keyframes sending-spin{to{transform:rotate(360deg);}}}"
}

/// Escape HTML special characters for text and attribute values.
pub fn escape_html(text: String) -> String {
  text
  |> string.replace("&", "&amp;")
  |> string.replace("<", "&lt;")
  |> string.replace(">", "&gt;")
  |> string.replace("\"", "&quot;")
  |> string.replace("'", "&#39;")
}

/// Strip XML declaration, DOCTYPE, and HTML comments from an SVG string, then ensure
/// the root `<svg` element carries `class="wordmark"`.
pub fn clean_svg_logo(raw_svg: String) -> String {
  let cleaned =
    raw_svg
    |> strip_comments
    |> strip_prolog
    |> string.trim
  ensure_svg_wordmark_class(cleaned)
}

/// Build `<header class="band">...</header>` with inline SVG logo or escaped brand title.
pub fn brand_header_html(
  brand_name: String,
  logo_svg: Option(String),
) -> String {
  case logo_svg {
    Some(raw) -> {
      let svg = clean_svg_logo(raw)
      "<header class=\"band\">" <> svg <> "</header>"
    }
    None ->
      "<header class=\"band\"><span class=\"brand-title\">"
      <> escape_html(brand_name)
      <> "</span></header>"
  }
}

/// Logo markup for the top of `<main>` in the gate layout: the cleaned inline SVG, or
/// the escaped brand title when there is no logo.
pub fn brand_logo_html(brand_name: String, logo_svg: Option(String)) -> String {
  case logo_svg {
    Some(raw) -> clean_svg_logo(raw)
    None -> "<p class=\"brand-title\">" <> escape_html(brand_name) <> "</p>"
  }
}

// ── Internal helpers ─────────────────────────────────────────────────────────

fn strip_leading_slashes(path: String) -> String {
  case string.starts_with(path, "/") {
    True -> strip_leading_slashes(string.drop_start(path, 1))
    False -> path
  }
}

fn strip_trailing_slashes(path: String) -> String {
  case string.ends_with(path, "/") {
    True -> strip_trailing_slashes(string.drop_end(path, 1))
    False -> path
  }
}

fn parse_hex_rgb_or_default(
  raw: String,
  fallback: #(Int, Int, Int),
) -> #(Int, Int, Int) {
  case parse_hex_rgb(raw) {
    Ok(rgb) -> rgb
    Error(_) -> fallback
  }
}

fn parse_hex_rgb(raw: String) -> Result(#(Int, Int, Int), Nil) {
  case string.to_graphemes(string.trim(raw)) {
    ["#", r1, r2, g1, g2, b1, b2] -> {
      case hex_pair(r1, r2), hex_pair(g1, g2), hex_pair(b1, b2) {
        Ok(r), Ok(g), Ok(b) -> Ok(#(r, g, b))
        _, _, _ -> Error(Nil)
      }
    }
    _ -> Error(Nil)
  }
}

fn hex_pair(high: String, low: String) -> Result(Int, Nil) {
  case hex_digit(high), hex_digit(low) {
    Ok(h), Ok(l) -> Ok(h * 16 + l)
    _, _ -> Error(Nil)
  }
}

fn hex_digit(ch: String) -> Result(Int, Nil) {
  case string.lowercase(ch) {
    "0" -> Ok(0)
    "1" -> Ok(1)
    "2" -> Ok(2)
    "3" -> Ok(3)
    "4" -> Ok(4)
    "5" -> Ok(5)
    "6" -> Ok(6)
    "7" -> Ok(7)
    "8" -> Ok(8)
    "9" -> Ok(9)
    "a" -> Ok(10)
    "b" -> Ok(11)
    "c" -> Ok(12)
    "d" -> Ok(13)
    "e" -> Ok(14)
    "f" -> Ok(15)
    _ -> Error(Nil)
  }
}

fn rgb_to_hex(rgb: #(Int, Int, Int)) -> String {
  let #(r, g, b) = rgb
  "#" <> byte_to_hex(r) <> byte_to_hex(g) <> byte_to_hex(b)
}

fn byte_to_hex(value: Int) -> String {
  let clamped = case value < 0 {
    True -> 0
    False ->
      case value > 255 {
        True -> 255
        False -> value
      }
  }
  nibble_to_hex(clamped / 16) <> nibble_to_hex(clamped % 16)
}

fn nibble_to_hex(n: Int) -> String {
  case n {
    0 -> "0"
    1 -> "1"
    2 -> "2"
    3 -> "3"
    4 -> "4"
    5 -> "5"
    6 -> "6"
    7 -> "7"
    8 -> "8"
    9 -> "9"
    10 -> "a"
    11 -> "b"
    12 -> "c"
    13 -> "d"
    14 -> "e"
    _ -> "f"
  }
}

fn rgb_luminance(rgb: #(Int, Int, Int)) -> Float {
  let #(r, g, b) = rgb
  0.2126
  *. linearize_channel(r)
  +. 0.7152
  *. linearize_channel(g)
  +. 0.0722
  *. linearize_channel(b)
}

fn linearize_channel(channel: Int) -> Float {
  let s = int.to_float(channel) /. 255.0
  case s <=. 0.04045 {
    True -> s /. 12.92
    False ->
      case float.power({ s +. 0.055 } /. 1.055, 2.4) {
        Ok(val) -> val
        Error(_) -> 0.0
      }
  }
}

fn strip_comments(text: String) -> String {
  case string.split_once(text, "<!--") {
    Error(_) -> text
    Ok(#(before, rest)) ->
      case string.split_once(rest, "-->") {
        Error(_) -> before
        Ok(#(_, after)) -> before <> strip_comments(after)
      }
  }
}

fn strip_prolog(text: String) -> String {
  let trimmed = string.trim_start(text)
  let lower = string.lowercase(trimmed)
  case string.starts_with(lower, "<?xml") {
    True ->
      case string.split_once(trimmed, "?>") {
        Ok(#(_, rest)) -> strip_prolog(rest)
        Error(_) -> trimmed
      }
    False ->
      case string.starts_with(lower, "<!doctype") {
        True ->
          case string.split_once(trimmed, ">") {
            Ok(#(_, rest)) -> strip_prolog(rest)
            Error(_) -> trimmed
          }
        False -> trimmed
      }
  }
}

fn ensure_svg_wordmark_class(svg: String) -> String {
  let lower = string.lowercase(svg)
  case string.starts_with(lower, "<svg") {
    False -> svg
    True ->
      case string.split_once(svg, ">") {
        Error(_) -> svg
        Ok(#(open_tag, rest)) ->
          case extract_class_value(open_tag) {
            None -> {
              let tag_name = string.slice(open_tag, 0, 4)
              let attrs = string.drop_start(open_tag, 4)
              tag_name <> " class=\"wordmark\"" <> attrs <> ">" <> rest
            }
            Some(#(before, value, after)) ->
              case
                value
                |> string.split(" ")
                |> list.any(fn(token) { string.trim(token) == "wordmark" })
              {
                True -> svg
                False -> {
                  let trimmed = string.trim(value)
                  let next = case trimmed == "" {
                    True -> "wordmark"
                    False -> "wordmark " <> trimmed
                  }
                  before <> next <> after <> ">" <> rest
                }
              }
          }
      }
  }
}

/// Find the root tag's own `class` attribute: `class=` must follow whitespace, so
/// `data-class=` and similar attribute names never match. The earliest match wins.
fn extract_class_value(open_tag: String) -> Option(#(String, String, String)) {
  [" ", "\n", "\t", "\r"]
  |> list.flat_map(fn(sep) { [#(sep, "\""), #(sep, "'")] })
  |> list.filter_map(fn(pair) {
    let #(sep, quote) = pair
    let marker = sep <> "class=" <> quote
    case string.split_once(open_tag, marker) {
      Ok(#(before, rest)) ->
        case string.split_once(rest, quote) {
          Ok(#(value, after)) ->
            Ok(#(
              string.length(before),
              #(before <> marker, value, quote <> after),
            ))
          Error(_) -> Error(Nil)
        }
      Error(_) -> Error(Nil)
    }
  })
  |> list.sort(fn(a, b) { int.compare(a.0, b.0) })
  |> list.first
  |> option.from_result
  |> option.map(fn(found) { found.1 })
}
