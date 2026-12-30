import React, { useEffect } from 'react';
import '@/App.css';
import {
  createBrowserRouter, RouterProvider, Routes, Route, Navigate, useLocation,
} from 'react-router-dom';
import { AuthProvider } from '@/context/AuthContext';
import { BrandProvider } from '@/context/BrandContext';
import { Toaster } from '@/components/ui/sonner';
import { NotificationProvider } from '@/context/NotificationCenter';
import { LeaveGuard } from '@/components/ui/unsaved-guard';
import CancelOrderDialog from '@/components/shared/CancelOrderDialog';
import ProtectedRoute from '@/components/ProtectedRoute';
import Login from '@/components/modules/auth/Login';
import AcceptAccess from '@/components/modules/auth/AcceptAccess';
import ForgotPassword from '@/components/modules/auth/ForgotPassword';
import PublicAgreement from '@/components/modules/employees/PublicAgreement';
import EmployeeAccess from '@/components/modules/employees/EmployeeAccess';
import MainLayout from '@/components/layout/MainLayout';
import Overview from '@/components/modules/dashboard/Overview';
import OrdersList from '@/components/modules/orders/OrdersList';
import OrderForm from '@/components/modules/orders/OrderForm';
import DeliverySlip from '@/components/modules/orders/DeliverySlip';
import Customers from '@/components/modules/customers/Customers';
import CustomerCRM from '@/components/modules/crm/CustomerCRM';
import Products from '@/components/modules/products/Products';
import Employees from '@/components/modules/employees/Employees';
import Inventory from '@/components/modules/inventory/Inventory';
import InventorySettings from '@/components/modules/inventory/InventorySettings';
import POSStatement from '@/components/modules/pos/POSStatement';
import Invoices from '@/components/modules/invoices/Invoices';
import InvoiceView from '@/components/modules/invoices/InvoiceView';
import InvoiceForm from '@/components/modules/invoices/InvoiceForm';
import Payments from '@/components/modules/payments/Payments';
import Expenses from '@/components/modules/expenses/Expenses';
import Reports from '@/components/modules/reports/Reports';
import Settings from '@/components/modules/settings/Settings';
import Vendors from '@/components/modules/vendors/Vendors';
import VendorStatement from '@/components/modules/vendors/VendorStatement';
import Purchases from '@/components/modules/purchases/Purchases';
import PurchaseOrderView from '@/components/modules/purchases/PurchaseOrderView';
import CompanyAssets from '@/components/modules/purchases/CompanyAssets';
import CompanyWorth from '@/components/modules/company/CompanyWorth';
import Quotations from '@/components/modules/quotations/Quotations';
import QuotationForm from '@/components/modules/quotations/QuotationForm';
import Warehouse from '@/components/modules/warehouse/Warehouse';
import Accounts from '@/components/modules/accounts/Accounts';
import POS from '@/components/modules/pos/POS';
import POSSettings from '@/components/modules/pos/POSSettings';
import PrintingCostCalculator from '@/components/modules/calculator/PrintingCostCalculator';
import CostRates from '@/components/modules/calculator/CostRates';
import PublicOrderTracking from '@/components/modules/tracking/PublicOrderTracking';
import PublicSlipVerify from '@/components/modules/tracking/PublicSlipVerify';
import PaymentDetails from '@/components/modules/tracking/PaymentDetails';
import PublicEmployeeVerify from '@/components/modules/employees/PublicEmployeeVerify';
import CustomerPortal from '@/components/modules/portal/CustomerPortal';
import Tasks from '@/components/modules/tasks/Tasks';
import PrintingJobs from '@/components/modules/lab/PrintingJobs';
import YourTasks from '@/components/modules/lab/YourTasks';
import Acknowledgments from '@/components/modules/acknowledgments/Acknowledgments';
import { LiveOrdersProvider } from '@/context/LiveOrdersContext';
import { isPosRoute } from '@/utils/posWindow';

