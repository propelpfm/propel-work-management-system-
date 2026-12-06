import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import Layout from './components/layout/Layout';
import Login from './pages/Login';
import SetPassword from './pages/SetPassword';

// Route-level code splitting: each portal downloads only what it uses
const FMDashboard = lazy(() => import('./pages/fm/FMDashboard'));
const FMRequests = lazy(() => import('./pages/fm/FMRequests'));
const CreateRequest = lazy(() => import('./pages/fm/CreateRequest'));
const FMChecklists = lazy(() => import('./pages/fm/FMChecklists'));
const FMAssets = lazy(() => import('./pages/fm/FMAssets'));
const FMIncidents = lazy(() => import('./pages/fm/FMIncidents'));
const FMPettyCash = lazy(() => import('./pages/fm/FMPettyCash'));
const FMFacilityInfo = lazy(() => import('./pages/fm/FMFacilityInfo'));
const FMTechnicians = lazy(() => import('./pages/fm/FMTechnicians'));
const FMVendors = lazy(() => import('./pages/fm/FMVendors'));
const FMPPM = lazy(() => import('./pages/fm/FMPPM'));
const FMSLA = lazy(() => import('./pages/fm/FMSLA'));
const FMReport = lazy(() => import('./pages/fm/report/FMReport'));

const ProcurementDashboard = lazy(() => import('./pages/procurement/ProcurementDashboard'));
const ProcurementQueue = lazy(() => import('./pages/procurement/ProcurementQueue'));
const VendorOnboarding = lazy(() => import('./pages/procurement/VendorOnboarding'));
const PurchaseOrders = lazy(() => import('./pages/procurement/PurchaseOrders'));
const VendorScorecardPage = lazy(() => import('./pages/procurement/VendorScorecardPage'));

const SupervisorDashboard = lazy(() => import('./pages/supervisor/SupervisorDashboard'));
const SupervisorApprovals = lazy(() => import('./pages/supervisor/SupervisorApprovals'));
const SiteRules = lazy(() => import('./pages/supervisor/SiteRules'));
const PPMRegistry = lazy(() => import('./pages/supervisor/PPMRegistry'));
const ChecklistBuilder = lazy(() => import('./pages/supervisor/ChecklistBuilder'));
const ChecklistCompliance = lazy(() => import('./pages/shared/ChecklistCompliance'));
const FacilitiesManagement = lazy(() => import('./pages/shared/FacilitiesManagement'));
const PeopleRegistry = lazy(() => import('./pages/shared/PeopleRegistry'));

const FinanceDashboard = lazy(() => import('./pages/finance/FinanceDashboard'));
const FinanceLedger = lazy(() => import('./pages/finance/FinanceLedger'));
const FinancePettyCash = lazy(() => import('./pages/finance/FinancePettyCash'));
const FinanceAdminRequests = lazy(() => import('./pages/shared/FinanceAdminRequests'));
const PaymentQueue = lazy(() => import('./pages/finance/PaymentQueue'));
const TreasuryLedger = lazy(() => import('./pages/finance/TreasuryLedger'));
const Reconciliation = lazy(() => import('./pages/finance/Reconciliation'));
const FinanceVendors = lazy(() => import('./pages/finance/FinanceVendors'));
const FinanceCompanyBudget = lazy(() => import('./pages/finance/FinanceCompanyBudget'));
const FinanceTeamAccess = lazy(() => import('./pages/finance/FinanceTeamAccess'));

const TechnicianDashboard = lazy(() => import('./pages/technician/TechnicianDashboard'));
const TechnicianTasks = lazy(() => import('./pages/technician/TechnicianTasks'));
const TechnicianChecklists = lazy(() => import('./pages/technician/TechnicianChecklists'));
const TechnicianAssets = lazy(() => import('./pages/technician/TechnicianAssets'));
const JobCompletion = lazy(() => import('./pages/technician/JobCompletion'));

const AdminAnalytics = lazy(() => import('./pages/admin/AdminAnalytics'));
const AdminAuditLog = lazy(() => import('./pages/admin/AdminAuditLog'));
const AdminReports = lazy(() => import('./pages/admin/AdminReports'));
const AdminRequests = lazy(() => import('./pages/admin/AdminRequests'));
const AdminSiteManagement = lazy(() => import('./pages/admin/AdminSiteManagement'));
const AdminTreasury = lazy(() => import('./pages/admin/AdminTreasury'));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'));
const AdminVendors = lazy(() => import('./pages/admin/AdminVendors'));
const IctDashboard = lazy(() => import('./pages/ict/IctDashboard'));
const IctSystemHealth = lazy(() => import('./pages/ict/IctSystemHealth'));
const IctDataExport = lazy(() => import('./pages/ict/IctDataExport'));

