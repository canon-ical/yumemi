//// A closed vocabulary of CSS styles. A `Style` list becomes a `Class` through `css.class`.
////
//// Reference: <https://yumemi.dev/references/front#elements>

import yumemi/front/track

pub type Length {
  Px(Float)
  Rem(Float)
  /// `var(--name)`. Only `[a-z0-9-]` is accepted; a name with other characters becomes `unset`,
  /// so nothing that could leave the declaration (`;`, `}`, `)`, blanks) is written to CSS.
  Var(name: String)
  /// `env(safe-area-inset-<edge>, 0px)`; 0px on devices without a safe area.
  Env(edge: SafeArea)
  /// `<n>dvh`: a fraction of the dynamic viewport height.
  Dvh(Float)
}

/// The four edges of the safe area (`env(safe-area-inset-*)`).
pub type SafeArea {
  SafeTop
  SafeRight
  SafeBottom
  SafeLeft
}

pub type SpaceProperty {
  Margin
  Padding
  /// Left inner padding only (`padding-left`), for example between a heading band and its text.
  PaddingLeft
  Gap
  Width
  Height
  Radius
  MinWidth
  MinHeight
  MaxWidth
}

pub type FontFamily {
  System
  SansSerif
  Serif
  Monospace
  Named(String)
}

pub type FontWeight {
  Normal
  Medium
  SemiBold
  Bold
}

pub type BorderEdge {
  AllEdges
  TopEdge
  BottomEdge
  /// The left edge only, for example a heading band or a quote rule.
  LeftEdge
  /// The right edge only.
  RightEdge
}

pub type BorderStyle {
  Solid
  Dashed
  Dotted
}

pub type ObjectFit {
  Cover
  Contain
  Fill
  ScaleDown
  FitNone
}

pub type Ratio {
  Ratio(width: Float, height: Float)
}

/// How box sizes are counted (`box-sizing`). `BorderBox` includes padding and border in width and
/// min-height, so an input with `min-height: 48px` and padding stays 48px.
pub type BoxSizing {
  BorderBox
  ContentBox
}

/// List markers (`list-style`). Only `NoMarker`, which removes the marker, is available.
pub type ListMarker {
  NoMarker
}

/// Text decoration (`text-decoration`).
pub type TextDecoration {
  NoDecoration
  Underline
}

/// Wrapping inside a line (`overflow-wrap`). `Anywhere` also breaks unbreakable words such as long
/// URLs at the line width (and affects min-content). `BreakWord` breaks but does not affect
/// min-content. `WrapNormal` is the default (break at word boundaries only).
pub type OverflowWrap {
  Anywhere
  BreakWord
  WrapNormal
}

/// Handling of overflowing content (`overflow-x`). `OverflowAuto` scrolls sideways only when the
/// content overflows (wide tables and code blocks inside the body width).
pub type Overflow {
  OverflowAuto
  OverflowHidden
  OverflowVisible
  OverflowScroll
}

/// White space and line breaks (`white-space`). `Pre` keeps blanks and breaks and never wraps (code blocks).
/// `PreWrap` keeps them and wraps at the line width. `PreLine` keeps breaks only. `NoWrap` never wraps.
pub type WhiteSpace {
  SpaceNormal
  Pre
  PreWrap
  PreLine
  NoWrap
}

/// Italic and oblique (`font-style`).
pub type FontSlant {
  Upright
  Italic
}

pub type Interaction {
  /// `:hover`. On touch devices it stays after a tap (the background remains).
  Hover
  /// `:focus`. Stays after a tap or click (the outline remains).
  Focus
  /// `:focus-visible`. Only when the browser sees keyboard focus (not after a tap or click).
  /// Put focus outlines here.
  FocusVisible
  /// `@media (hover: hover) { :hover }`. Only on devices that can hover (a mouse), so nothing sticks after a tap.
  HoverCapable
  Disabled
  /// The current location (`aria-current` other than `false`); for the selected navigation item.
  Current
  /// An ancestor interactive component is waiting for a send (`:state(waiting)`). Browsers without `:state()`
  /// use the `[data-yumemi-state~="waiting"]` mirror written by the runtime.
  Waiting
  /// The last send of an ancestor interactive component succeeded (`:state(ok)`).
  Succeeded
  /// The last send of an ancestor interactive component failed (`:state(error)`).
  Failed
  /// The last send of the named service from an ancestor interactive component succeeded (`:state(ok)` and
  /// `:state(sent-<service>)`). Use the generated `succeeded` of `gen/live/<service>` instead of a string,
  /// for example `css.State(publish.succeeded, [css.Hide])`.
  SentOk(service: String)
  /// Pages with a background image (inside the `data-yumemi-theme-image` that the framework sets on the body).
  ThemeImage
}

