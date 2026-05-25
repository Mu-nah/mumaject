import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AppToaster from './components/AppToaster'
import ConfirmDialog from './components/ConfirmDialog'
import toast from './utils/toast'
import {
  FileText, Send, FolderOpen, RefreshCw, FilePenLine,
  Building2, Brain, Eye, EyeOff, LogOut, LogIn, Moon, Sun, ChevronDown, Mic, Sparkles,
} from 'lucide-react'
import AiTools from './pages/AiTools'
import RecordingSharePage from './pages/RecordingSharePage'
import Converter from './pages/Converter'
import Pricing from './pages/Pricing'
import Record from './pages/Record'
import SendDocument from './pages/SendDocument'
import Templates from './pages/Templates'
import Submissions from './pages/Submissions'
import SignInvite from './pages/SignInvite'
import EditDocument from './pages/EditDocument'
import CreateWorkspace from './pages/CreateWorkspace'
import {
  ensureDefaultWorkspace,
  getActiveWorkspaceId,
  getCurrentGuestId,
  listWorkspaces,
  saveWorkspaces,
  setActiveWorkspaceId,
} from './utils/api'
import {
  supabase,
  sbSignUp,
  sbSignIn,
  sbSignInWithGoogle,
  sbSignOut,
  sessionToIdentity,
} from './utils/supabase'

/* ── Signing sub-pages ── */
const SIGNING_PAGES = [
  { id: 'templates',    label: 'Templates',      icon: FolderOpen, component: Templates    },
  { id: 'send',         label: 'Send Document',  icon: Send,        component: SendDocument },
  { id: 'submissions',  label: 'Submissions',    icon: RefreshCw,   component: Submissions  },
]

function DocSigning({ activeSigningPage, setActiveSigningPage, identity, onRequireAuth }) {
  const CurrentSigningPage =
    SIGNING_PAGES.find((p) => p.id === activeSigningPage)?.component ?? Templates

  return (
    <div className="mt-2 space-y-4">
      <div className="rounded-2xl border border-border bg-secondary/40 p-2">
        <nav className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          {SIGNING_PAGES.map((page) => {
            const Icon = page.icon
            const isActive = activeSigningPage === page.id
            return (
              <button
                key={page.id}
                onClick={() => setActiveSigningPage(page.id)}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-smooth ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-soft'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
                {page.label}
              </button>
            )
          })}
        </nav>
      </div>
      <CurrentSigningPage identity={identity} onRequireAuth={onRequireAuth} />
    </div>
  )
}

/* ── Top-level pages ── */
const PAGES = [
  { id: 'signing',   label: 'Doc Signing',    icon: FolderOpen,  component: DocSigning    },
  { id: 'editor',    label: 'Edit Document',  icon: FilePenLine, component: EditDocument  },
  { id: 'converter', label: 'Doc Converter',  icon: FileText,    component: Converter     },
  { id: 'recorder',  label: 'Recorder',       icon: Mic,         component: Record        },
  { id: 'ai-tools',  label: 'Doc GPT',        icon: Brain,       component: AiTools       },
  { id: 'pricing',   label: 'Pricing',        icon: Sparkles,    component: Pricing       },
]

