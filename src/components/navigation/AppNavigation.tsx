import "./TabletNavigation.css";
import { APP_SLOGAN, APP_VERSION } from "../../brand";
import { getDisplayName, getInitials } from "../../domain/profile";
import type { PageId, User } from "../../domain/types";
import { Icon, type IconName } from "../Icon";

export type MainNavItem = { id: PageId; label: string; icon: IconName };

export const mainNavItems: MainNavItem[] = [
  { id: "dashboard", label: "Heute", icon: "home" },
  { id: "plan", label: "Kalender", icon: "calendar" },
  { id: "training", label: "Training", icon: "training" },
  { id: "communication", label: "Team", icon: "message" },
  { id: "analysis", label: "Analyse", icon: "chart" },
  { id: "competitions", label: "Wettkampf", icon: "trophy" },
  { id: "academy", label: "Akademie", icon: "target" },
  { id: "equipment", label: "Material", icon: "boat" },
  { id: "club", label: "Verein", icon: "club" },
  { id: "more", label: "Mehr", icon: "more" },
];

const roleLabelMap: Record<string, string> = {
  athlete: "Sportler",
  coach: "Trainer",
  clubAdmin: "ClubAdmin",
  teamAdmin: "TeamAdmin",
  admin: "Admin",
};

const readablePageLabels: Partial<Record<PageId, string>> = {
  dashboard: "Heute-Übersicht",
  plan: "Kalender",
  training: "Training-Bereich",
  analysis: "Analyse-Bereich",
  communication: "Team-Bereich",
  competitions: "Wettkampf",
  academy: "Akademie",
  equipment: "Material",
  club: "Verein",
  more: "Mehr-Bereich",
};

const bottomNavAriaLabel = (pageId: PageId): string => {
  const label = readablePageLabels[pageId];
  if (label) return `${label} öffnen`;
  if (pageId === "dashboard") return "Zur Heute-Übersicht wechseln";
  if (pageId === "training") return "Training-Bereich öffnen";
  if (pageId === "analysis") return "Analyse-Bereich öffnen";
  if (pageId === "communication") return "Team-Bereich öffnen";
  return "Mehr-Bereich öffnen";
};

export function DesktopSideNavigation({
  appName,
  appSlogan = APP_SLOGAN,
  appVersion = APP_VERSION,
  activePage,
  user,
  items = mainNavItems,
  onNavigate,
}: {
  appName: string;
  appSlogan?: string;
  appVersion?: string;
  activePage: PageId;
  user: User;
  items?: MainNavItem[];
  onNavigate: (page: PageId) => void;
}) {
  return (
    <aside className="desktop-side-nav app-sidebar" aria-label="Desktop-Navigation" data-testid="app-sidebar">
      <div className="desktop-brand">
        <img className="desktop-brand-logo" src="/icons/paddlio-icon-192.png" alt="" aria-hidden="true" />
        <div>
          <strong>{appName}</strong>
          <small>{appSlogan}</small>
        </div>
      </div>
      <div className="desktop-user-card">
        <span aria-hidden="true">{getInitials(user.profile)}</span>
        <div>
          <strong>{getDisplayName(user.profile)}</strong>
          <small>{roleLabelMap[user.role] ?? user.role} · Version {appVersion}</small>
        </div>
      </div>
      <nav className="desktop-nav-list" aria-label="Hauptnavigation Desktop">
        {items.map((item) => (
          <button
            className={activePage === item.id ? "desktop-nav-item active" : "desktop-nav-item"}
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={activePage === item.id ? "page" : undefined}
            data-testid={`nav-${item.id}`}
          >
            <span className="desktop-nav-icon" aria-hidden="true">
              <Icon name={item.icon} />
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </aside>
  );
}

export function BottomNavigation({
  activePage,
  visible,
  items = mainNavItems,
  onNavigate,
}: {
  activePage: PageId;
  visible: boolean;
  items?: MainNavItem[];
  onNavigate: (page: PageId) => void;
}) {
  return (
    <nav
      className={`bottom-nav bottom-navigation ${visible ? "is-visible" : "is-idle-hidden"}`}
      aria-label="Hauptnavigation"
      data-testid="bottom-navigation"
    >
      {items.map((item) => (
        <button
          className={activePage === item.id ? "nav-item active" : "nav-item"}
          key={item.id}
          type="button"
          onClick={() => onNavigate(item.id)}
          aria-current={activePage === item.id ? "page" : undefined}
          aria-label={bottomNavAriaLabel(item.id)}
          data-testid={`nav-${item.id}`}
        >
          <span className="nav-icon" aria-hidden="true">
            <Icon name={item.icon} />
          </span>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