/**
 * App shell (Brand + Auth) only mounts for protected routes.
 * Login is OUTSIDE — stops provider/API/401 remount loops on the login screen.
 */
function AuthenticatedApp() {
  const { pathname } = useLocation();
  const isPos = isPosRoute(pathname);
  return (
    <BrandProvider staff>
      <AuthProvider>
        <NotificationProvider>
          <ProtectedRoute>
            <LiveOrdersProvider>
              <MainLayout />
              <CancelOrderDialog />
            </LiveOrdersProvider>
          </ProtectedRoute>
          <Toaster position="top-right" richColors closeButton
            offset={isPos ? { top: '10.75rem' } : undefined}
            mobileOffset={isPos ? { top: '11.5rem' } : undefined} />
        </NotificationProvider>
      </AuthProvider>
    </BrandProvider>
  );
}

function VendorRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/purchases/vendors${search}`} replace />;
}

function AppRoutes() {
  return (
    <>
      <LeaveGuard />
      <Routes>
        {/* Public — no Auth / no Vercel login */}
        <Route path="/login" element={<Login />} />
        <Route path="/invite" element={<AcceptAccess />} />
        <Route path="/forgot" element={<ForgotPassword />} />
        <Route path="/agreement" element={<PublicAgreement />} />
        <Route
          path="/invoice/:shareToken"
          element={(
            <BrandProvider>
              <InvoiceView isPublic={true} />
            </BrandProvider>
          )}
        />
        <Route
          path="/po/:shareToken"
          element={(
            <BrandProvider>
              <PurchaseOrderView isPublic />
            </BrandProvider>
          )}
        />
        <Route path="/payment-details" element={<PaymentDetails />} />
        <Route
          path="/portal"
          element={(
            <BrandProvider>
              <CustomerPortal />
              <Toaster position="top-right" richColors closeButton />
            </BrandProvider>
          )}
        />
        <Route
          path="/track"
          element={(
            <BrandProvider>
              <PublicOrderTracking />
              <Toaster position="top-right" richColors closeButton />
            </BrandProvider>
          )}
        />
        <Route
          path="/track/:code"
          element={(
            <BrandProvider>
              <PublicOrderTracking />
              <Toaster position="top-right" richColors closeButton />
            </BrandProvider>
          )}
        />
        <Route
          path="/verify/employee/:code"
          element={(
            <BrandProvider>
              <PublicEmployeeVerify />
              <Toaster position="top-right" richColors closeButton />
            </BrandProvider>
          )}
        />
        <Route
          path="/verify"
          element={(
            <BrandProvider>
              <PublicSlipVerify />
              <Toaster position="top-right" richColors closeButton />
            </BrandProvider>
          )}
        />
        <Route
          path="/verify/:code"
          element={(
            <BrandProvider>
              <PublicSlipVerify />
              <Toaster position="top-right" richColors closeButton />
            </BrandProvider>
          )}
        />

        {/* Protected app */}
        <Route path="/" element={<AuthenticatedApp />}>
          <Route index element={<Navigate to="/overview" replace />} />
          <Route path="dashboard" element={<Navigate to="/overview" replace />} />
          <Route path="dashboard/ops" element={<Navigate to="/overview" replace />} />
          <Route path="overview" element={<Overview />} />

          <Route path="quotations" element={<Quotations />} />
          <Route path="quotations/new" element={<QuotationForm />} />
          <Route path="quotations/:quotationId/edit" element={<QuotationForm />} />
          <Route path="quotations/:quotationId/print" element={<QuotationForm printMode />} />

          <Route path="tokens/*" element={<Navigate to="/overview" replace />} />

          <Route path="orders" element={<OrdersList />} />
          <Route path="orders/new" element={<OrderForm />} />
          <Route path="orders/delivery-slips" element={<DeliverySlip />} />
          <Route path="orders/:orderId" element={<OrdersList />} />
          <Route path="orders/:orderId/edit" element={<OrderForm />} />
          <Route path="orders/:orderId/delivery-slip" element={<DeliverySlip />} />

          <Route path="customers" element={<Customers />} />
          <Route path="crm" element={<CustomerCRM />} />
          <Route path="broadcasts/*" element={<Navigate to="/overview" replace />} />
          <Route path="announcements/*" element={<Navigate to="/overview" replace />} />

          <Route path="warehouse" element={<Warehouse />} />
          <Route path="warehouse/products" element={<Products />} />
          <Route path="warehouse/purchases" element={<Navigate to="/purchases" replace />} />
          <Route path="warehouse/inventory" element={<Inventory />} />
          <Route path="warehouse/inventory/settings" element={<InventorySettings />} />

          <Route path="products" element={<Navigate to="/warehouse/products" replace />} />
          <Route path="purchases" element={<Purchases />} />
          <Route path="purchases/orders/:purchaseId" element={<PurchaseOrderView />} />
          <Route path="purchases/assets" element={<CompanyAssets />} />
          <Route path="purchases/vendors" element={<Vendors />} />
          <Route path="purchases/vendors/:vendorId" element={<VendorStatement />} />
          <Route path="inventory" element={<Navigate to="/warehouse/inventory" replace />} />
          <Route path="production" element={<Navigate to="/warehouse" replace />} />
          <Route path="designers" element={<Navigate to="/hr/employees" replace />} />
          <Route path="hr" element={<Navigate to="/hr/employees" replace />} />
          <Route path="hr/employees" element={<Employees />} />
          <Route path="hr/access" element={<EmployeeAccess />} />
          <Route path="employees" element={<Navigate to="/hr/employees" replace />} />
          <Route path="lab" element={<Navigate to="/lab/jobs" replace />} />
          <Route path="lab/jobs" element={<PrintingJobs />} />
          <Route path="lab/tasks" element={<YourTasks />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="acknowledgments" element={<Acknowledgments />} />
          <Route path="acknowledgements" element={<Navigate to="/acknowledgments" replace />} />

          <Route path="pos" element={<POS />} />
          <Route path="pos/counter" element={<Navigate to="/pos" replace />} />
          <Route path="pos/settings" element={<POSSettings />} />
          <Route path="pos/statement" element={<Navigate to="/accounts/pos-statement" replace />} />

          <Route path="calculator" element={<PrintingCostCalculator />} />
          <Route path="calculator/rates" element={<CostRates />} />

          <Route path="accounts" element={<Accounts />} />
          <Route path="accounts/payments" element={<Payments />} />
          <Route path="accounts/expenses" element={<Expenses />} />
          <Route path="accounts/vendors" element={<VendorRedirect />} />
          <Route path="accounts/pos-statement" element={<POSStatement />} />

          <Route path="payments" element={<Navigate to="/accounts/payments" replace />} />
          <Route path="expenses" element={<Navigate to="/accounts/expenses" replace />} />
          <Route path="vendors" element={<VendorRedirect />} />

          <Route path="invoices" element={<Invoices />} />
          <Route path="invoices/new" element={<InvoiceForm />} />
          <Route path="invoices/:invoiceId" element={<InvoiceView />} />
          <Route path="invoices/:invoiceId/edit" element={<InvoiceForm />} />

          <Route path="reports" element={<Reports />} />
          <Route path="company" element={<Navigate to="/company/worth" replace />} />
          <Route path="company/worth" element={<CompanyWorth />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        {/* Unknown URLs → login (NOT dashboard — that caused bounce loops) */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </>
  );
}

// Only this kind of router can hold a link back while an unsaved form asks first.
const router = createBrowserRouter([{ path: '*', element: <AppRoutes /> }]);

function App() {
  useEffect(() => {
    document.title = 'Amazon Printings (PVT) Ltd';
  }, []);

  return <RouterProvider router={router} />;
}

export default App;