/* ── Google auth helper ── */
const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client'
const loadGoogleScript = () =>
  new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) { resolve(); return }
    const existing = document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`)
    if (existing) {
      existing.addEventListener('load', resolve, { once: true })
      existing.addEventListener('error', () => reject(new Error('Failed to load Google script')), { once: true })
      return
    }
    const script = document.createElement('script')
    script.src = GOOGLE_SCRIPT_URL
    script.async = true
    script.defer = true
    script.onload = resolve
    script.onerror = () => reject(new Error('Failed to load Google script'))
    document.head.appendChild(script)
  })

/* ── Workspace dropdown content (shared between desktop + mobile) ── */
function WorkspaceMenu({
  identity, workspaceItems, activeWorkspaceId,
  onSwitch, onManage, onLogout, onSignIn,
}) {
  return (
    <>
      {identity.mode === 'profile' && (
        <div className="mb-1 border-b border-border px-3 pb-3 pt-2">
          <p className="truncate text-sm font-semibold text-foreground">
            {identity.user?.name || identity.user?.email}
          </p>
          {identity.user?.name && (
            <p className="truncate text-xs text-muted-foreground">{identity.user.email}</p>
          )}
        </div>
      )}

      <p className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Workspaces
      </p>

      {workspaceItems.length === 0 ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">No workspace yet</p>
      ) : (
        <div className="max-h-48 space-y-0.5 overflow-y-auto">
          {workspaceItems.map((ws) => {
            const isActive = ws.id === activeWorkspaceId
            return (
              <button
                key={ws.id}
                onClick={() => onSwitch(ws.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-smooth ${
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : 'text-foreground hover:bg-secondary'
                }`}
              >
                <span className="truncate">{ws.name}</span>
                {isActive && <span className="ml-2 shrink-0 text-xs font-semibold">Active</span>}
              </button>
            )
          })}
        </div>
      )}

      <button
        onClick={onManage}
        className="mt-1.5 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground transition-smooth hover:bg-secondary"
      >
        <Building2 className="h-4 w-4" />
        Manage Workspaces
      </button>

      <div className="my-1.5 h-px bg-border" />

      {identity.mode === 'profile' ? (
        <button
          onClick={onLogout}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-destructive transition-smooth hover:bg-destructive/10"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      ) : (
        <button
          onClick={onSignIn}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-primary transition-smooth hover:bg-primary/10"
        >
          <LogIn className="h-4 w-4" />
          Sign In
        </button>
      )}
    </>
  )
}

