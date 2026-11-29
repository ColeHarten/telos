"use client";

import { auth } from "@/lib/firebaseClient";
import AccountBalanceIcon from "@mui/icons-material/AccountBalance";
import AccountBalanceOutlinedIcon from "@mui/icons-material/AccountBalanceOutlined";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import CategoryOutlinedIcon from "@mui/icons-material/CategoryOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import DashboardIcon from "@mui/icons-material/Dashboard";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import PieChartIcon from "@mui/icons-material/PieChart";
import PieChartOutlineOutlinedIcon from "@mui/icons-material/PieChartOutlineOutlined";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import SyncStatusChip from "@/components/SyncStatusChip";
import TelosLogo from "@/components/telos-logo";
import { TransactionsProvider, useTransactionsStore } from "@/components/TransactionsProvider";
import useAutoSync from "@/lib/hooks/useAutoSync";
import type { PlaidConnection } from "@/lib/types/types";
import {
  Avatar,
  Badge,
  Box,
  ButtonBase,
  CircularProgress,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListSubheader,
  Menu,
  MenuItem,
  Typography,
} from "@mui/material";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BOTTOM_NAV_HEIGHT, ios } from "../theme";

const SIDEBAR_WIDTH = 240;

type NavItem = {
  label: string;
  href: string;
  icon: typeof DashboardOutlinedIcon;
  /** The filled icon the phone tab bar shows for the current page. */
  activeIcon?: typeof DashboardOutlinedIcon;
};

// The pages you use most, in the sidebar and the phone tab bar.
const MAIN_NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: DashboardOutlinedIcon, activeIcon: DashboardIcon },
  { label: "Transactions", href: "/transactions", icon: ReceiptLongOutlinedIcon, activeIcon: ReceiptLongIcon },
  { label: "Budgets", href: "/budgets", icon: PieChartOutlineOutlinedIcon, activeIcon: PieChartIcon },
  { label: "Accounts", href: "/accounts", icon: AccountBalanceOutlinedIcon, activeIcon: AccountBalanceIcon },
];

// Set up once, then visited now and then. On phones they're under More.
const SETUP_NAV: NavItem[] = [
  { label: "Categories", href: "/categories", icon: CategoryOutlinedIcon },
  { label: "Rules", href: "/rules", icon: BoltOutlinedIcon },
  { label: "Settings", href: "/settings", icon: SettingsOutlinedIcon },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The current page's name, for the small title in the phone nav bar. */
function pageTitle(pathname: string): string {
  return [...MAIN_NAV, ...SETUP_NAV].find((item) => isActive(pathname, item.href))?.label ?? "Telos";
}

/** True once the page has scrolled past its large title (phones). */
function useScrolledPastTitle(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return scrolled;
}

export default function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [user, setUser] = useState<User | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  // The sheet with Categories, Rules, Settings, and Sign out on phones and tablets, opened from More.
  const [moreOpen, setMoreOpen] = useState(false);
  const scrolled = useScrolledPastTitle();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setIsCheckingAuth(false);

      if (!nextUser) {
        router.push("/login");
      }
    });

    return () => unsubscribe();
  }, [router]);

  // Keeps bank data fresh while Telos is open (see useAutoSync), and reports each bank's status.
  const connections = useAutoSync(user?.uid ?? null);

  if (isCheckingAuth) {
    return (
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "100vh",
          bgcolor: "background.default",
        }}
      >
        <CircularProgress size={32} />
      </Box>
    );
  }

  if (!user) {
    return null;
  }

  async function handleSignOut() {
    await signOut(auth);
    router.push("/login");
  }

  const sidebar = (
    <Sidebar
      user={user}
      pathname={pathname}
      connections={connections}
      onNavigate={() => setMoreOpen(false)}
      onSignOut={() => void handleSignOut()}
    />
  );

  // The provider wraps the menus too, for the Needs review count.
  return (
    <TransactionsProvider uid={user.uid}>
      <Box sx={{ minHeight: "100vh", bgcolor: { xs: ios.background, md: "background.default" } }}>
        {/* From md up: a fixed sidebar. */}
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: "none", md: "block" },
            "& .MuiDrawer-paper": {
              width: SIDEBAR_WIDTH,
              boxSizing: "border-box",
              borderRight: "1px solid",
              borderColor: "divider",
              bgcolor: "background.paper",
            },
          }}
        >
          {sidebar}
        </Drawer>

        {/* Below md: More opens a sheet from the bottom, like an iOS action sheet. */}
        <MoreSheet
          open={moreOpen}
          user={user}
          pathname={pathname}
          connections={connections}
          onClose={() => setMoreOpen(false)}
          onSignOut={() => void handleSignOut()}
        />

        {/* Below md: an iOS nav bar. The page's large title scrolls under it and its name appears here. */}
        <Box
          component="header"
          sx={{
            display: { xs: "flex", md: "none" },
            position: "sticky",
            top: 0,
            zIndex: (theme) => theme.zIndex.appBar,
            alignItems: "center",
            px: 2,
            pt: "env(safe-area-inset-top)",
            height: "calc(44px + env(safe-area-inset-top))",
            bgcolor: scrolled ? ios.bar : ios.background,
            backdropFilter: scrolled ? "saturate(180%) blur(20px)" : "none",
            borderBottom: "0.5px solid",
            borderColor: scrolled ? ios.barBorder : "transparent",
            transition: "background-color 0.2s ease, border-color 0.2s ease",
          }}
        >
          <Typography
            component="span"
            sx={{
              position: "absolute",
              left: 0,
              right: 0,
              textAlign: "center",
              fontSize: "1.0625rem",
              fontWeight: 600,
              opacity: scrolled ? 1 : 0,
              transition: "opacity 0.2s ease",
              pointerEvents: "none",
            }}
          >
            {pageTitle(pathname)}
          </Typography>
          <Box sx={{ ml: "auto", position: "relative" }}>
            <SyncStatusChip connections={connections} />
          </Box>
        </Box>

        {/* Every page gets the same padding and width from here. */}
        <Box
          component="main"
          sx={{
            ml: { xs: 0, md: `${SIDEBAR_WIDTH}px` },
            px: { xs: 2, sm: 3, md: 4 },
            pt: { xs: 0.5, md: 4 },
            pb: { xs: `calc(${BOTTOM_NAV_HEIGHT + 24}px + env(safe-area-inset-bottom))`, md: 6 },
          }}
        >
          <Box sx={{ maxWidth: 1200, mx: "auto" }}>{children}</Box>
        </Box>

        <PhoneTabBar pathname={pathname} onMore={() => setMoreOpen(true)} />
      </Box>
    </TransactionsProvider>
  );
}

