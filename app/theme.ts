import { createTheme, type Shadows } from "@mui/material/styles";

/**
 * Telos's one theme. Colors, corners, shadows, and each component's default
 * look live here, so pages only style layout. The palette is Tailwind's slate
 * grays with blue-600 as the accent, the same values the pages used inline.
 */

/** Tailwind's slate grays, also the theme's `grey` palette. */
export const slate = {
  50: "#f8fafc",
  100: "#f1f5f9",
  200: "#e2e8f0",
  300: "#cbd5e1",
  400: "#94a3b8",
  500: "#64748b",
  600: "#475569",
  700: "#334155",
  800: "#1e293b",
  900: "#0f172a",
} as const;

/** Accent and status colors, for the few places theme tokens can't reach (charts, SVG). */
export const colors = {
  primary: "#2563eb",
  primaryDark: "#1d4ed8",
  primaryTint: "#eff6ff",
  success: "#16a34a",
  error: "#dc2626",
  warning: "#d97706",
  info: "#0284c7",
} as const;

/** Height of the tab bar along the bottom on phones and tablets (below md). */
export const BOTTOM_NAV_HEIGHT = 50;

/**
 * iOS system colors, used below md only, so the Home Screen app looks native
 * while the desktop layout keeps the slate palette.
 */
export const ios = {
  background: "#f2f2f7",
  separator: "rgba(60, 60, 67, 0.18)",
  fill: "rgba(118, 118, 128, 0.12)",
  pressed: "#e5e5ea",
  secondaryLabel: "rgba(60, 60, 67, 0.6)",
  green: "#34c759",
  red: "#ff3b30",
  bar: "rgba(249, 249, 249, 0.94)",
  barBorder: "rgba(60, 60, 67, 0.29)",
} as const;

const FONT = "var(--font-manrope), sans-serif";
// San Francisco on iPhone; Manrope stays on desktop.
const IOS_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif';
const SHEET_RADIUS = 12;
const PHONE = "@media (max-width:599.95px)";
const BELOW_MD = "@media (max-width:899.95px)";
const POPUP_SHADOW = "0 12px 30px rgba(15, 23, 42, 0.12)";

// Soft, slate-tinted shadows in place of Material's heavier defaults.
function shadow(level: number): string {
  if (level === 0) return "none";
  const y = Math.max(1, Math.round(level / 2));
  const blur = level * 2 + 2;
  const alpha = Math.min(0.04 + level * 0.005, 0.14).toFixed(3);
  return `0 1px 2px rgba(15, 23, 42, 0.04), 0 ${y}px ${blur}px rgba(15, 23, 42, ${alpha})`;
}

// Phones: menus look like iOS context menus (frosted, rounded, no border).
const PHONE_MENU = {
  border: "none",
  borderRadius: 13,
  backgroundColor: "rgba(250, 250, 250, 0.94)",
  backdropFilter: "saturate(180%) blur(20px)",
  boxShadow: "0 10px 40px rgba(0, 0, 0, 0.18)",
} as const;

const shadows = Array.from({ length: 25 }, (_, level) => shadow(level)) as Shadows;

