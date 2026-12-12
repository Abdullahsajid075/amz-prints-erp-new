import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useBrand } from '@/context/BrandContext';
import { CreditCard, Receipt, Store, Users } from 'lucide-react';
import FinanceSummary from '@/components/shared/FinanceSummary';
import ReceivablesDialog from '@/components/shared/ReceivablesDialog';

const allLinks = [
  {
    title: 'Payments',
    description: 'Money in / money out and payment methods',
    path: '/accounts/payments',
    icon: CreditCard,
    testId: 'accounts-payments',
  },
  {
    title: 'Expenses',
    description: 'Operating expenses by category',
    path: '/accounts/expenses',
    icon: Receipt,
    testId: 'accounts-expenses',
  },
  {
    title: 'POS statement',
    description: 'Counter sales, opening/closing register, Z-reports',
    path: '/accounts/pos-statement',
    icon: Store,
    testId: 'accounts-pos-statement',
  },
];

const Accounts = () => {
  const { primary } = useBrand();
  const [searchParams, setSearchParams] = useSearchParams();
  const [balancesOpen, setBalancesOpen] = useState(false);
  const requestedPeriod = searchParams.get('period');
  const period = ['week', 'month'].includes(requestedPeriod) ? requestedPeriod : 'all';
  const setFilter = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  return (
    <div className="space-y-6" data-testid="accounts-hub">
      <div className="erp-page-banner">
        <h1 className="text-3xl font-bold" style={{ color: '#24211e' }}>Accounts</h1>
        <p className="text-gray-600 mt-1">Payments, expenses and POS statements</p>
      </div>
      <FinanceSummary period={period} metric={searchParams.get('metric') || ''}
        onPeriodChange={(value) => setFilter('period', value)}
        onSelection={(value) => setFilter('metric', value)} />
      <Button variant="outline" onClick={() => setBalancesOpen(true)}>
        <Users className="h-4 w-4" /> Customer balances
      </Button>
      <ReceivablesDialog open={balancesOpen} onOpenChange={setBalancesOpen} />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {allLinks.map((item) => (
          <Link key={item.path} to={item.path} data-testid={item.testId} className="block group">
            <Card className="h-full transition-all hover:shadow-md hover:-translate-y-0.5 border-gray-100">
              <CardContent className="p-6">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center mb-4 text-white"
                  style={{ backgroundColor: primary || '#c84208' }}
                >
                  <item.icon className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-bold" style={{ color: '#24211e' }}>{item.title}</h2>
                <p className="text-sm text-gray-500 mt-1">{item.description}</p>
                <p className="text-sm font-semibold mt-4 group-hover:underline" style={{ color: primary || '#c84208' }}>
                  Open →
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
};

export default Accounts;
