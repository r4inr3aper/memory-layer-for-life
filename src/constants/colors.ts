/**
 * Zoop - Centralized Design Tokens & Color Palette
 *
 * Apple's iOS system palette in both appearances: system blue as the tint, the grouped
 * background behind inset lists, labels in four strengths, hairline separators, and the
 * system colors for status. Light and dark have the same names, so a screen never decides
 * its own appearance: components read the palette for the scheme in force through
 * `usePalette()` and `makeStyles()` (`src/context/ThemeContext.tsx`), and the whole app
 * changes together.
 *
 * New UI uses the semantic tokens in the first block; the older names below them map onto
 * the same palette.
 */

export type ColorScheme = "light" | "dark";

const light = {
  // --- Semantic iOS tokens (use these in new UI) -------------------------------------
  // The app's tint: links, selected states, primary buttons.
  tint: "#007AFF",
  tintPressed: "#0062CC",
  // A tint wash behind tinted buttons and selected chips.
  tintFill: "#E5F1FF",

  // Backgrounds. Lists and settings sit on the grouped background, in white cells.
  systemBackground: "#FFFFFF",
  groupedBackground: "#F2F2F7",
  secondaryGroupedBackground: "#FFFFFF",
  // Menus and popovers, which float over everything.
  elevatedBackground: "#FFFFFF",
  // A cell while a finger is on it.
  cellPressed: "#E5E5EA",

  // Labels, strongest first.
  label: "#000000",
  secondaryLabel: "#6E6E73",
  tertiaryLabel: "#AEAEB2",
  quaternaryLabel: "#C7C7CC",
  placeholder: "#AEAEB2",

  // Fills for controls: segmented tracks, text fields, round buttons. Translucent, as in
  // iOS, so a control reads the same on white and on the grouped gray.
  fill: "rgba(120, 120, 128, 0.2)",
  secondaryFill: "rgba(120, 120, 128, 0.16)",
  tertiaryFill: "rgba(118, 118, 128, 0.12)",
  quaternaryFill: "rgba(116, 116, 128, 0.08)",

  // Hairlines between rows and under bars.
  separator: "#C6C6C8",
  separatorLight: "#E5E5EA",

  // System colors.
  systemBlue: "#007AFF",
  systemGreen: "#34C759",
  systemOrange: "#FF9500",
  systemRed: "#FF3B30",
  systemYellow: "#FFCC00",
  systemTeal: "#30B0C7",
  systemIndigo: "#5856D6",
  systemPurple: "#AF52DE",
  systemPink: "#FF2D55",
  systemGray: "#8E8E93",
  systemBrown: "#A2845E",
  systemMint: "#00C7BE",
  systemCyan: "#32ADE6",
  systemGray2: "#AEAEB2",
  systemGray3: "#C7C7CC",
  systemGray4: "#D1D1D6",
  systemGray5: "#E5E5EA",
  systemGray6: "#F2F2F7",

  // Floating bars: nearly opaque white, so content scrolling under them stays legible.
  barBackground: "rgba(255, 255, 255, 0.94)",
  // The dimming behind sheets and menus.
  scrim: "rgba(0, 0, 0, 0.32)",
  // The dark capsule of toasts.
  hud: "rgba(28, 28, 30, 0.94)",
  // The sliding thumb of a segmented control.
  segmentThumb: "#FFFFFF",

  // The chat: cards under replies, a card inside one, the user's bubble, the send button.
  chatCard: "#F2F2F7",
  chatCardRaised: "#FFFFFF",
  bubbleUser: "#16141F",
  bubbleUserText: "#FFFFFF",
  sendButton: "#16141F",
  sendGlyph: "#FFFFFF",

  // --- Established names, on the same palette ----------------------------------------
  // Brand Primary
  primary: "#007AFF",
  primaryDark: "#0062CC",
  primaryLight: "#409CFF",
  primaryGradientStart: "#409CFF",
  primaryGradientEnd: "#0062CC",
  primarySubtle: "#E5F1FF",
  primaryGlow: "rgba(0, 122, 255, 0.12)",
  primaryBorder: "#B3D7FF",

  // Neutral / Layout Colors
  white: "#FFFFFF",
  black: "#000000",
  background: "#FFFFFF",
  surface: "#F2F2F7",
  surfaceElevated: "#FFFFFF",
  surfaceMuted: "#EFEFF0",
  surfaceInput: "#EFEFF0",

  // Text Colors
  text: "#000000",
  textPrimary: "#000000",
  textSecondary: "#6E6E73",
  textMuted: "#8E8E93",
  textDisabled: "#C7C7CC",
  textWhite: "#FFFFFF",
  textLink: "#007AFF",

  // Border & Dividers
  border: "#E5E5EA",
  borderLight: "#F2F2F7",
  borderFocus: "#007AFF",
  divider: "#E5E5EA",

  // Status & Feedback
  success: "#34C759",
  successLight: "#E9F8ED",
  warning: "#FF9500",
  warningLight: "#FFF4E5",
  error: "#FF3B30",
  errorLight: "#FFECEB",
  info: "#32ADE6",
  infoLight: "#EAF6FC",

  // Tab & Chat UI specific tokens
  tabInactive: "#8E8E93",
  tabActive: "#007AFF",
  // The oval pill behind the selected tab's icon.
  tabActiveBg: "#E9E9EE",
  // Messages: the user's in the tint, the assistant's in iMessage gray.
  chatBubbleUser: "#007AFF",
  chatBubbleUserText: "#FFFFFF",
  chatBubbleAi: "#E9E9EB",
  chatBubbleAiBorder: "transparent",
  dateBadgeBg: "#F2F2F7",
  dateBadgeText: "#8E8E93",
  overlay: "rgba(0, 0, 0, 0.32)",
  statusBlue: "#007AFF",
  iconDark: "#1C1C1E",
  iconMuted: "#8E8E93",
  inputBg: "#FFFFFF",
  inputBarBg: "#FFFFFF",
  inputBorder: "#D1D1D6",
  inputBarBorder: "#E5E5EA",
  dockBg: "#FFFFFF",
  avatarPreviewBg: "#F2F2F7",
  avatarOptionBg: "#F2F2F7",
  avatarOptionSelectedBg: "#E5F1FF",
  avatarOptionSelectedBorder: "#007AFF",
  avatarAccentIndigo: "#5856D6",
  avatarAccentEmerald: "#34C759",
  avatarAccentAmber: "#FF9500",
  avatarAccentViolet: "#AF52DE",
  avatarAccentRose: "#FF2D55",

  // Settings cards: white cells on the grouped background.
  cardSurface: "#FFFFFF",
  cardBorder: "#E5E5EA",

  // Charts (one series, one hue; the axis text keeps 4.5:1 on white)
  chartBar: "#007AFF",
  chartBarSelected: "#0062CC",
  chartGrid: "#E5E5EA",
  chartAxisText: "#6E6E73",

  browserPreviewBg: "#ffffff",
  // Google Branding
  googleBlue: "#4285F4",
  googleRed: "#EA4335",
  googleYellow: "#FBBC05",
  googleGreen: "#34A853",
  googleBorder: "#DADCE0",
  googleBgHover: "#F8FAFD",
};

