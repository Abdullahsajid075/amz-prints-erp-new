import * as React from "react"

import { cn } from "@/lib/utils"
import { useNumberDraft } from "@/hooks/useNumberDraft"

const PlainInput = React.forwardRef(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-background/30 px-3 py-1 text-base transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />
  );
})
PlainInput.displayName = "PlainInput"

const NumberInput = React.forwardRef((props, ref) => (
  <PlainInput {...props} {...useNumberDraft(props)} type="number" ref={ref} />
))
NumberInput.displayName = "NumberInput"

const Input = React.forwardRef((props, ref) => (
  props.type === "number" && props.value !== undefined
    ? <NumberInput {...props} ref={ref} />
    : <PlainInput {...props} ref={ref} />
))
Input.displayName = "Input"

export { Input }
