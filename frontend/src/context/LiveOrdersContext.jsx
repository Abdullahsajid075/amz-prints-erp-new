import { createContext, useContext } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useLiveOrders } from '@/hooks/useOrderSync';

const LiveOrdersContext = createContext(null);

export function LiveOrdersProvider({ children }) {
  const { canAccessModule } = useAuth();
  const enabled = canAccessModule('orders') || canAccessModule('acknowledgments');
  const data = useLiveOrders(enabled);
  return <LiveOrdersContext.Provider value={data}>{children}</LiveOrdersContext.Provider>;
}

export function useLiveOrderData() {
  return useContext(LiveOrdersContext);
}