const RequestDetail = lazy(() => import('./pages/shared/RequestDetail'));
const SupportTickets = lazy(() => import('./pages/shared/SupportTickets'));
const FormLibrary = lazy(() => import('./pages/shared/FormLibrary'));
const FormFill = lazy(() => import('./pages/shared/FormFill'));
import AutoUpdate from './components/shared/AutoUpdate';
import SaveErrorToast from './components/shared/SaveErrorToast';
import InstallPrompt from './components/shared/InstallPrompt';
import type { UserRole } from './types';
import { useAuth } from './lib/AuthContext';

const ROLE_ROUTES: Record<UserRole, string> = {
  facility_manager: '/fm',
  procurement: '/procurement',
  supervisor: '/supervisor',
  finance: '/finance',
  admin: '/admin',
  ict_admin: '/ict',
  technician: '/technician',
};

function LoadingScreen() {
  return (
    <div className="min-h-screen grid place-items-center bg-slate-50">
      <div className="flex flex-col items-center gap-5">
        <img src="/propel-logo.png" alt="Propel Properties & Facilities Services Ltd." className="h-16 w-auto mix-blend-multiply animate-pulse" />
        <div className="h-1 w-40 rounded-full bg-slate-200 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-brand-500 animate-[loading-bar_1.2s_ease-in-out_infinite]" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">Loading your workspace</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children, role }: { children: React.ReactNode; role?: UserRole }) {
  const { appUser, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!appUser) return <Navigate to="/login" replace />;
  if (role && appUser.role !== role) return <Navigate to={ROLE_ROUTES[appUser.role]} replace />;
  return <>{children}</>;
}

function LoginOrRedirect() {
  const { appUser, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (appUser) return <Navigate to={ROLE_ROUTES[appUser.role]} replace />;
  return <Login />;
}

function HomeRoute() {
  const { appUser, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  return <Navigate to={appUser ? ROLE_ROUTES[appUser.role] : '/login'} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>}>
      <Routes>
        <Route path="/login" element={<LoginOrRedirect />} />
        <Route path="/set-password" element={<SetPassword />} />
        <Route path="/" element={<HomeRoute />} />

        {/* Shared — Request Detail (Master Audit Screen) */}
        <Route path="/request/:id" element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }>
          <Route index element={<RequestDetail />} />
        </Route>

        {/* Facility Manager */}
        <Route path="/fm" element={
          <ProtectedRoute role="facility_manager"><Layout /></ProtectedRoute>
        }>
          <Route index element={<FMDashboard />} />
          <Route path="requests" element={<FMRequests />} />
          <Route path="request/new" element={<CreateRequest />} />
          <Route path="vendors" element={<FMVendors />} />
          <Route path="ppm" element={<FMPPM />} />
          <Route path="sla" element={<FMSLA />} />
          <Route path="daily-walk" element={<Navigate to="/fm/checklists" replace />} />
          <Route path="checklist-builder" element={<Navigate to="/fm/checklists" replace />} />
          <Route path="checklists" element={<FMChecklists />} />
          <Route path="assets" element={<FMAssets />} />
          <Route path="incidents" element={<FMIncidents />} />
          <Route path="petty-cash" element={<FMPettyCash />} />
          <Route path="facility" element={<FMFacilityInfo />} />
          <Route path="technicians" element={<FMTechnicians />} />
          <Route path="report" element={<FMReport />} />
        </Route>

        {/* Procurement */}
        <Route path="/procurement" element={
          <ProtectedRoute role="procurement"><Layout /></ProtectedRoute>
        }>
          <Route index element={<ProcurementDashboard />} />
          <Route path="queue" element={<ProcurementQueue />} />
          <Route path="vendor-onboarding" element={<VendorOnboarding />} />
          <Route path="pos" element={<PurchaseOrders />} />
          <Route path="scorecard" element={<VendorScorecardPage />} />
        </Route>

        {/* Supervisor */}
        <Route path="/supervisor" element={
          <ProtectedRoute role="supervisor"><Layout /></ProtectedRoute>
        }>
          <Route index element={<SupervisorDashboard />} />
          <Route path="approvals" element={<SupervisorApprovals />} />
          <Route path="incidents" element={<FMIncidents />} />
          <Route path="checklist-compliance" element={<div className="space-y-5"><div><h1 className="page-title">Checklist compliance</h1><p className="page-subtitle">Read-only submission oversight by facility</p></div><div className="card p-5"><ChecklistCompliance /></div></div>} />
          <Route path="sites" element={<SiteRules />} />
          <Route path="ppm" element={<PPMRegistry />} />
          <Route path="facilities" element={<FacilitiesManagement />} />
          <Route path="people" element={<PeopleRegistry />} />
          <Route path="technicians" element={<Navigate to="../people?manage=technicians" replace />} />
          <Route path="checklist-builder" element={<ChecklistBuilder />} />
        </Route>

        {/* Finance */}
        <Route path="/finance" element={
          <ProtectedRoute role="finance"><Layout /></ProtectedRoute>
        }>
          <Route index element={<FinanceDashboard />} />
          <Route path="ledger/*" element={<FinanceLedger />} />
          <Route path="payments" element={<PaymentQueue />} />
          <Route path="receipts" element={<PaymentQueue />} />
          <Route path="petty-cash" element={<FinancePettyCash />} />
          <Route path="administrative-requests" element={<FinanceAdminRequests />} />
          <Route path="treasury" element={<TreasuryLedger />} />
          <Route path="recon" element={<Reconciliation />} />
          <Route path="vendors" element={<FinanceVendors />} />
          <Route path="company-budget" element={<FinanceCompanyBudget />} />
          <Route path="team-access" element={<FinanceTeamAccess />} />
        </Route>

        {/* Admin */}
        <Route path="/admin" element={
          <ProtectedRoute role="admin"><Layout /></ProtectedRoute>
        }>
          <Route index element={<AdminAnalytics />} />
          <Route path="requests" element={<AdminRequests />} />
          <Route path="audit" element={<AdminAuditLog />} />
          <Route path="administrative-requests" element={<FinanceAdminRequests />} />
          <Route path="treasury" element={<AdminTreasury />} />
          <Route path="reports" element={<AdminReports />} />
          <Route path="vendors" element={<AdminVendors />} />
          <Route path="facilities" element={<FacilitiesManagement />} />
          <Route path="site-management" element={<AdminSiteManagement />} />
          <Route path="sites" element={<SiteRules />} />
          <Route path="ppm" element={<PPMRegistry />} />
          <Route path="people" element={<PeopleRegistry />} />
          <Route path="technicians" element={<Navigate to="../people?manage=technicians" replace />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="checklist-builder" element={<ChecklistBuilder />} />
        </Route>

        {/* ICT Admin — staff onboarding, system & facility settings; no business data */}
        <Route path="/ict" element={
          <ProtectedRoute role="ict_admin"><Layout /></ProtectedRoute>
        }>
          <Route index element={<IctDashboard />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="people" element={<PeopleRegistry />} />
          <Route path="facilities" element={<FacilitiesManagement />} />
          <Route path="sites" element={<SiteRules />} />
          <Route path="system" element={<IctSystemHealth />} />
          <Route path="data-export" element={<IctDataExport />} />
        </Route>

        {/* Company forms & templates — accessible to all authenticated roles */}
        <Route path="/forms" element={
          <ProtectedRoute><Layout /></ProtectedRoute>
        }>
          <Route index element={<FormLibrary />} />
          <Route path="fill/:key" element={<FormFill />} />
        </Route>

        {/* Support tickets — accessible to all authenticated roles */}
        <Route path="/support" element={
          <ProtectedRoute><Layout /></ProtectedRoute>
        }>
          <Route index element={<SupportTickets />} />
        </Route>

        {/* Technician */}
        <Route path="/technician" element={
          <ProtectedRoute role="technician"><Layout /></ProtectedRoute>
        }>
          <Route index element={<TechnicianDashboard />} />
          <Route path="tasks" element={<TechnicianTasks />} />
          <Route path="checklists" element={<TechnicianChecklists />} />
          <Route path="assets" element={<TechnicianAssets />} />
          <Route path="ppm" element={<PPMRegistry />} />
          <Route path="jobs" element={<JobCompletion />} />
        </Route>

        <Route path="*" element={<HomeRoute />} />
      </Routes>
      </Suspense>
      <AutoUpdate />
      <SaveErrorToast />
      <InstallPrompt />
    </BrowserRouter>
  );
}
