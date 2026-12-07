"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import { cn, Tooltip, Separator, Avatar } from "@creator-hub/ui";
import { useAuthStore } from "@/store/auth.store";
import { useMobileNavStore } from "@/store/mobile-nav.store";
import { useI18n } from "@/i18n/i18n-provider";
import { LanguageSelector } from "@/components/i18n/language-selector";
import type { TranslationKey } from "@/i18n/translate";

/** Shared with the top bar's menu button (`aria-controls`). */
export const SIDEBAR_ID = "app-sidebar";

interface NavItem {
  labelKey: TranslationKey;
  href: string;
  icon: React.ReactNode;
  sectionKey?: TranslationKey;
}

const navItems: NavItem[] = [
  {
    labelKey: "nav.dashboard",
    href: "/dashboard",
    icon: <DashboardIcon />,
    sectionKey: "nav.sections.dashboard",
  },
  {
    labelKey: "nav.agents",
    href: "/agents",
    icon: <AgentIcon />,
    sectionKey: "nav.sections.workspace",
  },
  { labelKey: "nav.tools", href: "/tools", icon: <ToolIcon /> },
  {
    labelKey: "nav.planner",
    href: "/tools/content-planner",
    icon: <PlannerIcon />,
  },
  {
    labelKey: "nav.assistant",
    href: "/tools/voice-assistant",
    icon: <AssistantIcon />,
  },
  // Live games with the audience (first game: Live Roulette, §14j).
  { labelKey: "games.nav", href: "/games", icon: <GamesIcon /> },
  { labelKey: "nav.assets", href: "/assets", icon: <AssetIcon /> },
  { labelKey: "nav.history", href: "/history", icon: <HistoryIcon /> },
  {
    labelKey: "nav.communityBot",
    href: "/community-bot",
    icon: <CommunityBotIcon />,
    sectionKey: "nav.sections.community",
  },
  {
    labelKey: "nav.credits",
    href: "/credits",
    icon: <CreditIcon />,
    sectionKey: "nav.sections.account",
  },
  { labelKey: "nav.settings", href: "/settings", icon: <SettingsIcon /> },
  { labelKey: "nav.support", href: "/support", icon: <SupportIcon /> },
];

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { t } = useI18n();
  const mobileOpen = useMobileNavStore((s) => s.isOpen);
  const closeMobileNav = useMobileNavStore((s) => s.close);
  const asideRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Below `lg` the sidebar is a drawer: it closes after every navigation…
  useEffect(() => {
    closeMobileNav();
  }, [pathname, closeMobileNav]);

  // …always shows full labels (the icon-only mode is a desktop preference),
  // takes focus while open, and hands it back to the menu button on close.
  useEffect(() => {
    if (mobileOpen) {
      setCollapsed(false);
      closeButtonRef.current?.focus();
      return;
    }
    if (asideRef.current?.contains(document.activeElement)) {
      document
        .querySelector<HTMLElement>(`[aria-controls="${SIDEBAR_ID}"]`)
        ?.focus();
    }
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMobileNav();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, closeMobileNav]);

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  // Most specific match wins: on /tools/content-planner only "Planner" is
  // highlighted, not "Tools" as well.
  const activeHref = navItems
    .map((item) => item.href)
    .filter((href) => pathname === href || pathname.startsWith(href + "/"))
    .sort((a, b) => b.length - a.length)[0];

  const groupedItems = navItems.reduce(
    (acc, item) => {
      if (item.sectionKey) {
        acc.push({ section: t(item.sectionKey), items: [item] });
      } else {
        const lastGroup = acc[acc.length - 1];
        if (lastGroup && !lastGroup.section) {
          lastGroup.items.push(item);
        } else {
          acc.push({ section: "", items: [item] });
        }
      }
      return acc;
    },
    [] as { section: string; items: NavItem[] }[],
  );

  return (
    <aside
      ref={asideRef}
      id={SIDEBAR_ID}
      data-state={mobileOpen ? "open" : "closed"}
      className={cn(
        "flex flex-col h-dvh border-r border-border bg-surface",
        // Phones & portrait tablets: off-canvas drawer, closed by default.
        "fixed inset-y-0 left-0 z-[110] w-72 max-w-[85vw] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-[transform,visibility,width] duration-200 ease-out",
        // Visibility only transitions on close (it stays visible while
        // sliding out); on open it applies at once so focus can move in.
        mobileOpen
          ? "translate-x-0 visible transition-[transform,width] shadow-2xl shadow-black/40"
          : "-translate-x-full invisible",
        // Desktop (lg+): docked and collapsible, as before.
        "lg:sticky lg:top-0 lg:z-auto lg:max-w-none lg:translate-x-0 lg:visible lg:shadow-none lg:pt-0 lg:pb-0",
        collapsed ? "lg:w-16" : "lg:w-60",
      )}
    >
      {/* Logo */}
      <div className="flex h-14 items-center justify-between px-4 border-b border-border">
        {!collapsed && (
          <Link href="/dashboard" className="flex items-center gap-2">
            <img
              src="/isologo_white.png"
              alt={t("nav.logoAlt")}
              className="h-8 w-auto"
            />
          </Link>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={
            collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")
          }
          className="hidden lg:flex h-8 w-8 items-center justify-center rounded-md text-text-muted hover:text-text hover:bg-surface-elevated transition-colors"
        >
          {collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
        </button>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={closeMobileNav}
          aria-label={t("nav.closeMenu")}
          className="lg:hidden -mr-2 flex h-11 w-11 items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-elevated transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav
        aria-label={t("nav.mainNavigation")}
        className="flex-1 overflow-y-auto overscroll-contain px-2 py-3 space-y-1"
      >
        {groupedItems.map((group, gi) => (
          <div key={gi}>
            {group.section && (
              <div
                className={cn(
                  "text-[10px] font-semibold uppercase tracking-wider text-text-dim mb-2",
                  collapsed ? "px-2" : "px-3",
                )}
              >
                {collapsed ? "·" : group.section}
              </div>
            )}
            {group.items.map((item) => {
              const label = t(item.labelKey);
              const isActive = item.href === activeHref;
              const link = (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMobileNav}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 lg:min-h-0 items-center gap-3 rounded-lg px-3 py-2.5 lg:py-2 text-sm font-medium transition-all duration-150",
                    isActive
                      ? "bg-primary/10 text-primary border-l-2 border-primary -ml-px"
                      : "text-text-muted hover:text-text hover:bg-surface-elevated",
                  )}
                >
                  <span className="flex-shrink-0">{item.icon}</span>
                  {!collapsed && <span>{label}</span>}
                </Link>
              );

              return collapsed ? (
                <Tooltip key={item.href} content={label} side="right">
                  {link}
                </Tooltip>
              ) : (
                <div key={item.href}>{link}</div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="border-t border-border p-3 space-y-3">
        {/* Phones: the top bar has no room for it, so it lives here. */}
        <div className="sm:hidden">
          <LanguageSelector
            align="start"
            className="h-11 w-full justify-start text-sm"
          />
        </div>
        <div className="flex items-center gap-3">
          <Avatar
            name={user?.name || user?.email || t("nav.userFallback")}
            size="sm"
          />
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-text truncate">
                {user?.name || user?.email?.split("@")[0]}
              </p>
              <p className="text-xs text-text-dim truncate">{user?.email}</p>
            </div>
          )}
          {!collapsed && (
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-11 w-11 -mr-2 items-center justify-center rounded-lg text-text-dim hover:text-error transition-colors lg:mr-0 lg:h-auto lg:w-auto"
              title={t("nav.logout")}
              aria-label={t("nav.logout")}
            >
              <LogoutIcon />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

// Icons
function DashboardIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </svg>
  );
}

function AgentIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2" />
      <path d="M20 14h2" />
      <path d="M15 13v2" />
      <path d="M9 13v2" />
    </svg>
  );
}

function ToolIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

/** Robotina: a voice wave inside a circle. */
function AssistantIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8 10.5v3" />
      <path d="M10.7 8.5v7" />
      <path d="M13.3 9.5v5" />
      <path d="M16 11v2" />
    </svg>
  );
}

/** Games: a roulette wheel with its pointer. */
function GamesIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="13" r="8" />
      <circle cx="12" cy="13" r="1.5" />
      <path d="M12 5v6.5" />
      <path d="M12 14.5V21" />
      <path d="m5.1 9 5.6 3.2" />
      <path d="m13.3 13.8 5.6 3.2" />
      <path d="m5.1 17 5.6-3.2" />
      <path d="m13.3 12.2 5.6-3.2" />
      <path d="M10 2h4l-2 3z" />
    </svg>
  );
}

function PlannerIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4" />
      <path d="M8 2v4" />
      <path d="M3 10h18" />
      <path d="M8 14h.01" />
      <path d="M12 14h.01" />
      <path d="M16 14h.01" />
      <path d="M8 18h.01" />
      <path d="M12 18h.01" />
    </svg>
  );
}

function AssetIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </svg>
  );
}

function CreditIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

function CommunityBotIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Support chat: a life buoy. */
function SupportIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="4" />
      <path d="m4.93 4.93 4.24 4.24" />
      <path d="m14.83 9.17 4.24-4.24" />
      <path d="m14.83 14.83 4.24 4.24" />
      <path d="m9.17 14.83-4.24 4.24" />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" x2="9" y1="12" y2="12" />
    </svg>
  );
}