/** A palette: every token, in one appearance. */
export type Palette = { readonly [Token in keyof typeof light]: string };

const dark: Palette = {
  // --- Semantic iOS tokens -------------------------------------------------------------
  tint: "#0A84FF",
  tintPressed: "#409CFF",
  tintFill: "rgba(10, 132, 255, 0.2)",

  // Backgrounds: black behind lists, raised gray cells, a lighter gray for what floats.
  systemBackground: "#000000",
  groupedBackground: "#000000",
  secondaryGroupedBackground: "#1C1C1E",
  elevatedBackground: "#2C2C2E",
  cellPressed: "#2C2C2E",

  label: "#FFFFFF",
  secondaryLabel: "#98989F",
  tertiaryLabel: "#6C6C70",
  quaternaryLabel: "#48484A",
  placeholder: "#6C6C70",

  fill: "rgba(120, 120, 128, 0.36)",
  secondaryFill: "rgba(120, 120, 128, 0.32)",
  tertiaryFill: "rgba(118, 118, 128, 0.24)",
  quaternaryFill: "rgba(116, 116, 128, 0.18)",

  separator: "#38383A",
  separatorLight: "#2C2C2E",

  systemBlue: "#0A84FF",
  systemGreen: "#30D158",
  systemOrange: "#FF9F0A",
  systemRed: "#FF453A",
  systemYellow: "#FFD60A",
  systemTeal: "#40CBE0",
  systemIndigo: "#5E5CE6",
  systemPurple: "#BF5AF2",
  systemPink: "#FF375F",
  systemGray: "#8E8E93",
  systemBrown: "#AC8E68",
  systemMint: "#63E6E2",
  systemCyan: "#64D2FF",
  systemGray2: "#636366",
  systemGray3: "#48484A",
  systemGray4: "#3A3A3C",
  systemGray5: "#2C2C2E",
  systemGray6: "#1C1C1E",

  barBackground: "rgba(18, 18, 20, 0.94)",
  scrim: "rgba(0, 0, 0, 0.56)",
  hud: "rgba(58, 58, 60, 0.96)",
  segmentThumb: "#636366",

  chatCard: "#1C1C1E",
  chatCardRaised: "#2C2C2E",
  bubbleUser: "#2C2C2E",
  bubbleUserText: "#FFFFFF",
  sendButton: "#FFFFFF",
  sendGlyph: "#000000",

  // --- Established names -----------------------------------------------------------------
  primary: "#0A84FF",
  primaryDark: "#0062CC",
  primaryLight: "#409CFF",
  primaryGradientStart: "#409CFF",
  primaryGradientEnd: "#0062CC",
  primarySubtle: "rgba(10, 132, 255, 0.2)",
  primaryGlow: "rgba(10, 132, 255, 0.2)",
  primaryBorder: "#0A4A8F",

  white: "#FFFFFF",
  black: "#000000",
  background: "#000000",
  surface: "#000000",
  surfaceElevated: "#1C1C1E",
  surfaceMuted: "#2C2C2E",
  surfaceInput: "#1C1C1E",

  text: "#FFFFFF",
  textPrimary: "#FFFFFF",
  textSecondary: "#98989F",
  textMuted: "#8E8E93",
  textDisabled: "#48484A",
  textWhite: "#FFFFFF",
  textLink: "#0A84FF",

  border: "#38383A",
  borderLight: "#2C2C2E",
  borderFocus: "#0A84FF",
  divider: "#38383A",

  success: "#30D158",
  successLight: "rgba(48, 209, 88, 0.18)",
  warning: "#FF9F0A",
  warningLight: "rgba(255, 159, 10, 0.18)",
  error: "#FF453A",
  errorLight: "rgba(255, 69, 58, 0.18)",
  info: "#64D2FF",
  infoLight: "rgba(100, 210, 255, 0.16)",

  tabInactive: "#8E8E93",
  tabActive: "#0A84FF",
  tabActiveBg: "#2C2C2E",
  chatBubbleUser: "#0A84FF",
  chatBubbleUserText: "#FFFFFF",
  chatBubbleAi: "#262628",
  chatBubbleAiBorder: "transparent",
  dateBadgeBg: "#1C1C1E",
  dateBadgeText: "#8E8E93",
  overlay: "rgba(0, 0, 0, 0.56)",
  statusBlue: "#0A84FF",
  iconDark: "#F2F2F7",
  iconMuted: "#8E8E93",
  inputBg: "#1C1C1E",
  inputBarBg: "#000000",
  inputBorder: "#38383A",
  inputBarBorder: "#2C2C2E",
  dockBg: "#000000",
  avatarPreviewBg: "#1C1C1E",
  avatarOptionBg: "#1C1C1E",
  avatarOptionSelectedBg: "rgba(10, 132, 255, 0.2)",
  avatarOptionSelectedBorder: "#0A84FF",
  avatarAccentIndigo: "#5E5CE6",
  avatarAccentEmerald: "#30D158",
  avatarAccentAmber: "#FF9F0A",
  avatarAccentViolet: "#BF5AF2",
  avatarAccentRose: "#FF375F",

  cardSurface: "#1C1C1E",
  cardBorder: "#38383A",

  chartBar: "#0A84FF",
  chartBarSelected: "#409CFF",
  chartGrid: "#38383A",
  chartAxisText: "#98989F",

  browserPreviewBg: "#1C1C1E",
  googleBlue: "#4285F4",
  googleRed: "#EA4335",
  googleYellow: "#FBBC05",
  googleGreen: "#34A853",
  googleBorder: "#5F6368",
  googleBgHover: "#2A2B2E",
};

