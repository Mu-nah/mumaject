import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster, toast } from 'react-hot-toast'
import { FileText, Send, FolderOpen, RefreshCw, Moon, Sun, FilePenLine, Building2 } from 'lucide-react'
import Converter from './pages/Converter'
import SendDocument from './pages/SendDocument'
import Templates from './pages/Templates'
import Submissions from './pages/Submissions'
import SignInvite from './pages/SignInvite'
import EditDocument from './pages/EditDocument'
import CreateWorkspace from './pages/CreateWorkspace'
import {
  dsGoogleAuth,
  dsLogin,
  dsSignup,
  ensureDefaultWorkspace,
  getActiveWorkspaceId,
  getCurrentIdentity,
  listWorkspaces,
  saveWorkspaces,
  setActiveWorkspaceId,
} from './utils/api'

const SIGNING_PAGES = [
  { id: 'templates', label: 'Templates', icon: FolderOpen, component: Templates },
  { id: 'send', label: 'Send Document', icon: Send, component: SendDocument },
  { id: 'submissions', label: 'Submissions', icon: RefreshCw, component: Submissions },
]

function DocSigning({ activeSigningPage, setActiveSigningPage, identity, onRequireAuth }) {
  const CurrentSigningPage = SIGNING_PAGES.find((page) => page.id === activeSigningPage)?.component ?? Templates

  return (
    <div className="mt-2 space-y-3 lg:mt-3 lg:space-y-4">
      <div className="rounded-2xl border border-sage-100 bg-sage-50/70 p-2 dark:border-sage-800 dark:bg-sage-900/25 sm:p-3">
        <div className="flex flex-col gap-2">
          <nav className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-auto">
            {SIGNING_PAGES.map((page) => {
              const Icon = page.icon
              const isActive = activeSigningPage === page.id
              return (
                <button
                  key={page.id}
                  onClick={() => setActiveSigningPage(page.id)}
                  className={
                    isActive
                      ? 'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sage-600 px-3 py-2 text-sm font-semibold text-white'
                      : 'inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sage-200 bg-white px-3 py-2 text-sm font-semibold text-sage-700 hover:bg-sage-50 dark:border-sage-700 dark:bg-ink-700 dark:text-sage-200 dark:hover:bg-ink-600'
                  }
                >
                  <Icon className="h-4 w-4" />
                  {page.label}
                </button>
              )
            })}
          </nav>
        </div>
      </div>
      <CurrentSigningPage identity={identity} onRequireAuth={onRequireAuth} />
    </div>
  )
}

const PAGES = [
  { id: 'signing', label: 'Doc Signing', icon: FolderOpen, component: DocSigning },
  { id: 'editor', label: 'Edit Document', icon: FilePenLine, component: EditDocument },
  { id: 'converter', label: 'Doc Converter', icon: FileText, component: Converter },
]

const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client'

