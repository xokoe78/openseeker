"use client";
import { useActionState } from "react";
import { Icon, cn } from "./ui";

type State = { ok: boolean; message: string } | null;

/** A button for a slow server action (test fill, rebuild materials): spinner while it runs, result underneath. */
export function ActionButton({ action, fields, label, icon, pendingText, className, hint }: {
  action: (prev: State, f: FormData) => Promise<State>; fields: Record<string, string>; label: string; icon: string;
  pendingText?: string; className?: string; hint?: string;
}) {
  const [state, run, pending] = useActionState(action, null);
  return (
    <form action={run} className="inline-flex flex-col gap-1">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button className={cn("btn", className)} disabled={pending} aria-busy={pending} title={hint}>
        <Icon name={pending ? "LoaderCircle" : icon} size={14} className={pending ? "animate-spin" : undefined} />
        {pending ? pendingText ?? "Working…" : label}
      </button>
      {state && <span role="status" className={cn("max-w-md text-xs", state.ok ? "text-green-700 dark:text-green-400" : "text-red-600")}>{state.message}</span>}
    </form>
  );
}