export const Palettes: Readonly<Record<ColorScheme, Palette>> = { light, dark };

/**
 * The system hues, the same in both appearances: for coloured icon tiles with a white glyph,
 * which read on either background, and for modules outside React that pick one.
 */
export const Hues = {
  blue: light.systemBlue,
  green: light.systemGreen,
  orange: light.systemOrange,
  red: light.systemRed,
  yellow: light.systemYellow,
  teal: light.systemTeal,
  indigo: light.systemIndigo,
  purple: light.systemPurple,
  pink: light.systemPink,
  gray: light.systemGray,
  brown: light.systemBrown,
  mint: light.systemMint,
  cyan: light.systemCyan,
} as const;

/**
 * Today and Moves are the app's two full-colour screens: flat, saturated tiles with big type.
 * Everywhere else keeps the iOS palette above. Each tile pairs a surface with the text that
 * reads on it, so a tile can never end up with an unreadable label. The saturated tiles are
 * the same in both appearances; the neutral ones (`paper`, `mono`, `ink`) follow it, through
 * `useTiles()`.
 */
export const Tile = {
  marigold: { surface: "#FFB400", on: "#15131F" },
  rani: { surface: "#DE0F6E", on: "#FFFFFF" },
  peacock: { surface: "#006D77", on: "#FFFFFF" },
  parrot: { surface: "#16B56F", on: "#15131F" },
  indigo: { surface: "#3A2BD4", on: "#FFFFFF" },
  chilli: { surface: "#F4502F", on: "#15131F" },
  sky: { surface: "#5CC8FF", on: "#15131F" },
  lilac: { surface: "#C9B9FF", on: "#15131F" },
  mint: { surface: "#B6F2CF", on: "#15131F" },
  peach: { surface: "#FFC7A3", on: "#15131F" },
  ink: { surface: "#16141F", on: "#FFFFFF" },
  paper: { surface: "#FFFFFF", on: "#15131F" },
  // A quest not done yet: colour is earned.
  mono: { surface: "#DEDDE6", on: "#55525F" },
} as const;

