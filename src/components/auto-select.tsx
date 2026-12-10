"use client";
import type { SelectHTMLAttributes } from "react";

/** A <select> inside a GET form that applies itself as soon as it changes (no "Filter" click needed). */
export function AutoSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
