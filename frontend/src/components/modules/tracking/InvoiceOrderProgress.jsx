import React, { useEffect, useState } from 'react';
import { trackPublic } from '@/services/api';
import OrderProgressTimeline from './OrderProgressTimeline';

export default function InvoiceOrderProgress({ orderIds }) {
  const [orders, setOrders] = useState([]);
  const lookupKey = JSON.stringify(orderIds);

  useEffect(() => {
    let active = true;
    setOrders([]);
    Promise.allSettled(JSON.parse(lookupKey).map((id) => trackPublic(id))).then((results) => {
      if (!active) return;
      const found = new Map();
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        const order = result.value?.data || result.value;
        if (order?.orderId && order.status) found.set(order.orderId, order);
      }
      setOrders([...found.values()]);
    });
    return () => { active = false; };
  }, [lookupKey]);

  if (!orders.length) return null;
  return (
    <section aria-label="Linked order status" className="no-print mx-auto mb-4 max-w-4xl space-y-3 px-4">
      {orders.map((order) => (
        <OrderProgressTimeline key={order.orderId} order={order} heading={`Order Progress · ${order.orderId}`} />
      ))}
    </section>
  );
}