const loadGoogleScript = () =>
  new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) {
      resolve()
      return
    }

    const existing = document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`)
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('Failed to load Google script')), { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = GOOGLE_SCRIPT_URL
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Failed to load Google script'))
    document.head.appendChild(script)
  })

export default function App() {
  const isSignerPath = window.location.pathname.startsWith('/sign/')
  if (isSignerPath) return <SignInvite />

  const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
  const [activePage, setActivePage] = useState('signing')
  const [activeSigningPage, setActiveSigningPage] = useState('templates')
  const [identity, setIdentity] = useState(() => getCurrentIdentity())
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authMode, setAuthMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [theme, setTheme] = useState(() => {
    const stored = localStorage.getItem('theme')
    if (stored === 'light' || stored === 'dark') return stored
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  const googleButtonRef = useRef(null)
  const workspaceMenuRef = useRef(null)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [workspaceItems, setWorkspaceItems] = useState([])
  const [activeWorkspaceId, setActiveWorkspace] = useState(null)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('theme', theme)
  }, [theme])

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  const openAuth = (mode = 'login') => {
    setAuthMode(mode)
    setAuthModalOpen(true)
    setWorkspaceMenuOpen(false)
  }

  const refreshWorkspaceMenu = useCallback(() => {
    const items = listWorkspaces()
    setWorkspaceItems(items)
    setActiveWorkspace(getActiveWorkspaceId() || items[0]?.id || null)
  }, [])

  const switchWorkspace = (workspaceId) => {
    if (!workspaceId) return
    const updated = listWorkspaces().map((item) => ({ ...item, active: item.id === workspaceId }))
    saveWorkspaces(updated)
    setActiveWorkspaceId(workspaceId)
    setWorkspaceItems(updated)
    setActiveWorkspace(workspaceId)
    setWorkspaceMenuOpen(false)
  }

  const closeAuthModal = () => {
    setAuthModalOpen(false)
    setEmail('')
    setPassword('')
    setName('')
    setAuthMode('login')
  }

  const handleGoogleCredential = useCallback(async (response) => {
    if (!response?.credential) {
      toast.error('Google sign-in failed')
      return
    }
    try {
      const result = await dsGoogleAuth(response.credential)
      setIdentity(getCurrentIdentity())
      ensureDefaultWorkspace(getCurrentIdentity())
      closeAuthModal()
      const migrated = result.data?.migrated_templates || 0
      if (migrated > 0) {
        toast.success(`Signed in with Google. ${migrated} template(s) moved to your profile.`)
      } else {
        toast.success('Signed in with Google')
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Google sign-in failed')
    }
  }, [])

  const handleSignup = async () => {
    if (!email.trim() || !password.trim()) {
      toast.error('Email and password are required')
      return
    }
    setAuthLoading(true)
    try {
      const response = await dsSignup({
        email: email.trim(),
        password: password.trim(),
        name: name.trim() || undefined,
      })
      setIdentity(getCurrentIdentity())
      ensureDefaultWorkspace(getCurrentIdentity())
      closeAuthModal()
      const migrated = response.data?.migrated_templates || 0
      if (migrated > 0) {
        toast.success(`Account created. ${migrated} template(s) moved to your profile.`)
      } else {
        toast.success('Account created')
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Signup failed')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      toast.error('Email and password are required')
      return
    }
    setAuthLoading(true)
    try {
      await dsLogin({ email: email.trim(), password: password.trim() })
      setIdentity(getCurrentIdentity())
      ensureDefaultWorkspace(getCurrentIdentity())
      closeAuthModal()
      toast.success('Signed in')
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Login failed')
    } finally {
      setAuthLoading(false)
    }
  }

  useEffect(() => {
    if (identity.mode === 'profile') {
      ensureDefaultWorkspace(identity)
    }
    refreshWorkspaceMenu()
  }, [identity, refreshWorkspaceMenu])

  useEffect(() => {
    const onPointerDown = (event) => {
      if (!workspaceMenuRef.current) return
      if (!workspaceMenuRef.current.contains(event.target)) {
        setWorkspaceMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [identity])

  useEffect(() => {
    let cancelled = false
    if (!authModalOpen || identity.mode === 'profile') return undefined
    if (!googleClientId || !googleButtonRef.current) return undefined

    const setupGoogleButton = async () => {
      try {
        await loadGoogleScript()
        if (cancelled || !googleButtonRef.current || !window.google?.accounts?.id) return
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: handleGoogleCredential,
        })
        googleButtonRef.current.innerHTML = ''
        window.google.accounts.id.renderButton(googleButtonRef.current, {
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: 280,
        })
      } catch {
        // Optional auth path; keep email/password auth available.
      }
    }

    setupGoogleButton()
    return () => {
      cancelled = true
    }
  }, [authModalOpen, googleClientId, handleGoogleCredential, identity.mode])

  const CurrentPage = PAGES.find((page) => page.id === activePage)?.component ?? Templates
  const isDark = useMemo(() => theme === 'dark', [theme])
  const isWorkspacePage = activePage === 'workspace'

  return (
    <div className="min-h-screen bg-gradient-to-b from-ink-50 via-ink-50 to-ink-100/70 text-ink-700 transition-colors dark:from-ink-800 dark:via-ink-800 dark:to-ink-700 dark:text-ink-100">
      <Toaster position="top-right" toastOptions={{ style: isDark ? { background: '#2b3342', color: '#eceff3' } : {} }} />
      <header className="relative z-30 border-b border-ink-100 bg-white/90 backdrop-blur dark:border-ink-600 dark:bg-ink-700/90">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-3 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(180px,1fr)_auto_auto] lg:gap-4 lg:px-8">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <img src="/muma-suite-logo.svg" alt="Muma Office logo" className="h-12 w-auto object-contain sm:h-16 lg:h-20" />
              <div className="min-w-0">
                <p className="font-display text-base font-bold sm:text-lg lg:text-xl">
                  <span className={theme === 'dark' ? 'text-white' : 'text-black'}>Muma </span>
                  <span className="text-sage-600 dark:text-sage-400">Office</span>
                </p>
                <p className={theme === 'dark' ? 'hidden text-xs text-sage-300 sm:block sm:text-sm' : 'hidden text-xs text-ink-500 sm:block sm:text-sm'}>
                  One suite, endless possiblities
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-start lg:justify-end">
            <div className="relative" ref={workspaceMenuRef}>
              <button
                onClick={() => {
                  refreshWorkspaceMenu()
                  setWorkspaceMenuOpen((prev) => !prev)
                }}
                className={workspaceMenuOpen || activePage === 'workspace' ? 'btn-primary px-2.5' : 'btn-secondary px-2.5'}
                title="Workspace"
                aria-label="Workspace"
                aria-expanded={workspaceMenuOpen}
              >
                <Building2 className="h-4 w-4" />
              </button>

              {workspaceMenuOpen && (
                <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-ink-200 bg-white p-2 shadow-2xl dark:border-ink-600 dark:bg-ink-700">
                  <p className="px-2 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-ink-400">Workspaces</p>

                  {workspaceItems.length === 0 ? (
                    <p className="px-2 py-2 text-sm text-ink-500">No workspace yet</p>
                  ) : (
                    <div className="space-y-1">
                      {workspaceItems.map((workspace) => {
                        const isActive = workspace.id === activeWorkspaceId
                        return (
                          <button
                            key={workspace.id}
                            onClick={() => switchWorkspace(workspace.id)}
                            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${
                              isActive
                                ? 'bg-sage-50 text-sage-700 dark:bg-sage-900/30 dark:text-sage-300'
                                : 'text-ink-600 hover:bg-ink-50 dark:text-ink-100 dark:hover:bg-ink-600'
                            }`}
                          >
                            <span className="truncate">{workspace.name}</span>
                            {isActive ? <span className="ml-2 text-xs font-semibold">Active</span> : null}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  <button
                    onClick={() => {
                      setActivePage('workspace')
                      setWorkspaceMenuOpen(false)
                    }}
                    className="mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-600 transition hover:bg-ink-50 dark:text-ink-100 dark:hover:bg-ink-600"
                  >
                    <Building2 className="h-4 w-4" />
                    Create New Workspace
                  </button>

                  <div className="my-2 h-px bg-ink-100 dark:bg-ink-600" />

                  <button
                    onClick={() => {
                      toggleTheme()
                      setWorkspaceMenuOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-600 transition hover:bg-ink-50 dark:text-ink-100 dark:hover:bg-ink-600"
                  >
                    {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    Theme: {theme === 'dark' ? 'Light' : 'Dark'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main
        className={
          isWorkspacePage
            ? 'mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8'
            : 'mx-auto grid max-w-7xl gap-4 px-4 pb-8 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-8'
        }
      >
        {!isWorkspacePage && (
          <aside className="rounded-2xl border border-ink-100 bg-white/85 p-2 backdrop-blur dark:border-ink-600 dark:bg-ink-700/65 lg:sticky lg:top-4">
            <nav className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1">
              {PAGES.map((page) => {
                const Icon = page.icon
                const isActive = activePage === page.id

                return (
                  <button
                    key={page.id}
                    onClick={() => setActivePage(page.id)}
                    className={isActive ? 'btn-primary w-full justify-start' : 'btn-secondary w-full justify-start'}
                  >
                    <Icon className="h-4 w-4" />
                    {page.label}
                  </button>
                )
              })}
            </nav>

          </aside>
        )}

        <section className="min-w-0">
          {activePage === 'workspace' ? (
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
        </section>
      </main>

      {authModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-ink-900/55 px-3 py-6 backdrop-blur-sm sm:px-4">
          <div className="mx-auto flex min-h-full w-full max-w-lg items-center justify-center">
            <div className="w-full rounded-3xl border border-ink-100 bg-white p-4 shadow-2xl dark:border-ink-600 dark:bg-ink-700 sm:p-7">
              <div className="mb-4 inline-flex rounded-xl border border-ink-200 bg-ink-50 p-1 dark:border-ink-500 dark:bg-ink-800">
              <button
                onClick={() => setAuthMode('login')}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${authMode === 'login' ? 'bg-white text-ink-800 shadow-sm dark:bg-ink-700 dark:text-ink-100' : 'text-ink-500'}`}
              >
                Login
              </button>
              <button
                onClick={() => setAuthMode('signup')}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${authMode === 'signup' ? 'bg-white text-ink-800 shadow-sm dark:bg-ink-700 dark:text-ink-100' : 'text-ink-500'}`}
              >
                Sign Up
              </button>
              </div>

              <h2 className="font-display text-xl font-semibold text-ink-800 dark:text-ink-100 sm:text-2xl">
                {authMode === 'signup' ? 'Create your account' : 'Welcome back'}
              </h2>
              <p className="mt-2 text-sm leading-6 text-ink-500 dark:text-ink-300">
                Optional profile: save templates and submissions to your account. Guests can continue without saving to a profile.
              </p>

            {googleClientId ? (
              <div className="mt-5 rounded-xl border border-ink-100 bg-ink-50/70 p-3 dark:border-ink-600 dark:bg-ink-800/50">
                <div className="flex w-full justify-center">
                  <div ref={googleButtonRef} className="min-h-[40px]" />
                </div>
              </div>
            ) : null}

              <div className="mt-5 flex items-center gap-2 text-xs text-ink-300">
                <span className="h-px flex-1 bg-ink-200 dark:bg-ink-600" />
                <span>or use email</span>
                <span className="h-px flex-1 bg-ink-200 dark:bg-ink-600" />
              </div>

              <form
                className="mt-5 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (authMode === 'signup') {
                    handleSignup()
                    return
                  }
                  handleLogin()
                }}
              >
                {authMode === 'signup' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-400">Name (optional)</label>
                    <input
                      className="input"
                      placeholder="e.g. Jane Doe"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-400">Email</label>
                  <input
                    className="input"
                    placeholder="you@example.com"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink-400">Password</label>
                  <input
                    className="input"
                    placeholder="Enter password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>

                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button type="button" onClick={closeAuthModal} className="btn-secondary w-full justify-center">
                    Close
                  </button>
                  {authMode === 'signup' ? (
                    <button type="submit" className="btn-primary w-full justify-center" disabled={authLoading}>
                      {authLoading ? 'Creating...' : 'Sign Up'}
                    </button>
                  ) : (
                    <button type="submit" className="btn-primary w-full justify-center" disabled={authLoading}>
                      {authLoading ? 'Signing in...' : 'Login'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setAuthMode((prev) => (prev === 'login' ? 'signup' : 'login'))}
                  className="w-full rounded-xl px-3 py-2 text-sm font-medium text-ink-500 underline-offset-2 transition hover:text-ink-700 hover:underline dark:text-ink-300 dark:hover:text-ink-100"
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
