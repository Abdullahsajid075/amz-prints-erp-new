import { useRef, useSyncExternalStore } from 'react';
import { TriangleAlert } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cancelOrderEffects } from '@/utils/cancelOrder';
import { answerCancelOrder, pendingCancel, subscribeCancel } from '@/utils/confirmCancelOrder';

/** The warning before an order is cancelled, from any screen. Mounted once; opened by confirmCancelOrder. */
export default function CancelOrderDialog() {
  const order = useSyncExternalStore(subscribeCancel, pendingCancel);
  // Keeps the text in place while the window fades out.
  const last = useRef(null);
  if (order) last.current = order;
  const shown = order || last.current;
  if (!shown) return null;
  return (
    <AlertDialog open={!!order} onOpenChange={(open) => { if (!open) answerCancelOrder(false); }}>
      <AlertDialogContent
        className="max-w-[25rem] justify-items-center gap-0 rounded-2xl border-0 px-6 pb-6 pt-7 text-center max-md:w-[calc(100%-2rem)] sm:rounded-2xl"
        data-testid="cancel-order-dialog"
      >
        <span className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-red-50 text-red-700">
          <TriangleAlert className="h-6 w-6" aria-hidden="true" />
        </span>
        <AlertDialogTitle className="text-xl font-bold text-ink">Cancel this order?</AlertDialogTitle>
        <AlertDialogDescription className="mt-2 break-words text-[15px] font-medium leading-relaxed text-gray-800">
          {[shown.orderId, shown.customerName].filter(Boolean).join(' · ')}
        </AlertDialogDescription>
        <ul className="mt-4 w-full list-disc space-y-1.5 rounded-xl bg-red-50 py-3 pl-8 pr-4 text-left text-sm text-red-950" data-testid="cancel-order-effects">
          {cancelOrderEffects(shown).map((text) => <li key={text}>{text}</li>)}
        </ul>
        <div className="mt-6 grid w-full gap-2.5">
          <AlertDialogCancel
            className="mt-0 h-11 border-0 bg-[#c84208] text-[15px] font-semibold text-white hover:bg-[#a73206] hover:text-white"
            data-testid="cancel-order-keep"
          >
            No, keep the order
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-11 border border-red-200 bg-white text-[15px] font-semibold text-red-700 shadow-none hover:bg-red-50"
            onClick={() => answerCancelOrder(true)}
            data-testid="cancel-order-confirm"
          >
            Yes, cancel the order
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