function Wordmark({ compact, onNavigate }: { compact?: boolean; onNavigate: () => void }) {
  return (
    <ButtonBase
      component={Link}
      href="/dashboard"
      onClick={onNavigate}
      aria-label="Telos home"
      sx={{ display: "flex", alignItems: "center", gap: 1, borderRadius: 2, px: 0.5, py: 0.5 }}
    >
      <TelosLogo size={compact ? 22 : 26} />
      <Typography
        component="span"
        sx={{
          fontWeight: 800,
          fontSize: compact ? "1.125rem" : "1.35rem",
          letterSpacing: "-0.04em",
          lineHeight: 1,
          color: "text.primary",
        }}
      >
        Telos
      </Typography>
    </ButtonBase>
  );
}

function Sidebar({
  user,
  pathname,
  connections,
  onNavigate,
  onSignOut,
}: {
  user: User;
  pathname: string;
  connections: PlaidConnection[];
  onNavigate: () => void;
  onSignOut: () => void;
}) {
  const router = useRouter();
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const name = user.displayName ?? user.email ?? "Your account";

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", px: 1.5, pt: 2, pb: 1.5 }}>
      <Box sx={{ px: 0.75, mb: 2.5 }}>
        <Wordmark onNavigate={onNavigate} />
      </Box>

      <List disablePadding>
        {MAIN_NAV.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} onClick={onNavigate} />
        ))}
      </List>

      <List
        disablePadding
        sx={{ mt: 2.5 }}
        subheader={
          <ListSubheader
            disableSticky
            sx={{ bgcolor: "transparent", px: 1.25, lineHeight: "28px", fontSize: "0.75rem", fontWeight: 600, color: "text.disabled" }}
          >
            Setup
          </ListSubheader>
        }
      >
        {SETUP_NAV.map((item) => (
          <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} onClick={onNavigate} />
        ))}
      </List>

      <Box sx={{ mt: "auto", pt: 2, display: "flex", flexDirection: "column", gap: 1 }}>
        <Box sx={{ px: 0.75, "&:empty": { display: "none" } }}>
          <SyncStatusChip connections={connections} />
        </Box>

        <ButtonBase
          onClick={(event) => setMenuAnchor(event.currentTarget)}
          aria-label="Account menu"
          aria-haspopup="menu"
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.25,
            width: "100%",
            p: 1,
            borderRadius: 2,
            textAlign: "left",
            "&:hover": { bgcolor: "grey.100" },
          }}
        >
          <Avatar src={user.photoURL ?? undefined} alt={name} sx={{ width: 32, height: 32 }} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" noWrap sx={{ fontWeight: 600, color: "text.primary" }}>
              {name}
            </Typography>
            {user.displayName && user.email && (
              <Typography variant="caption" noWrap sx={{ display: "block", color: "text.secondary" }}>
                {user.email}
              </Typography>
            )}
          </Box>
          <ExpandMoreRoundedIcon fontSize="small" sx={{ color: "text.disabled" }} />
        </ButtonBase>

        <Menu
          anchorEl={menuAnchor}
          open={menuAnchor !== null}
          onClose={() => setMenuAnchor(null)}
          anchorOrigin={{ vertical: "top", horizontal: "left" }}
          transformOrigin={{ vertical: "bottom", horizontal: "left" }}
          slotProps={{ paper: { sx: { minWidth: 208, mb: 1 } } }}
        >
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              onNavigate();
              router.push("/settings");
            }}
          >
            <ListItemIcon>
              <SettingsOutlinedIcon fontSize="small" />
            </ListItemIcon>
            Settings
          </MenuItem>
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              onSignOut();
            }}
          >
            <ListItemIcon>
              <LogoutRoundedIcon fontSize="small" />
            </ListItemIcon>
            Sign out
          </MenuItem>
        </Menu>
      </Box>
    </Box>
  );
}