export type TileColor = keyof typeof Tile;
export type TileTheme = { readonly surface: string; readonly on: string };

/** The neutral tiles in the dark: raised grays, and an ink that still lifts off black. */
const DARK_TILES: Partial<Record<TileColor, TileTheme>> = {
  ink: { surface: "#2B2735", on: "#FFFFFF" },
  paper: { surface: "#1C1C1E", on: "#F4F2FA" },
  mono: { surface: "#2C2C2E", on: "#A9A5BA" },
};

export const TilePalettes: Readonly<Record<ColorScheme, Readonly<Record<TileColor, TileTheme>>>> = {
  light: Tile,
  dark: { ...Tile, ...DARK_TILES },
};

/** Whether text in `ink` is dark, so a wash on its tile has to be dark too. */
export function isDarkInk(ink: string): boolean {
  return ink === Tile.paper.on || ink === Tile.marigold.on || ink === Tile.mono.on;
}

/**
 * The screens that are dark whatever the appearance, because they are about stopping:
 * Pause and Rehearse.
 */
export const Night = {
  background: "#0E0C15",
  surface: "#231F30",
  label: "#F4F2FA",
  secondaryLabel: "#A9A5BA",
  bar: "#16141F",
} as const;

/** Soft washes on a tile: a chip, a track, a ring, in the colour of the tile's text. */
export const TileWash = {
  onDark: "rgba(255, 255, 255, 0.24)",
  onLight: "rgba(21, 19, 31, 0.12)",
} as const;