/// A colour. There is no raw string; the framework builds every CSS colour value.
pub type Paint {
  /// A `#rrggbb` literal. A malformed string becomes `unset`.
  Hex(String)
  /// `var(--<name>)`; the name is `[a-z0-9-]+`, otherwise `unset`.
  Token(String)
  /// A page colour (`--yumemi-theme-*`).
  Theme(ThemeSlot)
  /// `color-mix(in oklab, a p%, b)`. `percent` is 0 to 100; out-of-range values are clamped.
  Mix(a: Paint, b: Paint, percent: Int)
  Transparent
  CurrentColor
}

/// The three page colours: background, text and accent.
pub type ThemeSlot {
  ThemeBackground
  ThemeText
  ThemeAccent
}

/// Alignment inside a line (`text-align`).
pub type TextAlignment {
  TextStart
  TextCenter
  TextEnd
}

pub type Breakpoint {
  SP
  PC
  Tablet
}

pub type Style {
  Color(value: Paint)
  Background(value: Paint)
  Border(edge: BorderEdge, width: Length, style: BorderStyle, color: Paint)
  Outline(width: Length, offset: Length, color: Paint)
  Crop(fit: ObjectFit, ratio: Ratio)
  Sizing(box: BoxSizing)
  Marker(marker: ListMarker)
  Decoration(line: TextDecoration)
  Wrap(wrap: OverflowWrap)
  Space(property: SpaceProperty, value: Length)
  Text(
    family: FontFamily,
    size: Length,
    weight: FontWeight,
    line_height: Length,
  )
  Flow(flow: Flow)
  TextAlign(align: TextAlignment)
  /// Centres the box horizontally in its parent (`margin-left` and `margin-right` `auto`); combine with
  /// `MaxWidth`. Vertical margins are untouched.
  Center
  /// Handling of horizontal overflow (`overflow-x`).
  OverflowX(overflow: Overflow)
  /// White space and line breaks (`white-space`).
  Spaces(white_space: WhiteSpace)
  /// Italic and oblique (`font-style`).
  Slant(slant: FontSlant)
  /// Draws no box (`display: none`). Use it inside a state, for example `State(Succeeded, [Hide])`: the state
  /// selector raises specificity so it beats the same class's `Flow` (`flex` or `grid`). A bare `Hide` shares
  /// the rule with `Flow`, so the later declaration wins.
  Hide
  State(state: Interaction, styles: List(Style))
  Responsive(at: Breakpoint, styles: List(Style))
}

pub type Flow {
  Stack(gap: Length)
  Row(gap: Length, wrap: Bool)
  Grid(cols: Int, gap: Length)
  GridTracks(cols: List(track.Track), gap: Length)
  Scroller
}

pub type Pin {
  Top
  Bottom
  /// A bar that sticks to the bottom of the screen (`position: sticky; bottom: 0`). The safe area (the home
  /// bar of a phone) is kept as padding inside the bar (`padding-bottom: env(safe-area-inset-bottom, 0px)`), so
  /// the bar background reaches the edge while the content stays clear of the bar. `Bottom` floats at
  /// `bottom: env(safe-area-inset-bottom)`.
  BottomFlush
  NoPin
  Overlay
  /// An overlay anchored below or above an opened `el.opener` (CSS anchor positioning). In browsers without
  /// support it opens centred like `Overlay`. The backdrop is not darkened.
  AnchoredOverlay(side: OverlaySide, align: OverlayAlign)
}

/// Which side of the button an anchored overlay opens on.
pub type OverlaySide {
  Below
  Above
}

/// Horizontal alignment of an anchored overlay: `AlignStart` aligns with the start edge of the button,
/// `AlignEnd` with the end edge.
pub type OverlayAlign {
  AlignStart
  AlignEnd
}

pub type Img(blob, media) {
  Img(blob: blob, media: media)
}

/// A bundle of styles for an element, passed as the first argument of an element function, as in
/// `html.div(css.class(styles), ..)`. The framework derives the class name from the styles (equal styles, equal name).
pub opaque type Class {
  Class(styles: List(Style))
}

pub fn class(styles: List(Style)) -> Class {
  Class(styles)
}

@internal
pub fn class_styles(class: Class) -> List(Style) {
  class.styles
}
