import { Suspense, lazy, useEffect } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import QuickContactBar from './components/QuickContactBar'
import WhatsAppLeadModal from './components/WhatsAppLeadModal'
import FloatingShortcuts from './components/FloatingShortcuts'
import RequireRole from './components/RequireRole'
import { BASES, ConsoleBase, useBase } from './components/manage/base'
import { Button, Spinner } from './components/ui'
import usePwaIdentity from './hooks/usePwaIdentity'
import Home from './pages/Home'
import Rooms from './pages/Rooms'
import Amenities from './pages/Amenities'
import Location from './pages/Location'
import Login from './pages/Login'
import Signup from './pages/Signup'
import { Privacy, Terms } from './pages/Legal'
import { useAuth } from './context/AuthContext'
import useCampaignTracking from './hooks/useCampaignTracking'

// Signed-in areas load on demand: a visitor browsing the public site never downloads the dashboards or the payment code.
const Book = lazy(() => import('./pages/Book'))
const Account = lazy(() => import('./pages/Account'))
const StaffHome = lazy(() => import('./pages/staff/StaffHome'))
const ManagerDashboard = lazy(() => import('./pages/staff/ManagerDashboard'))
const CaretakerDashboard = lazy(() => import('./pages/staff/CaretakerDashboard'))
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const Vacancies = lazy(() => import('./pages/Vacancies'))
const Brochure = lazy(() => import('./pages/Brochure'))
const Unsubscribe = lazy(() => import('./pages/Unsubscribe'))
const Download = lazy(() => import('./pages/Download'))
// PG-management console (owner, managers, sales): one chunk per module
const ManageLayout = lazy(() => import('./pages/manage/ManageLayout'))
const Dashboard = lazy(() => import('./pages/manage/Dashboard'))
const Properties = lazy(() => import('./pages/manage/Properties'))
const Beds = lazy(() => import('./pages/manage/Beds'))
const Tenants = lazy(() => import('./pages/manage/Tenants'))
const Register = lazy(() => import('./pages/manage/Register'))
const RegisterSheet = lazy(() => import('./pages/manage/RegisterSheet'))
const TenantDetail = lazy(() => import('./pages/manage/TenantDetail'))
const CheckIn = lazy(() => import('./pages/manage/CheckIn'))
const Billing = lazy(() => import('./pages/manage/Billing'))
const Expenses = lazy(() => import('./pages/manage/Expenses'))
const Complaints = lazy(() => import('./pages/manage/Complaints'))
const Enquiries = lazy(() => import('./pages/manage/Enquiries'))
const EnquiryDetail = lazy(() => import('./pages/manage/EnquiryDetail'))
const Coupons = lazy(() => import('./components/manage/Coupons'))
const Sales = lazy(() => import('./pages/manage/Sales'))
const Staff = lazy(() => import('./pages/manage/Staff'))
const Reports = lazy(() => import('./pages/manage/Reports'))
const Settings = lazy(() => import('./pages/manage/Settings'))
const Registrations = lazy(() => import('./pages/manage/Registrations'))
const Activity = lazy(() => import('./pages/manage/Activity'))
const Inventory = lazy(() => import('./pages/manage/Inventory'))

const MANAGE = ['admin', 'manager']
// sales executives start on their leads; owner and managers on the dashboard.
// An old manager link with ?changes= (register edits from the AI guide) still opens the register.
function ManageHome() {
  const { role } = useAuth()
  const base = useBase()
  const { search } = useLocation()
  if (role === 'sales') return <Navigate to={`${base}/enquiries`} replace />
  if (new URLSearchParams(search).has('changes')) return <Navigate to={`${base}/register${search}`} replace />
  return <Dashboard />
}
// the owner gets the registrations pipeline; managers keep the old link into the register
function RegistrationsHome() {
  const { role } = useAuth()
  const base = useBase()
  return role === 'admin' ? <Registrations /> : <Navigate to={`${base}/register?tab=new`} replace />
}
const only = (roles, el) => <RequireRole roles={roles} loginPath="/admin/login">{el}</RequireRole>

// One app per role: the owner's console is /admin, a manager's /staff/manager, sales /staff/sales.
// A signed-in user who opens another role's console (old bookmark, notification link) is moved to the
// same page in their own app; anyone else gets RequireRole's "cannot open this area".
function ConsoleArea({ area, loginPath }) {
  const { role } = useAuth()
  const { pathname, search, hash } = useLocation()
  const own = BASES[role]
  if (own && role !== area) return <Navigate to={own + pathname.slice(BASES[area].length) + search + hash} replace />
  return (
    <RequireRole roles={[area]} loginPath={loginPath}>
      <ConsoleBase.Provider value={BASES[area]}><ManageLayout /></ConsoleBase.Provider>
    </RequireRole>
  )
}

