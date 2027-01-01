import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  FileText,
  FolderKanban,
  GitPullRequest,
  Handshake,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareMore,
  Moon,
  Settings,
  Shield,
  Sparkles,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { api } from '../api'
import { useAuth } from '../context/AuthContext'
import type { NotificationItem } from '../types'

interface NavItem {
  label: string
  to: string
  icon: React.ReactNode
  badge?: number
}

export function Layout() {
  const { user, logout, dark, toggleDark } = useAuth()
  const nav = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    let active = true
    const fetchUnread = async () => {
      try {
        const notes = await api<NotificationItem[]>('/notifications')
        if (active) setUnread(notes.filter((n) => !n.is_read).length)
      } catch {
        // ignore
      }
    }
    fetchUnread()
    const id = setInterval(fetchUnread, 25000)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [])

  if (!user) return null

  const getNavItems = (): NavItem[] => {
    if (user.role === 'Admin') {
      return [
        { label: 'Admin Overview', to: '/dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
        { label: 'User Management', to: '/admin/users', icon: <Users className="h-4 w-4" /> },
        { label: 'Project Management', to: '/projects', icon: <FolderKanban className="h-4 w-4" /> },
        { label: 'Approvals', to: '/approvals', icon: <CheckCircle2 className="h-4 w-4" /> },
        { label: 'Deliverables', to: '/deliverables', icon: <Briefcase className="h-4 w-4" /> },
        { label: 'Project Allocation', to: '/admin/allocation', icon: <GitPullRequest className="h-4 w-4" /> },
        { label: 'Project Managers', to: '/admin/managers', icon: <UserCheck className="h-4 w-4" /> },
        { label: 'Partners', to: '/admin/partners', icon: <Handshake className="h-4 w-4" /> },
        { label: 'Role & Permissions', to: '/admin/permissions', icon: <Shield className="h-4 w-4" /> },
        { label: 'Activity Logs', to: '/admin/logs', icon: <Activity className="h-4 w-4" /> },
        { label: 'Reports & Analytics', to: '/admin/analytics', icon: <BarChart3 className="h-4 w-4" /> },
        { label: 'Settings', to: '/settings', icon: <Settings className="h-4 w-4" /> },
      ]
    }
    if (user.role === 'Project Manager') {
      return [
        { label: 'Overview', to: '/dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
        { label: 'Assigned Projects', to: '/projects', icon: <FolderKanban className="h-4 w-4" /> },
        { label: 'New Review Requests', to: '/projects?status=Under+Project+Manager+Review', icon: <ClipboardList className="h-4 w-4" /> },
        { label: 'Approvals', to: '/approvals', icon: <CheckCircle2 className="h-4 w-4" /> },
        { label: 'Deliverables', to: '/deliverables', icon: <Briefcase className="h-4 w-4" /> },
        { label: 'Revision Requests', to: '/projects?status=Revision+Requested', icon: <MessageSquareMore className="h-4 w-4" /> },
        { label: 'Approved Projects', to: '/projects?status=Approved', icon: <CheckCircle2 className="h-4 w-4" /> },
        { label: 'Documents', to: '/documents', icon: <FileText className="h-4 w-4" /> },
        { label: 'Notifications', to: '/notifications', icon: <Bell className="h-4 w-4" />, badge: unread },
        { label: 'Profile', to: '/settings', icon: <Settings className="h-4 w-4" /> },
      ]
    }
    if (user.role === 'Partner') {
      return [
        { label: 'Partner Overview', to: '/dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
        { label: 'Submit Project', to: '/projects/new', icon: <FilePlus2 className="h-4 w-4" /> },
        { label: 'My Projects', to: '/projects', icon: <FolderKanban className="h-4 w-4" /> },
        { label: 'Assigned Managers', to: '/managers', icon: <UserCheck className="h-4 w-4" /> },
        { label: 'Project Documents', to: '/documents', icon: <FileText className="h-4 w-4" /> },
        { label: 'Deliverables', to: '/deliverables', icon: <Briefcase className="h-4 w-4" /> },
        { label: 'Notifications', to: '/notifications', icon: <Bell className="h-4 w-4" />, badge: unread },
        { label: 'Profile', to: '/settings', icon: <Settings className="h-4 w-4" /> },
      ]
    }
    return [
      { label: 'Dashboard', to: '/dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
      { label: 'Create New Project', to: '/projects/new', icon: <FilePlus2 className="h-4 w-4" /> },
      { label: 'My Projects', to: '/projects', icon: <FolderKanban className="h-4 w-4" /> },
      { label: 'AI Analysis', to: '/analysis', icon: <Sparkles className="h-4 w-4" /> },
      { label: 'Documents', to: '/documents', icon: <FileText className="h-4 w-4" /> },
      { label: 'Clarifications', to: '/clarifications', icon: <MessageSquareMore className="h-4 w-4" /> },
      { label: 'Notifications', to: '/notifications', icon: <Bell className="h-4 w-4" />, badge: unread },
      { label: 'Profile & Settings', to: '/settings', icon: <Settings className="h-4 w-4" /> },
    ]
  }

  const navItems = getNavItems()
  const handleLogout = () => {
    logout()
    nav('/login')
  }

  const SidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-200">
      <div className="flex items-center justify-between px-5 py-5">
        <Link to="/dashboard" className="flex items-center gap-2.5" onClick={() => setSidebarOpen(false)}>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-teal-500 text-sm font-bold text-white shadow">
            B
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-white">BriefReady</p>
            <p className="text-[11px] font-medium text-indigo-300/90">{user.role} Workspace</p>
          </div>
        </Link>
        <button
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-navy-800 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/dashboard' || item.to === '/projects'}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                isActive
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-navy-800 hover:text-white'
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              {item.icon}
              <span>{item.label}</span>
            </span>
            {item.badge && item.badge > 0 ? (
              <span className="rounded-full bg-teal-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-navy-800 p-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-700 text-xs font-semibold text-white">
            {user.name
              .split(' ')
              .map((w) => w[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{user.name}</p>
            <p className="truncate text-xs text-slate-400">{user.email}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleDark}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-navy-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-navy-700"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {dark ? 'Light' : 'Dark'}
          </button>
          <button
            onClick={handleLogout}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-navy-800 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-950/60"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-[#f6f7fb] dark:bg-[#0b1026]">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{SidebarContent}</aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64 shrink-0">{SidebarContent}</div>
          <div className="flex-1 bg-navy-950/60" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-[#101631]/90 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden items-center gap-2 rounded-full border border-lavender-200 bg-lavender-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300 sm:inline-flex">
              <Sparkles className="h-3 w-3" />
              Demonstration Mode · Rule-Based AI Engine
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/notifications"
              className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-teal-500" />
              )}
            </Link>
            <Link
              to="/settings"
              className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-blue-300"
            >
              {user.role}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
