import * as React from "react"

import { cn } from "@/lib/utils"

const COLUMNS = {
  1: "grid gap-2",
  2: "grid grid-cols-2 gap-2",
  3: "grid grid-cols-2 gap-2 sm:grid-cols-3",
  4: "grid grid-cols-2 gap-2 sm:grid-cols-4",
}

/**
 * One titled part of a form. Looks the same as a Card inside a form (styles/forms.css).
 * `cols` is the number of fields side by side on a computer; a phone shows two at most.
 */
export function FormSection({ title, icon: Icon, hint, action, cols = 1, className, children, ...props }) {
  return (
    <section className="erp-card rounded-xl border border-border bg-card" {...props}>
      <div className="erp-card-head">
        <h3 className="erp-card-title">
          {Icon && <Icon className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />}
          {title}
        </h3>
        {action}
      </div>
      <div className={cn("erp-card-body", COLUMNS[cols], className)}>
        {hint && <p className="col-span-full text-xs text-muted-foreground">{hint}</p>}
        {children}
      </div>
    </section>
  )
}
