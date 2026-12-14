"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Icon, cn } from "./ui";

export type NavBadges = Partial<Record<string, number>>;

const NAV: { group?: string; items: { href: string; label: string; icon: string; badge?: string }[] }[] = [
  { items: [
    { href: "/", label: "Overview", icon: "LayoutDashboard" },
    { href: "/jobs", label: "Jobs", icon: "BriefcaseBusiness", badge: "jobs" },
    { href: "/applications", label: "Applications", icon: "Send" },
    { href: "/inbox", label: "Inbox", icon: "Inbox", badge: "inbox" },
    { href: "/interviews", label: "Interviews", icon: "CalendarDays", badge: "interviews" },
    { href: "/tasks", label: "Tasks", icon: "ListTodo", badge: "tasks" },
  ] },
  { group: "Setup", items: [
    { href: "/searches", label: "Searches", icon: "Search" },
    { href: "/profile", label: "Profile", icon: "UserRound" },
    { href: "/settings", label: "Settings", icon: "Settings" },
    { href: "/blocklist", label: "Blocklist", icon: "Ban" },
  ] },
  { group: "History", items: [
    { href: "/log", label: "Log", icon: "ScrollText" },
    { href: "/privacy", label: "Your data", icon: "ShieldCheck" },
  ] },
];

function subscribeTheme(cb: () => void) {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => o.disconnect();
}

export function Sidebar({ badges, feed, user, mode }: { badges: NavBadges; feed: { left: number; limit: number } | null; user: { name: string; email: string }; mode: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // Close the mobile menu on navigation (state adjusted during render, no effect needed).
  const [openedAt, setOpenedAt] = useState(path);
  if (openedAt !== path) { setOpenedAt(path); setOpen(false); }
  // Theme lives on <html class="dark">: read it as an external store.
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.classList.contains("dark"), () => false);
  const toggle = () => {
    const d = !dark;
    document.documentElement.classList.toggle("dark", d);
    try { localStorage.setItem("theme", d ? "dark" : "light"); } catch {}
  };
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <>
      <button className="btn btn-ghost fixed left-3 top-3 z-40 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="Menu" /></button>
      {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn("fixed inset-y-0 left-0 z-50 flex w-56 flex-col border-r border-line bg-surface transition-transform lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <div className="flex items-center gap-2 px-4 py-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-on-accent"><Icon name="Crosshair" size={17} /></span>
          <div className="leading-tight">
            <div className="text-sm font-semibold">OpenSeeker</div>
            <div className="text-[11px] text-faint" title={mode === "Agent mode" ? "Your AI agent checks fit, tailors CVs and fills forms" : "The app checks fit, tailors CVs and fills forms by itself"}>{mode}</div>
          </div>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto px-2 pb-4">
          {NAV.map((g, i) => (
            <div key={i}>
              {g.group && <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-faint">{g.group}</div>}
              {g.items.map((it) => {
                const n = it.badge ? badges[it.badge] : undefined;
                return (
                  <Link key={it.href} href={it.href} aria-current={active(it.href) ? "page" : undefined}
                    className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] transition",
                      active(it.href) ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                    <Icon name={it.icon} size={16} />
                    <span className="flex-1">{it.label}</span>
                    {!!n && <span className="num rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-on-accent">{n}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        {feed && (
          <Link href="/settings#feed" className="block border-t border-line px-4 py-3 text-xs transition hover:bg-surface-2">
            <span className="flex items-baseline justify-between gap-2"><span className="text-muted">Feed jobs left</span><span className={cn("num font-semibold", !feed.left && "text-red-600")}>{feed.left.toLocaleString("en-US")}</span></span>
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (100 * feed.left) / Math.max(1, feed.limit))}%` }} /></span>
          </Link>
        )}
        <div className="flex items-center gap-2 border-t border-line px-3 py-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{user.name[0]?.toUpperCase()}</span>
          <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-xs">{user.name}</span><span className="block truncate text-[10px] text-faint">{user.email}</span></span>
          <button onClick={toggle} className="btn btn-ghost btn-sm" aria-label="Toggle dark mode"><Icon name={dark ? "Sun" : "Moon"} size={15} /></button>
        </div>
      </aside>
    </>
  );
}
