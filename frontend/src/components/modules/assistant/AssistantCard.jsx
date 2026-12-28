import React from 'react';
import { Link } from 'react-router-dom';
import { Calculator, Check, FilePen, FileText, GraduationCap, ListChecks, ListTodo, Loader2, PackageCheck, PackagePlus, PackageX, Receipt, ReceiptText, Scale, ShoppingBag, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import WhatsAppIcon from '@/components/shared/WhatsAppIcon';
import { notifyOrderEvent } from '@/services/notifications';
import { formatCurrency } from '@/utils/helpers';
import { confirmCard, dismissCard } from './assistantChat';
import DocumentCard from './DocumentCard';

const ICONS = { costing: Calculator, order: ShoppingCart, order_status: ListChecks, order_edit: FilePen, invoice: Receipt, invoice_edit: FilePen, document: FileText, lessons: GraduationCap, stock_in: ReceiptText, purchase_order: ShoppingBag, purchase_edit: FilePen, purchase_received: PackageCheck, purchase_cancel: PackageX, stock_count: Scale, products: PackagePlus, tasks: ListTodo, task_edit: ListTodo };

const CHANGE_STYLES = { New: 'bg-emerald-100 text-emerald-900', Changed: 'bg-amber-100 text-amber-900', Removed: 'bg-red-100 text-red-900' };

function tellCustomer({ order, invoice, event }) {
  if (order) return notifyOrderEvent({ event: event || 'created', order, sendEmail: false });
  const { customerName, customerPhone, orderId, totalAmount, balanceAmount } = invoice;
  return notifyOrderEvent({ event: 'invoice_generated', order: { customerName, customerPhone, orderId, totalAmount, balanceAmount }, invoice, sendEmail: false });
}

function Line({ line, kind }) {
  const counted = line.quantity != null;
  return (
    <li className={`px-3 py-2 ${line.change === 'Removed' ? 'line-through decoration-gray-500' : ''}`} data-testid={line.change ? `assistant-line-${line.change.toLowerCase()}` : undefined}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-medium text-gray-900">
            {line.change && <span className={`mr-1.5 inline-block rounded px-1.5 text-xs font-semibold no-underline ${CHANGE_STYLES[line.change]}`}>{line.change}</span>}
            {line.name}
          </p>
          <p className="text-xs text-gray-600">
            {counted && (line.job ? `Print job, quantity ${line.quantity}` : `${line.quantity} × ${formatCurrency(line.rate)}`)}
            {line.size && `, size ${line.size}`}
            {line.savedRate > 0 && ` (saved rate ${formatCurrency(line.savedRate)})`}
            {line.was && ` (was ${line.was})`}
            {line.info}
            {line.cost != null && ` · Purchase price ${formatCurrency(line.cost)}`}
            {line.photo && ' · With your picture'}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {kind !== 'stock_count' && <p className="font-semibold">{formatCurrency(line.amount ?? line.rate)}</p>}
          {line.after != null && <p className="text-xs text-gray-600">Stock {line.before} → <b className="text-gray-900">{line.after}</b></p>}
        </div>
      </div>
      {line.parts && (
        <ul className="mt-1.5 space-y-0.5 border-l-2 border-orange-200 pl-2.5 text-xs text-gray-600">
          {line.parts.map((part, index) => (
            <li key={index} className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{part.name}, {part.quantity} × {formatCurrency(part.rate)}</span>
              <span className="shrink-0">{formatCurrency(part.amount)}</span>
            </li>
          ))}
          {line.discount > 0 && <li className="flex justify-between gap-3"><span>Discount</span><span>- {formatCurrency(line.discount)}</span></li>}
        </ul>
      )}
    </li>
  );
}

function Price({ price }) {
  return (
    <div className="space-y-0.5 border-t border-gray-200 px-3 py-2">
      <p className="flex justify-between text-gray-600"><span>Our cost</span><span>{formatCurrency(price.cost)}</span></p>
      {price.customerRate != null && (
        <>
          <p className="flex justify-between text-gray-600"><span>Profit {price.profitPct}%</span><span>{formatCurrency(price.customerRate - price.cost)}</span></p>
          <p className="flex justify-between text-base font-bold"><span>Customer rate</span><span data-testid="assistant-customer-rate">{formatCurrency(price.customerRate)}</span></p>
          <p className="flex justify-between text-gray-600"><span>For one piece</span><span>{formatCurrency(price.customerPerPiece)}</span></p>
        </>
      )}
    </div>
  );
}

/** What the assistant prepared. An admin's cards save themselves (assistantChat.js); staff press Save. */
export default function AssistantCard({ item }) {
  const { card, state, problem, result } = item;
  const Icon = ICONS[card.kind];
  if (state === 'replaced' || state === 'dismissed') {
    return <p className="text-xs text-gray-500" data-testid="assistant-card-closed">{card.title}: {state === 'replaced' ? 'corrected below' : 'not saved'}</p>;
  }
  const waiting = state === 'failed' || (state === 'open' && !item.auto);
  return (
    <section className={`w-full max-w-xl overflow-hidden rounded-xl border bg-white text-sm shadow-sm ${state === 'saved' ? 'border-emerald-300' : 'border-gray-200'}`} data-testid={`assistant-card-${card.kind}`}>
      <h3 className="flex items-center gap-2 border-b border-gray-200 bg-stone-50 px-3 py-2 font-semibold text-gray-900">
        <Icon className="h-4 w-4 text-[#c84208]" />{card.title}
      </h3>
      {card.details.length > 0 && (
        <dl className="space-y-1 border-b border-gray-100 px-3 py-2">
          {card.details.map(({ label, value }, index) => (
            <div key={index} className="flex gap-3"><dt className="w-28 shrink-0 break-words text-gray-600">{label}</dt><dd dir="auto" className="min-w-0 whitespace-pre-line break-words font-medium">{value}</dd></div>
          ))}
        </dl>
      )}
      {card.lines.length > 0 && <ul className="divide-y divide-gray-100">{card.lines.map((line, index) => <Line key={index} line={line} kind={card.kind} />)}</ul>}
      {card.total != null && (
        <div className="space-y-0.5 border-t border-gray-200 px-3 py-2">
          {card.sums?.map(({ label, amount }) => <p key={label} className="flex justify-between text-gray-600"><span>{label}</span><span>{amount < 0 ? `- ${formatCurrency(-amount)}` : formatCurrency(amount)}</span></p>)}
          <p className="flex justify-between text-base font-bold"><span>Total</span><span data-testid="assistant-card-total">{formatCurrency(card.total)}</span></p>
          {card.previous > 0 && <p className="flex justify-between text-gray-600"><span>Previous balance</span><span>{formatCurrency(card.previous)}</span></p>}
          {card.paid > 0 && <p className="flex justify-between text-gray-600"><span>Already paid</span><span>{formatCurrency(card.paid)}</span></p>}
          {card.paid > 0 && <p className="flex justify-between text-gray-600"><span>Balance</span><span>{formatCurrency(Math.max(0, card.total + (card.previous || 0) - card.paid))}</span></p>}
          {card.advance > 0 && <p className="flex justify-between text-gray-600"><span>Cash advance</span><span>{formatCurrency(card.advance)}</span></p>}
          {card.advance > 0 && <p className="flex justify-between text-gray-600"><span>Balance</span><span>{formatCurrency(card.total - card.advance)}</span></p>}
        </div>
      )}
      {card.price && <Price price={card.price} />}
      <div className="border-t border-gray-200 px-3 py-2.5">
        {card.kind === 'costing' ? (
          <>
            {card.note && <p className="mb-2 text-xs text-gray-600">{card.note}</p>}
            <Link to="/calculator" state={{ costing: card.save.form }} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-300 px-3 font-medium text-gray-900 hover:bg-orange-50" data-testid="assistant-open-calculator"><Calculator className="h-4 w-4" />Open in calculator</Link>
          </>
        ) : card.kind === 'document' ? <DocumentCard doc={card.save.doc} /> : state === 'saved' ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex items-center gap-1.5 font-semibold text-emerald-800" data-testid="assistant-card-saved"><Check className="h-4 w-4" />{result.done}</p>
            {result.link && <Link to={result.link} className="font-medium text-[#a73206] underline max-md:py-2">{result.linkText}</Link>}
            {(result.order || result.invoice) && (
              <Button type="button" size="sm" variant="outline" onClick={() => tellCustomer(result)}>
                <WhatsAppIcon className="mr-1.5 h-4 w-4" />Tell customer
              </Button>
            )}
            {result.warning && <p className="w-full text-xs text-amber-800">{result.warning}</p>}
          </div>
        ) : (
          <>
            {card.note && <p className="mb-2 text-xs text-gray-600">{card.note}</p>}
            {problem && <p role="alert" className="mb-2 text-red-700" data-testid="assistant-card-problem">{problem}</p>}
            <div className="flex gap-2">
              <Button type="button" className="bg-[#c84208] text-white hover:bg-[#a73206]" disabled={!waiting} onClick={() => confirmCard(item)} data-testid="assistant-card-save">
                {waiting ? <Check className="mr-1.5 h-4 w-4" /> : <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {waiting ? 'Save' : 'Saving…'}
              </Button>
              {(!item.auto || state === 'failed') && <Button type="button" variant="outline" disabled={!waiting} onClick={() => dismissCard(item)} data-testid="assistant-card-dismiss">Do not save</Button>}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