function NavLink({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) {
  return (
    <ListItemButton
      component={Link}
      href={item.href}
      onClick={onClick}
      selected={active}
      sx={{
        borderRadius: 2,
        mb: 0.25,
        minHeight: 38,
        px: 1.25,
        gap: 1.25,
        color: "text.secondary",
        transition: "background-color 0.15s ease, color 0.15s ease",
        "&:hover": { bgcolor: "grey.100", color: "text.primary" },
        "&.Mui-selected": { bgcolor: "#eff6ff", color: "primary.main" },
        "&.Mui-selected:hover": { bgcolor: "#dbeafe" },
      }}
    >
      <ListItemIcon sx={{ minWidth: 0, color: "inherit" }}>
        <item.icon fontSize="small" />
      </ListItemIcon>
      <Typography variant="body2" sx={{ flex: 1, fontWeight: active ? 700 : 500 }}>
        {item.label}
      </Typography>
      {item.href === "/transactions" && <NeedsReviewCount />}
    </ListItemButton>
  );
}

/** How many transactions wait in Needs review, beside Transactions in the sidebar. */
function NeedsReviewCount() {
  const { needsReviewCount } = useTransactionsStore();
  if (needsReviewCount === 0) return null;
  return (
    <Box
      component="span"
      aria-label={`${needsReviewCount} transactions need review`}
      sx={{
        minWidth: 22,
        height: 20,
        px: 0.75,
        borderRadius: 999,
        bgcolor: "primary.main",
        color: "common.white",
        fontSize: "0.7rem",
        fontWeight: 700,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {needsReviewCount > 999 ? "999+" : needsReviewCount}
    </Box>
  );
}

/** Below md: an iOS tab bar with the main pages, plus More for the rest. */
function PhoneTabBar({ pathname, onMore }: { pathname: string; onMore: () => void }) {
  const { needsReviewCount } = useTransactionsStore();

  // The same count on the Home Screen icon. iOS shows it once notifications are
  // allowed (turning on Budget alerts asks); elsewhere this does nothing.
  useEffect(() => {
    if (!("setAppBadge" in navigator)) return;
    const update = needsReviewCount > 0 ? navigator.setAppBadge(needsReviewCount) : navigator.clearAppBadge();
    update.catch(() => undefined);
  }, [needsReviewCount]);

  return (
    <Box
      component="nav"
      aria-label="Main"
      sx={{
        display: { xs: "flex", md: "none" },
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: (theme) => theme.zIndex.appBar,
        height: `calc(${BOTTOM_NAV_HEIGHT}px + env(safe-area-inset-bottom))`,
        pb: "env(safe-area-inset-bottom)",
        bgcolor: ios.bar,
        backdropFilter: "saturate(180%) blur(20px)",
        borderTop: "0.5px solid",
        borderColor: ios.barBorder,
      }}
    >
      {MAIN_NAV.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = active && item.activeIcon ? item.activeIcon : item.icon;
        const icon = <Icon sx={{ fontSize: 26 }} />;
        return (
          <TabBarItem key={item.href} label={item.label} active={active} href={item.href}>
            {item.href === "/transactions" && needsReviewCount > 0 ? (
              <Badge
                badgeContent={needsReviewCount}
                max={99}
                aria-label={`${needsReviewCount} transactions need review`}
                sx={{
                  "& .MuiBadge-badge": {
                    bgcolor: ios.red,
                    color: "common.white",
                    fontSize: 11,
                    fontWeight: 600,
                    height: 18,
                    minWidth: 18,
                    px: 0.5,
                    borderRadius: 9,
                    top: 3,
                    right: 2,
                  },
                }}
              >
                {icon}
              </Badge>
            ) : (
              icon
            )}
          </TabBarItem>
        );
      })}
      <TabBarItem label="More" active={SETUP_NAV.some((item) => isActive(pathname, item.href))} onClick={onMore}>
        <MoreHorizRoundedIcon sx={{ fontSize: 26 }} />
      </TabBarItem>
    </Box>
  );
}

function TabBarItem({
  label,
  active,
  href,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  href?: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const linkProps = href ? { component: Link, href } : { onClick };
  return (
    <ButtonBase
      {...linkProps}
      aria-current={active ? "page" : undefined}
      sx={{
        flex: 1,
        flexDirection: "column",
        justifyContent: "center",
        gap: 0.25,
        pt: 0.5,
        color: active ? "primary.main" : "rgba(60, 60, 67, 0.6)",
      }}
    >
      {children}
      <Typography component="span" sx={{ fontSize: "0.625rem", fontWeight: 500, lineHeight: 1, letterSpacing: "0.01em" }}>
        {label}
      </Typography>
    </ButtonBase>
  );
}

/** Below md: Categories, Rules, Settings, bank status, and Sign out in a sheet from the bottom. */
function MoreSheet({
  open,
  user,
  pathname,
  connections,
  onClose,
  onSignOut,
}: {
  open: boolean;
  user: User;
  pathname: string;
  connections: PlaidConnection[];
  onClose: () => void;
  onSignOut: () => void;
}) {
  const name = user.displayName ?? user.email ?? "Your account";
  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      sx={{ display: { xs: "block", md: "none" } }}
      slotProps={{ paper: { sx: { bgcolor: ios.background, px: 2, pb: "calc(16px + env(safe-area-inset-bottom))" } } }}
    >
      <Box sx={{ width: 36, height: 5, borderRadius: 3, bgcolor: "rgba(60, 60, 67, 0.3)", mx: "auto", mt: 0.75, mb: 2 }} />

      <InsetGroup>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 1.5 }}>
          <Avatar src={user.photoURL ?? undefined} alt={name} sx={{ width: 44, height: 44 }} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography noWrap sx={{ fontWeight: 600 }}>
              {name}
            </Typography>
            {user.displayName && user.email && (
              <Typography variant="body2" noWrap sx={{ color: ios.secondaryLabel }}>
                {user.email}
              </Typography>
            )}
          </Box>
        </Box>
      </InsetGroup>

      <InsetGroup>
        {SETUP_NAV.map((item, index) => (
          <ListItemButton
            key={item.href}
            component={Link}
            href={item.href}
            onClick={onClose}
            selected={isActive(pathname, item.href)}
            sx={{
              gap: 1.5,
              px: 2,
              minHeight: 48,
              "&.Mui-selected": { bgcolor: "transparent" },
              // Hairline between rows, inset to the text like iOS.
              ...(index > 0 && {
                "&::before": {
                  content: '""',
                  position: "absolute",
                  top: 0,
                  left: 52,
                  right: 0,
                  borderTop: "0.5px solid",
                  borderColor: ios.separator,
                },
              }),
            }}
          >
            <ListItemIcon sx={{ minWidth: 0, color: "primary.main" }}>
              <item.icon />
            </ListItemIcon>
            <Typography sx={{ flex: 1, fontSize: "1.0625rem" }}>{item.label}</Typography>
            <ChevronRightRoundedIcon sx={{ color: "rgba(60, 60, 67, 0.3)" }} />
          </ListItemButton>
        ))}
      </InsetGroup>

      <Box sx={{ display: "flex", justifyContent: "center", mb: 2, "&:empty": { display: "none" } }}>
        <SyncStatusChip connections={connections} />
      </Box>

      <InsetGroup>
        <ListItemButton
          onClick={() => {
            onClose();
            onSignOut();
          }}
          sx={{ justifyContent: "center", minHeight: 48, color: ios.red, fontSize: "1.0625rem" }}
        >
          Sign out
        </ListItemButton>
      </InsetGroup>
    </Drawer>
  );
}

/** A white rounded group on the grey background, like an iOS inset grouped list section. */
function InsetGroup({ children }: { children: React.ReactNode }) {
  return <Box sx={{ bgcolor: "background.paper", borderRadius: "12px", overflow: "hidden", mb: 2 }}>{children}</Box>;
}
