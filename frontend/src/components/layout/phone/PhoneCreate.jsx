import React from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, FileText, PackagePlus, Quote, ShoppingCart, Store, TrendingDown, Truck, UserPlus, Wallet } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';

const ACTIONS = [
  { icon: Sparkles, label: 'Ask AI', path: '/assistant', module: 'assistant' },
  { icon: ShoppingCart, label: 'New order', path: '/orders/new', module: 'orders' },
  { icon: Store, label: 'POS sale', path: '/pos', module: 'pos' },
  { icon: FileText, label: 'New invoice', path: '/invoices/new', module: 'invoices' },
  { icon: Quote, label: 'New quotation', path: '/quotations/new', module: 'quotations' },
  { icon: Wallet, label: 'Record payment', path: '/accounts/payments?new=1', module: 'accounts' },
  { icon: TrendingDown, label: 'Record expense', path: '/accounts/expenses?new=1', module: 'accounts' },
  { icon: UserPlus, label: 'New customer', path: '/customers?new=1', module: 'customers' },
  { icon: PackagePlus, label: 'New product', path: '/warehouse/products?new=1', module: 'warehouse' },
  { icon: Truck, label: 'New vendor', path: '/purchases/vendors?new=1', module: 'vendors' },
];

export default function PhoneCreate({ open, onClose }) {
  const { canAccessModule } = useAuth();
  const actions = ACTIONS.filter((action) => canAccessModule(action.module));
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent aria-describedby={undefined} data-testid="phone-create-sheet">
        <DialogTitle className="font-display text-lg">Create</DialogTitle>
        {actions.length ? (
          <div className="erp-phone-tiles">
            {actions.map(({ icon: Icon, label, path }) => (
              <Link key={path} to={path} onClick={onClose} className="erp-phone-tile">
                <span><Icon className="h-[22px] w-[22px]" /></span>
                {label}
              </Link>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">Your account has no screens to add records. Ask an admin for access.</p>}
      </DialogContent>
    </Dialog>
  );
}
