import { cn } from "./ui";

/** Labelled text input for server-rendered forms. */
export function Text({ name, label, value, type = "text", placeholder, span = "", required }: { name: string; label: string; value?: string | null; type?: string; placeholder?: string; span?: string; required?: boolean }) {
  return <label className={cn("block", span)}><span className="label">{label}</span><input name={name} type={type} defaultValue={value ?? ""} placeholder={placeholder} required={required} className="input" /></label>;
}

/** Labelled checkbox with an optional hint line. */
export function Check({ name, label, on, hint }: { name: string; label: string; on: boolean; hint?: string }) {
  return <label className="flex items-start gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={on} className="mt-0.5 h-4 w-4" /><span>{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</span></label>;
}
