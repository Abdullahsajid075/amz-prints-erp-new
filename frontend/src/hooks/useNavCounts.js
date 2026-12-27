import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useLiveOrderData } from '@/context/LiveOrdersContext';
import { productsAPI, purchasesAPI, customersAPI } from '@/services/api';
import { isOpenOrder } from '@/utils/constants';
import { buildPurchaseNeeds, buildLowQuantityAlerts } from '@/utils/purchaseNeeds';
import { countOpenCrmQueries } from '@/utils/crmStages';
import { useLabCounts } from '@/hooks/useLab';

/** Counts shown beside menu entries. Loads its lists again on every screen change while mounted. */
export function useNavCounts() {
  const { canAccessModule } = useAuth();
  const location = useLocation();
  const { orders } = useLiveOrderData();
  const { jobs: labJobCount, tasks: labTaskCount } = useLabCounts();
  const [openCrmCount, setOpenCrmCount] = useState(0);
  const [ackData, setAckData] = useState(null);

  const showOrders = canAccessModule('orders');
  const showAcks = canAccessModule('acknowledgments');
  const openOrderCount = useMemo(() => showOrders ? orders.filter(isOpenOrder).length : 0, [orders, showOrders]);
  const ackCount = useMemo(() => showAcks && ackData
    ? buildPurchaseNeeds({ orders, ...ackData }).length + buildLowQuantityAlerts({ products: ackData.products }).length
    : 0, [orders, showAcks, ackData]);

  useEffect(() => {
    if (!showAcks) return undefined;
    let cancelled = false;
    Promise.all([productsAPI.getInventory(), purchasesAPI.getAll().catch(() => ({ data: [] }))])
      .then(([prodRes, poRes]) => {
        if (cancelled) return;
        const products = Array.isArray(prodRes.data) ? prodRes.data : [];
        const purchases = Array.isArray(poRes.data) ? poRes.data : [];
        setAckData({ products, purchases });
      }).catch(() => {
        if (!cancelled) setAckData(null);
      });
    return () => { cancelled = true; };
  }, [location.pathname, showAcks]);

  useEffect(() => {
    if (!canAccessModule('crm')) {
      setOpenCrmCount(0);
      return undefined;
    }
    let cancelled = false;
    customersAPI.getAll()
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data) ? res.data : [];
        setOpenCrmCount(countOpenCrmQueries(list));
      })
      .catch(() => {
        if (!cancelled) setOpenCrmCount(0);
      });
    return () => { cancelled = true; };
  }, [location.pathname, canAccessModule]);

  return { openOrderCount, ackCount, openCrmCount, labJobCount, labTaskCount };
}
