"use client";
import { useFormStatus } from "react-dom";
import { Icon, cn } from "./ui";

/** Submit button that shows a spinner while its form's server action runs. */
export function Submit({ children, icon, className, pendingText, name, value, formAction }: {
  children: React.ReactNode; icon?: string; className?: string; pendingText?: string; name?: string; value?: string;
  formAction?: (f: FormData) => void | Promise<void>;
}) {
  const { pending } = useFormStatus();
  return (
    <button className={cn("btn", className)} disabled={pending} name={name} value={value} formAction={formAction} aria-busy={pending}>
      <Icon name={pending ? "LoaderCircle" : icon ?? "Check"} size={14} className={pending ? "animate-spin" : undefined} />
      {pending && pendingText ? pendingText : children}
    </button>
  );
}
