"use client";
import { useActionState } from "react";
import { Icon, cn } from "./ui";

type State = { ok: boolean; message: string } | null;

/** A form whose server action returns { ok, message }: shows a spinner while it runs and the message after. */
export function ActionForm({ action, children, submitLabel, icon = "Check", pendingText, className, buttonClass, submitOnFile }: {
  action: (prev: State, f: FormData) => Promise<State>; children: React.ReactNode; submitLabel: string; icon?: string;
  pendingText?: string; className?: string; buttonClass?: string;
  /** Send the form as soon as a file is chosen (no separate click needed). */
  submitOnFile?: boolean;
}) {
  const [state, run, pending] = useActionState(action, null);
  return (
    <form action={run} className={cn("space-y-3", className)}
      onChange={submitOnFile ? (e) => { const t = e.target as unknown as HTMLInputElement; if (t.type === "file" && t.files?.length) t.form?.requestSubmit(); } : undefined}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button className={cn("btn", buttonClass ?? "btn-primary")} disabled={pending} aria-busy={pending}>
          <Icon name={pending ? "LoaderCircle" : icon} size={14} className={pending ? "animate-spin" : undefined} />{pending ? pendingText ?? "Working…" : submitLabel}
        </button>
        {state && <span role="status" className={cn("text-sm font-medium", state.ok ? "text-green-700 dark:text-green-400" : "text-red-600")}>{state.message}</span>}
      </div>
    </form>
  );
}