/* ══════════════════════════════════════════
   Main App
══════════════════════════════════════════ */
export default function App() {
  /* Signer path is handled by a separate page */
  if (window.location.pathname.startsWith('/sign/')) return <SignInvite />
  if (window.location.pathname.startsWith('/share/recording/')) return <RecordingSharePage />

  const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()

  const guestId = useMemo(() => getCurrentGuestId(), [])

  /* ── State ── */
  const [activePage,        setActivePage]        = useState('signing')
  const [activeSigningPage, setActiveSigningPage]  = useState('templates')
  const [identity,          setIdentity]           = useState({ mode: 'guest', user: null, userId: guestId })
  const [authModalOpen,     setAuthModalOpen]      = useState(false)
  const [authMode,          setAuthMode]           = useState('login')
  const [email,             setEmail]              = useState('')
  const [password,          setPassword]           = useState('')
  const [name,              setName]               = useState('')
  const [authLoading,       setAuthLoading]        = useState(false)
  const [showPassword,      setShowPassword]       = useState(false)
  const [theme,             setTheme]              = useState(() => {
    const s = localStorage.getItem('theme')
    if (s === 'light' || s === 'dark') return s
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  const [workspaceMenuOpen, setWorkspaceMenuOpen]  = useState(false)
  const [workspaceItems,    setWorkspaceItems]     = useState([])
  const [activeWorkspaceId, setActiveWorkspace]    = useState(null)

  /* ── Refs ── */
  const googleButtonRef      = useRef(null)
  const desktopWsRef         = useRef(null)  // sidebar workspace container
  const mobileWsRef          = useRef(null)  // mobile top-bar workspace container

  /* ── Theme ── */
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('theme', theme)
  }, [theme])
  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  const isDark = useMemo(() => theme === 'dark', [theme])

  /* ── Supabase session listener ── */
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const id = sessionToIdentity(session, guestId)
      setIdentity(id)
      if (id.mode === 'profile') ensureDefaultWorkspace(id)
      refreshWorkspaceMenu()
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const id = sessionToIdentity(session, guestId)
      setIdentity(id)
      if (id.mode === 'profile') ensureDefaultWorkspace(id)
      refreshWorkspaceMenu()
    })
    return () => subscription.unsubscribe()
  }, [guestId]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Auth helpers ── */
  const openAuth = (mode = 'login') => {
    setAuthMode(mode)
    setAuthModalOpen(true)
    setWorkspaceMenuOpen(false)
  }
  const closeAuthModal = () => {
    setAuthModalOpen(false)
    setEmail(''); setPassword(''); setName('')
    setShowPassword(false); setAuthMode('login')
  }
  const handleLogout = async () => {
    await sbSignOut()
    setWorkspaceMenuOpen(false)
    toast.success('Signed out')
  }

  /* ── Workspace helpers ── */
  const refreshWorkspaceMenu = useCallback(() => {
    const items = listWorkspaces()
    setWorkspaceItems(items)
    setActiveWorkspace(getActiveWorkspaceId() || items[0]?.id || null)
  }, [])

  const switchWorkspace = (id) => {
    if (!id) return
    const updated = listWorkspaces().map((w) => ({ ...w, active: w.id === id }))
    saveWorkspaces(updated)
    setActiveWorkspaceId(id)
    setWorkspaceItems(updated)
    setActiveWorkspace(id)
    setWorkspaceMenuOpen(false)
  }

  useEffect(() => { refreshWorkspaceMenu() }, [refreshWorkspaceMenu])

  /* Listen for programmatic navigation from child pages */
  useEffect(() => {
    const handler = (e) => setActivePage(e.detail)
    window.addEventListener('navigate', handler)
    return () => window.removeEventListener('navigate', handler)
  }, [])

  /* Click-outside: close workspace menu if click is outside BOTH sidebar + mobile refs */
  useEffect(() => {
    const handler = (e) => {
      const inDesktop = desktopWsRef.current?.contains(e.target)
      const inMobile  = mobileWsRef.current?.contains(e.target)
      if (!inDesktop && !inMobile) setWorkspaceMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  /* ── Google One-Tap → Supabase ── */
  const handleGoogleCredential = useCallback(async (response) => {
    if (!response?.credential) { toast.error('Google sign-in failed'); return }
    try {
      const { error } = await sbSignInWithGoogle(response.credential)
      if (error) throw error
      closeAuthModal()
      toast.success('Signed in with Google')
    } catch (err) {
      toast.error(err?.message || 'Google sign-in failed')
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false
    if (!authModalOpen || identity.mode === 'profile') return
    if (!googleClientId || !googleButtonRef.current) return
    ;(async () => {
      try {
        await loadGoogleScript()
        if (cancelled || !googleButtonRef.current || !window.google?.accounts?.id) return
        window.google.accounts.id.initialize({ client_id: googleClientId, callback: handleGoogleCredential })
        googleButtonRef.current.innerHTML = ''
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 280,
        })
      } catch { /* optional auth path */ }
    })()
    return () => { cancelled = true }
  }, [authModalOpen, googleClientId, handleGoogleCredential, identity.mode])

  /* ── Form handlers ── */
  const handleSignup = async () => {
    if (!email.trim() || !password.trim()) { toast.error('Email and password are required'); return }
    setAuthLoading(true)
    try {
      const { error } = await sbSignUp(email.trim(), password.trim(), name.trim())
      if (error) throw error
      closeAuthModal()
      toast.success('Account created — check your email to confirm')
    } catch (err) {
      toast.error(err?.message || 'Signup failed')
    } finally { setAuthLoading(false) }
  }

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) { toast.error('Email and password are required'); return }
    setAuthLoading(true)
    try {
      const { error } = await sbSignIn(email.trim(), password.trim())
      if (error) throw error
      closeAuthModal()
      toast.success('Signed in')
    } catch (err) {
      toast.error(err?.message || 'Login failed')
    } finally { setAuthLoading(false) }
  }

  /* ── Derived ── */
  const isWorkspacePage  = activePage === 'workspace'
  const activeWsName     = workspaceItems.find((w) => w.id === activeWorkspaceId)?.name
  const CurrentPage      = PAGES.find((p) => p.id === activePage)?.component ?? Templates
  const wsMenuProps = {
    identity, workspaceItems, activeWorkspaceId,
    onSwitch: switchWorkspace,
    onManage: () => { setActivePage('workspace'); setWorkspaceMenuOpen(false) },
    onLogout: handleLogout,
    onSignIn: () => openAuth('login'),
  }

  /* ═══════════════════════════════════════
     Render
  ═══════════════════════════════════════ */
  return (
    <div className="min-h-screen flex bg-background text-foreground">
      <AppToaster />
      <ConfirmDialog />

      {/* ══ DESKTOP SIDEBAR ══ */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-border bg-card/60 fixed inset-y-0 left-0 z-30">

        {/* Logo */}
        <div className="flex h-16 items-center gap-3 border-b border-border px-5">
          <img src="/muma-suite-logo.svg" alt="Muma Office" className="h-9 w-auto object-contain" />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold leading-tight">
              Muma <span className="text-primary">Office</span>
            </p>
            <p className="text-xs text-muted-foreground whitespace-normal break-words">One suite, endless possibilities</p>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {PAGES.map((page) => {
            const Icon  = page.icon
            const isAct = activePage === page.id
            return (
              <button
                key={page.id}
                onClick={() => setActivePage(page.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-smooth ${
                  isAct
                    ? 'bg-primary text-primary-foreground shadow-soft'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {page.label}
              </button>
            )
          })}
        </nav>

        {/* User / Workspace section */}
        <div className="relative border-t border-border p-3" ref={desktopWsRef}>
          {identity.mode === 'profile' && (
            <div className="mb-2 flex items-center gap-3 px-2 py-1">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-hero text-sm font-semibold text-primary-foreground">
                {(identity.user?.name || identity.user?.email || 'U')[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{identity.user?.name || identity.user?.email}</p>
                {identity.user?.name && (
                  <p className="truncate text-xs text-muted-foreground">{identity.user.email}</p>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1">
            <button
              onClick={() => { refreshWorkspaceMenu(); setWorkspaceMenuOpen((p) => !p) }}
              className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-muted-foreground transition-smooth hover:bg-secondary"
            >
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{activeWsName || 'Workspace'}</span>
              <ChevronDown className="ml-auto h-3 w-3 shrink-0" />
            </button>
            <button onClick={toggleTheme} aria-label="Toggle theme"
              className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-secondary">
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {identity.mode === 'profile' ? (
              <button onClick={handleLogout} aria-label="Sign out"
                className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-secondary hover:text-destructive">
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <button onClick={() => openAuth('login')} aria-label="Sign in"
                className="rounded-lg p-1.5 text-muted-foreground transition-smooth hover:bg-secondary hover:text-primary">
                <LogIn className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Desktop workspace dropdown (pops upward) */}
          {workspaceMenuOpen && (
            <div className="absolute bottom-full left-3 right-3 z-50 mb-2 rounded-xl border border-border bg-card p-2 shadow-elegant">
              <WorkspaceMenu {...wsMenuProps} />
            </div>
          )}
        </div>
      </aside>

      {/* ══ CONTENT AREA ══ */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">

        {/* Mobile top bar */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-card/80 px-4 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2">
            <img src="/muma-suite-logo.svg" alt="Muma Office" className="h-8 w-auto" />
            <span className="font-display text-sm font-bold">
              Muma <span className="text-primary">Office</span>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={toggleTheme} aria-label="Toggle theme"
              className="rounded-lg p-2 text-muted-foreground transition-smooth hover:bg-secondary">
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <div className="relative" ref={mobileWsRef}>
              <button
                onClick={() => { refreshWorkspaceMenu(); setWorkspaceMenuOpen((p) => !p) }}
                aria-label="Workspace menu"
                className={`rounded-lg p-2 transition-smooth hover:bg-secondary ${workspaceMenuOpen ? 'bg-primary/10 text-primary' : 'text-muted-foreground'}`}
              >
                <Building2 className="h-4 w-4" />
              </button>
              {workspaceMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-border bg-card p-2 shadow-elegant">
                  <WorkspaceMenu {...wsMenuProps} />
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile scrollable tab nav */}
        <nav className="scrollbar-hide sticky top-14 z-30 flex gap-1 overflow-x-auto border-b border-border bg-card/50 p-2 lg:hidden">
          {PAGES.map((page) => {
            const Icon  = page.icon
            const isAct = activePage === page.id
            return (
              <button
                key={page.id}
                onClick={() => setActivePage(page.id)}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs transition-smooth ${
                  isAct ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {page.label}
              </button>
            )
          })}
        </nav>

        {/* Page content */}
        <main className="flex-1">
          <div className={activePage === 'editor' ? 'h-full' : 'mx-auto max-w-6xl px-4 pb-10 sm:px-6 lg:px-8'}>
            {isWorkspacePage ? (
              <CreateWorkspace
                key={`${identity.userId}-workspace`}
                identity={identity}
                onRequireAuth={openAuth}
                onNavigate={setActivePage}
              />
            ) : activePage === 'signing' ? (
              <DocSigning
                key={`${identity.userId}-signing`}
                activeSigningPage={activeSigningPage}
                setActiveSigningPage={setActiveSigningPage}
                identity={identity}
                onRequireAuth={openAuth}
              />
            ) : (
              <CurrentPage
                key={identity.userId}
                onNavigate={setActivePage}
                identity={identity}
                onRequireAuth={openAuth}
              />
            )}
          </div>
        </main>
      </div>

      {/* ══ AUTH MODAL ══ */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-ink-900/55 px-3 py-6 backdrop-blur-sm sm:px-4">
          <div className="mx-auto flex min-h-full w-full max-w-lg items-center justify-center">
            <div className="w-full rounded-3xl border border-border bg-card p-5 shadow-elegant sm:p-7">

              {/* Login / Sign Up tabs */}
              <div className="mb-5 inline-flex rounded-xl border border-border bg-secondary p-1">
                {['login', 'signup'].map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setAuthMode(mode)}
                    className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-smooth ${
                      authMode === mode
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {mode === 'login' ? 'Login' : 'Sign Up'}
                  </button>
                ))}
              </div>

              <h2 className="font-display text-xl font-semibold sm:text-2xl">
                {authMode === 'signup' ? 'Save to your profile' : 'Welcome back'}
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {authMode === 'signup'
                  ? 'Create a profile to keep your templates and submissions across sessions. Completely optional — the app works without one.'
                  : 'Sign in to access your saved templates and submission history.'}
              </p>

              {googleClientId && (
                <div className="mt-5 rounded-xl border border-border bg-secondary/40 p-3">
                  <div className="flex w-full justify-center">
                    <div ref={googleButtonRef} className="min-h-[40px]" />
                  </div>
                </div>
              )}

              <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>or use email</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <form
                className="mt-5 space-y-3"
                onSubmit={(e) => { e.preventDefault(); authMode === 'signup' ? handleSignup() : handleLogin() }}
              >
                {authMode === 'signup' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">Name (optional)</label>
                    <input className="input" placeholder="e.g. Jane Doe" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">Email</label>
                  <input className="input" placeholder="you@example.com" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">Password</label>
                  <div className="relative">
                    <input
                      className="input pr-10"
                      placeholder="Enter password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button type="button" onClick={closeAuthModal} className="btn-secondary w-full justify-center">
                    Close
                  </button>
                  <button type="submit" className="btn-primary w-full justify-center" disabled={authLoading}>
                    {authLoading
                      ? (authMode === 'signup' ? 'Creating...' : 'Signing in...')
                      : (authMode === 'signup' ? 'Sign Up'     : 'Login')}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setAuthMode((m) => (m === 'login' ? 'signup' : 'login'))}
                  className="w-full rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground underline-offset-2 transition-smooth hover:text-foreground hover:underline"
                >
                  {authMode === 'login' ? "Don't have an account? Sign Up" : 'Already have an account? Login'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
