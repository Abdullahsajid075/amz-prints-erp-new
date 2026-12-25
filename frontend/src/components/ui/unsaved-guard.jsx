import * as React from "react"
import { PencilLine } from "lucide-react"
import { useBlocker } from "react-router-dom"

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { cn } from "@/lib/utils"
import { clearUnsaved, createTracker, hasUnsaved, registerTracker, warnBeforeUnload } from "@/utils/unsaved"

export const UnsavedContext = React.createContext(null)

/** Call it when a control that is not a plain box changes, so the form counts as filled in. */
export const useMarkUnsaved = () => React.useContext(UnsavedContext)?.mark

export function useUnsavedTracker() {
  const [tracker] = React.useState(createTracker)
  React.useEffect(() => registerTracker(tracker), [tracker])
  return tracker
}

export function DiscardDialog({ open, onKeep, onDiscard }) {
  // The box that was being typed in gets the cursor back.
  const cameFrom = React.useRef(null)
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onKeep() }}>
      <AlertDialogContent
        className="max-w-[23rem] justify-items-center gap-0 rounded-2xl border-0 px-6 pb-6 pt-7 text-center sm:rounded-2xl"
        data-testid="discard-dialog"
        onOpenAutoFocus={() => { cameFrom.current = document.activeElement }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (cameFrom.current?.isConnected) cameFrom.current.focus({ preventScroll: true })
        }}>
        <span className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-[#fff1e8] text-[#c84208]">
          <PencilLine className="h-6 w-6" aria-hidden="true" />
        </span>
        <AlertDialogTitle className="text-xl font-bold text-ink">Do you really want to cancel?</AlertDialogTitle>
        <AlertDialogDescription className="mt-2 text-[15px] leading-relaxed">
          What you filled in is not saved yet. If you cancel, it will be lost.
        </AlertDialogDescription>
        <div className="mt-6 grid w-full gap-2.5">
          <AlertDialogCancel
            className="mt-0 h-11 border-0 bg-[#c84208] text-[15px] font-semibold text-white hover:bg-[#a73206] hover:text-white"
            data-testid="discard-keep">
            No, keep it
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-11 border border-red-200 bg-white text-[15px] font-semibold text-red-700 shadow-none hover:bg-red-50"
            onClick={onDiscard}
            data-testid="discard-confirm">
            Yes, cancel it
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** A form that fills a whole page. Call `ref.current.clear()` once it is saved, before leaving. */
export const GuardedPage = React.forwardRef(({ children, className, ...props }, ref) => {
  const tracker = useUnsavedTracker()
  const box = React.useRef(null)
  React.useImperativeHandle(ref, () => tracker, [tracker])
  React.useEffect(() => tracker.watch(box.current), [tracker])
  return (
    <UnsavedContext.Provider value={tracker}>
      <div ref={box} className={cn("erp-form", className)} {...props}>{children}</div>
    </UnsavedContext.Provider>
  )
})
GuardedPage.displayName = "GuardedPage"

/** Asks before a link, the back button or closing the tab drops an unsaved form. Mounted once. */
export function LeaveGuard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (
    currentLocation.pathname !== nextLocation.pathname && hasUnsaved()
  ))
  React.useEffect(() => {
    window.addEventListener("beforeunload", warnBeforeUnload)
    return () => window.removeEventListener("beforeunload", warnBeforeUnload)
  }, [])
  return (
    <DiscardDialog
      open={blocker.state === "blocked"}
      onKeep={() => blocker.state === "blocked" && blocker.reset()}
      onDiscard={() => { clearUnsaved(); blocker.proceed() }} />
  )
}
