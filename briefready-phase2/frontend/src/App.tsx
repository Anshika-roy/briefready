import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ToastProvider } from './components/Toast'
import { Layout } from './components/Layout'
import { LoadingSpinner } from './components/UI'
import { AuthPage } from './pages/AuthPage'
import { DashboardPage } from './pages/DashboardPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { CreateProjectPage } from './pages/CreateProjectPage'
import { ProjectDetailPage } from './pages/ProjectDetailPage'
import { DeliverablesPage } from './pages/DeliverablesPage'
import { ApprovalsPage } from './pages/ApprovalsPage'
import {
  AdminAllocationPage,
  AdminAnalyticsPage,
  AdminLogsPage,
  AdminPermissionsPage,
  AdminUsersPage,
} from './pages/AdminPages'
import {
  AnalysisHubPage,
  ClarificationsHubPage,
  DocumentsHubPage,
  ManagersDirectoryPage,
  NotificationsPage,
  SettingsPage,
} from './pages/UtilityPages'

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center"><LoadingSpinner /></div>
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function AdminOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  if (user?.role !== 'Admin') return <Navigate to="/dashboard" replace />
  return <>{children}</>
}

function AppRoutes() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <AuthPage />} />
      <Route
        path="/"
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="projects/new" element={<CreateProjectPage />} />
        <Route path="projects/:id" element={<ProjectDetailPage />} />
        <Route path="analysis" element={<AnalysisHubPage />} />
        <Route path="documents" element={<DocumentsHubPage />} />
        <Route path="clarifications" element={<ClarificationsHubPage />} />
        <Route path="deliverables" element={<DeliverablesPage />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route path="managers" element={<ManagersDirectoryPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<SettingsPage />} />

        {/* Admin Console */}
        <Route path="admin/users" element={<AdminOnly><AdminUsersPage /></AdminOnly>} />
        <Route path="admin/managers" element={<AdminOnly><AdminUsersPage roleFilter="Project Manager" /></AdminOnly>} />
        <Route path="admin/partners" element={<AdminOnly><AdminUsersPage roleFilter="Partner" /></AdminOnly>} />
        <Route path="admin/allocation" element={<AdminOnly><AdminAllocationPage /></AdminOnly>} />
        <Route path="admin/permissions" element={<AdminOnly><AdminPermissionsPage /></AdminOnly>} />
        <Route path="admin/logs" element={<AdminOnly><AdminLogsPage /></AdminOnly>} />
        <Route path="admin/analytics" element={<AdminOnly><AdminAnalyticsPage /></AdminOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  )
}