const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: colors.primary, dark: colors.primaryDark, contrastText: "#fff" },
    success: { main: colors.success },
    error: { main: colors.error },
    warning: { main: colors.warning },
    info: { main: colors.info },
    text: { primary: slate[900], secondary: slate[500], disabled: slate[400] },
    divider: slate[200],
    background: { default: slate[50], paper: "#fff" },
    grey: slate,
  },
  shadows,
  typography: {
    fontFamily: FONT,
    h4: { fontWeight: 700, letterSpacing: "-0.03em" },
    h5: { fontWeight: 700, letterSpacing: "-0.02em" },
    h6: { fontWeight: 700, letterSpacing: "-0.01em" },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        "*, *::before, *::after": { fontFamily: FONT, [BELOW_MD]: { fontFamily: IOS_FONT } },
        // Digits all the same width, so amounts line up in columns.
        body: {
          fontVariantNumeric: "tabular-nums",
          [BELOW_MD]: {
            backgroundColor: ios.background,
            WebkitTapHighlightColor: "transparent",
            // Keep iOS from enlarging text on rotate, and smooth the system font.
            WebkitTextSizeAdjust: "100%",
            WebkitFontSmoothing: "antialiased",
          },
        },
        // iOS has no ripples: rows and buttons dim or grey out while pressed instead.
        [BELOW_MD]: { ".MuiTouchRipple-root": { display: "none" } },
        "@keyframes telosSheetUp": {
          from: { transform: "translateY(100%)" },
          to: { transform: "translateY(0)" },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          borderRadius: 8,
          fontWeight: 600,
          [BELOW_MD]: { borderRadius: 10, minHeight: 40, fontSize: "0.9375rem", "&:active": { opacity: 0.6 } },
        },
        outlined: { boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)", [BELOW_MD]: { boxShadow: "none" } },
      },
    },
    MuiPaper: {
      styleOverrides: {
        rounded: { borderRadius: 12 },
      },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: {
        // Inset grouped look on phones: white groups on the grey page, no borders.
        root: { [BELOW_MD]: { "&.MuiPaper-outlined": { border: "none" }, borderRadius: SHEET_RADIUS, boxShadow: "none" } },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: { [BELOW_MD]: { borderColor: ios.separator } },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: { [BELOW_MD]: { minHeight: 44, "&:active": { backgroundColor: ios.pressed } } },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        // 44pt tap targets on phones (36 for small buttons), per Apple's guidelines.
        root: { [BELOW_MD]: { "&:active": { opacity: 0.5 } } },
        sizeMedium: { [BELOW_MD]: { minWidth: 44, minHeight: 44 } },
        sizeSmall: { [BELOW_MD]: { minWidth: 36, minHeight: 36 } },
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: { border: `1px solid ${slate[200]}`, boxShadow: POPUP_SHADOW, [BELOW_MD]: PHONE_MENU },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: { border: `1px solid ${slate[200]}`, boxShadow: POPUP_SHADOW, [BELOW_MD]: PHONE_MENU },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          fontSize: "0.875rem",
          minHeight: 36,
          [BELOW_MD]: { fontSize: "1rem", minHeight: 44, "&:active": { backgroundColor: ios.pressed } },
        },
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        paper: { border: `1px solid ${slate[200]}`, boxShadow: POPUP_SHADOW },
      },
    },
    MuiDialog: {
      styleOverrides: {
        // On phones, dialogs rise from the bottom as sheets.
        container: { [PHONE]: { alignItems: "flex-end" } },
        paper: {
          borderRadius: 16,
          [PHONE]: {
            margin: 0,
            width: "100%",
            maxWidth: "100%",
            maxHeight: "calc(100% - 32px)",
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            paddingBottom: "env(safe-area-inset-bottom)",
          },
          [BELOW_MD]: {
            backgroundColor: ios.background,
            borderTopLeftRadius: SHEET_RADIUS,
            borderTopRightRadius: SHEET_RADIUS,
            animation: "telosSheetUp 0.32s cubic-bezier(0.32, 0.72, 0, 1)",
            // The grabber at the top of an iOS sheet.
            "&::before": {
              content: '""',
              display: "block",
              flexShrink: 0,
              width: 36,
              height: 5,
              borderRadius: 3,
              margin: "6px auto 0",
              backgroundColor: "rgba(60, 60, 67, 0.3)",
            },
          },
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: {
          fontWeight: 700,
          fontSize: "1.125rem",
          letterSpacing: "-0.01em",
          [BELOW_MD]: { textAlign: "center", fontSize: "1.0625rem", fontWeight: 600, letterSpacing: 0, padding: "10px 16px 12px" },
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          padding: "8px 24px 20px",
          // Phones: full-width buttons side by side, like an iOS action row.
          [BELOW_MD]: {
            padding: "8px 16px 16px",
            "& > .MuiButton-root": { flex: 1, minHeight: 48, borderRadius: 12, fontSize: "1.0625rem" },
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: "#fff",
          [BELOW_MD]: { borderRadius: 10 },
          "&:hover:not(.Mui-focused):not(.Mui-error):not(.Mui-disabled) .MuiOutlinedInput-notchedOutline": {
            borderColor: slate[300],
          },
        },
        notchedOutline: { borderColor: slate[200], [BELOW_MD]: { borderColor: ios.separator } },
      },
    },
    // Tabs are segmented controls: a white pill track with a tinted selection.
    MuiTabs: {
      styleOverrides: {
        root: {
          minHeight: 40,
          backgroundColor: "#fff",
          borderRadius: 8,
          border: `1px solid ${slate[200]}`,
          padding: 4,
          width: "fit-content",
          maxWidth: "100%",
          [BELOW_MD]: { width: "100%", minHeight: 32, padding: 2, borderRadius: 9, border: "none", backgroundColor: ios.fill },
        },
        indicator: { display: "none" },
      },
    },
    MuiTab: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          minHeight: 32,
          minWidth: 0,
          padding: "0 14px",
          borderRadius: 6,
          fontWeight: 600,
          fontSize: "0.8rem",
          color: slate[500],
          "&.Mui-selected": { color: colors.primary, backgroundColor: colors.primaryTint },
          [BELOW_MD]: {
            flex: 1,
            minHeight: 28,
            padding: "0 10px",
            borderRadius: 7,
            fontSize: "0.8125rem",
            color: slate[900],
            "&.Mui-selected": {
              color: slate[900],
              backgroundColor: "#fff",
              boxShadow: "0 3px 8px rgba(0, 0, 0, 0.12), 0 3px 1px rgba(0, 0, 0, 0.04)",
            },
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 6, fontWeight: 600, [BELOW_MD]: { borderRadius: 999 } },
      },
    },
    // iOS switches on phones: 51 by 31, green when on.
    MuiSwitch: {
      styleOverrides: {
        root: { [BELOW_MD]: { width: 51, height: 31, padding: 0, margin: 6, overflow: "visible" } },
        switchBase: {
          [BELOW_MD]: {
            padding: 2,
            "&.Mui-checked": { transform: "translateX(20px)", color: "#fff" },
            "&.Mui-checked + .MuiSwitch-track": { backgroundColor: ios.green, opacity: 1 },
          },
        },
        thumb: {
          [BELOW_MD]: { width: 27, height: 27, boxShadow: "0 3px 8px rgba(0, 0, 0, 0.15), 0 1px 1px rgba(0, 0, 0, 0.16)" },
        },
        track: { [BELOW_MD]: { borderRadius: 16, backgroundColor: "#e9e9ea", opacity: 1 } },
      },
    },
    // 16px text in fields on phones, so iOS doesn't zoom in when one gets focus.
    MuiInputBase: {
      styleOverrides: {
        input: { [BELOW_MD]: { fontSize: 16 } },
      },
    },
    // A lighter dim behind sheets and menus, as on iOS.
    MuiBackdrop: {
      styleOverrides: {
        root: { [BELOW_MD]: { "&:not(.MuiBackdrop-invisible)": { backgroundColor: "rgba(0, 0, 0, 0.3)" } } },
      },
    },
    // Cards share one padding on phones, so every group lines up.
    MuiCardContent: {
      styleOverrides: {
        root: { [BELOW_MD]: { padding: 16, "&:last-child": { paddingBottom: 16 } } },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        // MUI 9 has no paperAnchorBottom slot, so the bottom sheet's paper is styled from the root.
        anchorBottom: {
          "& .MuiDrawer-paper": {
            borderTopLeftRadius: SHEET_RADIUS,
            borderTopRightRadius: SHEET_RADIUS,
            paddingBottom: "env(safe-area-inset-bottom)",
            // The iOS sheet curve: fast start, long soft landing.
            [BELOW_MD]: { transitionTimingFunction: "cubic-bezier(0.32, 0.72, 0, 1) !important" },
          },
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: { backgroundColor: slate[900], fontSize: "0.75rem", fontWeight: 500, borderRadius: 6, padding: "6px 10px" },
        arrow: { color: slate[900] },
        // Touch screens show tooltips on a long press, which iOS apps don't do.
        popper: { [BELOW_MD]: { display: "none" } },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 12, [BELOW_MD]: { border: "none" } },
      },
    },
    // Phones: a dark rounded toast above the tab bar.
    MuiSnackbarContent: {
      styleOverrides: {
        root: { [BELOW_MD]: { borderRadius: 14, backgroundColor: "rgba(30, 30, 30, 0.94)", backdropFilter: "blur(20px)", fontSize: "0.9375rem" } },
      },
    },
    MuiSnackbar: {
      defaultProps: { anchorOrigin: { vertical: "bottom", horizontal: "center" } },
      styleOverrides: {
        // Above the tab bar on phones and tablets.
        root: { [BELOW_MD]: { bottom: `calc(${BOTTOM_NAV_HEIGHT + 12}px + env(safe-area-inset-bottom))` } },
      },
    },
    // Phones show tables as plain lists, so the column headings go.
    MuiTableHead: { styleOverrides: { root: { [BELOW_MD]: { display: "none" } } } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: slate[100], [BELOW_MD]: { borderColor: ios.separator, paddingLeft: 16, paddingRight: 12 } },
        head: { color: slate[500], fontWeight: 600, fontSize: "0.75rem" },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: { borderRadius: 999, backgroundColor: slate[100], [BELOW_MD]: { height: 6, backgroundColor: ios.fill } },
        bar: { borderRadius: 999 },
      },
    },
    MuiSkeleton: {
      defaultProps: { animation: "wave" },
      styleOverrides: { root: { [BELOW_MD]: { backgroundColor: ios.fill } } },
    },
  },
});

export default theme;