// the console's modules, mounted under each role's base path
const consoleRoutes = () => (
  <>
    <Route index element={<ManageHome />} />
    <Route path="beds" element={<Beds />} />
    <Route path="inventory" element={only(MANAGE, <Inventory />)} />
    <Route path="register" element={only(MANAGE, <Register />)} />
    <Route path="register/sheet" element={only(MANAGE, <RegisterSheet />)} />
    <Route path="registrations" element={only(MANAGE, <RegistrationsHome />)} />
    <Route path="activity" element={only(['admin'], <Activity />)} />
    <Route path="tenants" element={only(MANAGE, <Tenants />)} />
    <Route path="tenants/:id" element={only(MANAGE, <TenantDetail />)} />
    <Route path="checkin" element={only(MANAGE, <CheckIn />)} />
    <Route path="billing" element={only(MANAGE, <Billing />)} />
    <Route path="expenses" element={only(MANAGE, <Expenses />)} />
    <Route path="complaints" element={only(MANAGE, <Complaints />)} />
    <Route path="enquiries" element={<Enquiries />} />
    <Route path="enquiries/:id" element={<EnquiryDetail />} />
    <Route path="coupons" element={only(MANAGE, <Coupons />)} />
    <Route path="sales" element={<Sales />} />
    <Route path="staff" element={only(MANAGE, <Staff />)} />
    <Route path="reports" element={only(MANAGE, <Reports />)} />
    <Route path="properties" element={only(MANAGE, <Properties />)} />
    <Route path="settings" element={only(['admin'], <Settings />)} />
    <Route path="website" element={only(['admin'], <AdminDashboard embedded />)} />
    <Route path="day" element={only(['manager'], <ManagerDashboard />)} />
  </>
)

// New page -> top. Link with a #hash -> scroll to that section once it has rendered.
function ScrollManager() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0 })
      return undefined
    }
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 50)
    return () => clearTimeout(t)
  }, [pathname, hash])
  return null
}

function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-cream">
      <Navbar />
      <main className="flex flex-1 flex-col"><Suspense fallback={<Spinner />}><Outlet /></Suspense></main>
      <Footer />
      <QuickContactBar />
      <FloatingShortcuts />
      <WhatsAppLeadModal />
    </div>
  )
}

// Staff and admin apps have no public navbar or footer: they open straight into the dashboard.
function AppLayout() {
  return <main className="min-h-screen bg-cream"><Suspense fallback={<Spinner />}><Outlet /></Suspense></main>
}

function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center text-navy">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="mt-2 text-slate-600">That page does not exist.</p>
      <Button to="/" variant="sun" className="mt-6">Back home</Button>
    </div>
  )
}

export default function App() {
  usePwaIdentity()
  useCampaignTracking()
  return (
    <>
      <ScrollManager />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Home />} />
          <Route path="rooms" element={<Rooms />} />
          <Route path="amenities" element={<Amenities />} />
          <Route path="location" element={<Location />} />
          <Route path="login" element={<Login audience="customer" />} />
          <Route path="signup" element={<Signup />} />
          <Route path="book/:roomId" element={<Book />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="terms" element={<Terms />} />
          <Route path="vacancies" element={<Vacancies />} />
          <Route path="unsubscribe" element={<Unsubscribe />} />
          <Route path="download" element={<Download />} />
          <Route path="forgot-password" element={<ResetPassword mode="request" />} />
          <Route path="reset-password" element={<ResetPassword mode="update" />} />
          <Route path="account" element={<RequireRole roles={['customer']} loginPath="/login"><Account /></RequireRole>} />
          <Route path="*" element={<NotFound />} />
        </Route>

        <Route element={<AppLayout />}>
          <Route path="staff/login" element={<Login audience="employee" />} />
          <Route path="staff" element={<RequireRole roles={['employee', 'manager', 'sales']} loginPath="/staff/login"><StaffHome /></RequireRole>} />
          <Route path="staff/caretaker" element={<RequireRole roles={['employee']} loginPath="/staff/login"><CaretakerDashboard /></RequireRole>} />
          <Route path="staff/manager" element={<ConsoleArea area="manager" loginPath="/staff/login" />}>{consoleRoutes()}</Route>
          <Route path="staff/sales" element={<ConsoleArea area="sales" loginPath="/staff/login" />}>{consoleRoutes()}</Route>
          <Route path="admin/login" element={<Login audience="admin" />} />
          <Route path="brochure" element={<Brochure />} />
          <Route path="admin" element={<ConsoleArea area="admin" loginPath="/admin/login" />}>{consoleRoutes()}</Route>
        </Route>
      </Routes>
    </>
  )
}
