import * as Lucide from "lucide-react";
import { icons, type LucideProps } from "lucide-react";
import Link from "next/link";
import { clsx } from "clsx";
import { byValue, type Opt, type Tone } from "@/lib/constants";

export const cn = clsx;

export function Icon({ name, ...p }: { name: string } & LucideProps) {
  // `icons` only has canonical names; aliases (Building2, XCircle, Filter...) live on the module itself.
  const C = (icons[name as keyof typeof icons] ?? (Lucide as unknown as Record<string, typeof icons.Circle>)[name]) ?? icons.Circle;
  return <C size={16} strokeWidth={1.75} aria-hidden {...p} />;
}

export const TONES: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700 dark:bg-slate-800/70 dark:text-slate-300",
  blue: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  sky: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  indigo: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  violet: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  amber: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  orange: "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
  green: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
  emerald: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  red: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  pink: "bg-pink-50 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300",
};
export const DOT: Record<Tone, string> = {
  slate: "bg-slate-400", blue: "bg-blue-500", sky: "bg-sky-500", indigo: "bg-indigo-500", violet: "bg-violet-500", amber: "bg-amber-500",
  orange: "bg-orange-500", green: "bg-green-500", emerald: "bg-emerald-500", red: "bg-red-500", pink: "bg-pink-500",
};

export function Badge({ tone = "slate", icon, children, className, title }: { tone?: Tone; icon?: string; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium", TONES[tone], className)}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}

export function Status({ opts, value, iconOnly }: { opts: Opt[]; value?: string | null; iconOnly?: boolean }) {
  const o = byValue(opts, value);
  if (iconOnly) return <span title={o.label} className={cn("inline-flex h-6 w-6 items-center justify-center rounded-md", TONES[o.tone])}><Icon name={o.icon} size={13} /></span>;
  return <Badge tone={o.tone} icon={o.icon}>{o.label}</Badge>;
}

export function Avatar({ name, src, size = 28, className, round }: { name: string; src?: string | null; size?: number; className?: string; round?: boolean }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} className={cn("shrink-0 rounded-md border border-line bg-white object-contain", className)} style={{ width: size, height: size }} />;
  }
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center font-semibold text-white", round ? "rounded-full" : "rounded-md", size >= 36 ? "text-[13px]" : "text-[11px]", className)}
      style={{ width: size, height: size, background: `hsl(${hue} 55% 48%)` }}>{initials || "?"}</span>
  );
}

export function PageHeader({ icon, title, count, children }: { icon: string; title: string; count?: number; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent"><Icon name={icon} size={18} /></span>
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      {count !== undefined && <span className="num rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-muted">{count}</span>}
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Card({ title, icon, action, children, className, pad = true }: { title?: string; icon?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cn("card", className)}>
      {title && (
        <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          {icon && <Icon name={icon} size={15} className="text-faint" />}
          <h2 className="text-[13px] font-semibold">{title}</h2>
          <div className="ml-auto">{action}</div>
        </header>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Kpi({ icon, label, value, prev, href, tone = "indigo", fmt = (n: number) => n.toLocaleString(), hint }: {
  icon: string; label: string; value: number; prev?: number; href?: string; tone?: Tone; fmt?: (n: number) => string; hint?: string;
}) {
  const delta = prev === undefined ? null : prev === 0 ? (value > 0 ? 100 : 0) : Math.round(((value - prev) / prev) * 100);
  const body = (
    <div className="card group flex h-full flex-col gap-2 p-3.5 transition hover:border-accent/40">
      <div className="flex items-center gap-2">
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-md", TONES[tone])}><Icon name={icon} size={15} /></span>
        <span className="text-xs font-medium text-muted">{label}</span>
      </div>
      <div className="flex items-end gap-2">
        <span className="num text-2xl font-semibold tracking-tight">{fmt(value)}</span>
        {delta !== null && delta !== 0 && (
          <span className={cn("num mb-1 inline-flex items-center gap-0.5 text-xs font-medium", delta > 0 ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400")}
            title="vs previous period">
            <Icon name={delta > 0 ? "TrendingUp" : "TrendingDown"} size={12} />{Math.abs(delta)}%
          </span>
        )}
      </div>
      {hint && <span className="text-[11px] text-faint">{hint}</span>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-faint"><Icon name={icon} size={18} /></span>
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="text-xs text-muted">{children}</div>}
    </div>
  );
}

export function ActorChip({ actor }: { actor: string | null | undefined }) {
  if (actor === "agent") return <Badge tone="violet" icon="Sparkles">Agent</Badge>;
  if (actor === "system" || actor?.startsWith("webhook")) return <Badge tone="slate" icon="Cog">Auto</Badge>;
  return <Badge tone="sky" icon="UserRound">You</Badge>;
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={cn("block", className)}><span className="label">{label}</span>{children}</label>;
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">{children}</span>;
}

export function Meter({ value, max = 100 }: { value: number; max?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const tone = pct >= 60 ? "bg-green-500" : pct >= 35 ? "bg-amber-500" : "bg-slate-400";
  return (
    <span className="inline-flex items-center gap-1.5" title={`Fit ${value}/100`}>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2"><span className={cn("block h-full rounded-full", tone)} style={{ width: `${pct}%` }} /></span>
      <span className="num text-xs text-muted">{value}</span>
    </span>
  );
}
