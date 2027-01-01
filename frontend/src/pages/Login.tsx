import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import { api } from '../services/api'
import { useAuth } from '../services/auth'
import { isValidEmail, isValidPassword, isValidUsername } from '../utils/helpers'
import toast from 'react-hot-toast'
import { useTranslation } from 'react-i18next'
import LanguageSwitcher from '../components/LanguageSwitcher'
import { getErrorMessage } from '../utils/getErrorMessage'

interface LoginFormData {
  newPassword?: string
  repeatPassword?: string
  email: string
  password: string
}

interface RegisterFormData {
  email: string
  username: string
  password: string
  confirmPassword: string
}

interface LoginProps {
  reauth?: boolean
  onAuthenticated?: () => void
  admin?: { email: string; signIn: (password: string) => Promise<void> }
}

export default function Login({ reauth = false, onAuthenticated, admin }: LoginProps) {
  const navigate = useNavigate()
  const { t, i18n } = useTranslation('auth')
  const [isLogin, setIsLogin] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [changing, setChanging] = useState(false)
  const [accessMessage, setAccessMessage] = useState('')
  const [loginError, setLoginError] = useState<unknown>(null)
  const [sessionExpired, setSessionExpired] = useState(() => !admin && sessionStorage.getItem('senpai-session-expired') === '1')
  const submitting = useRef(false)
  const { login, register } = useAuth()

  const loginForm = useForm<LoginFormData>({ defaultValues: { email: admin?.email ?? '', password: '' } })
  const registerForm = useForm<RegisterFormData>({ defaultValues: { email: '', username: '', password: '', confirmPassword: '' } })

  const inputClassName =
    'w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--card-glass)] px-4 py-3 text-sm text-[color:var(--text)] outline-none transition focus:border-[color:var(--border)] focus:ring-2 focus:ring-[color:var(--primary)]'

  const handleLogin = async (data: LoginFormData) => {
    if (submitting.current) return
    submitting.current = true
    setLoginError(null)
    setAccessMessage('')
    setIsLoading(true)
    try {
      if (changing) {
        await api.post('/auth/initial-password', {
          email: data.email, password: data.password, new_password: data.newPassword,
        })
        data.password = data.newPassword!
        setChanging(false)
        loginForm.reset({ email: data.email, password: '' })
      }
      if (admin) {
        await admin.signIn(data.password)
        return
      }
      await login(data.email, data.password)
      sessionStorage.removeItem('senpai-session-expired')
      setSessionExpired(false)
      toast.success(t('welcome'))
      const destination = sessionStorage.getItem('senpai-return-to')
      sessionStorage.removeItem('senpai-return-to')
      onAuthenticated?.()
      if (!reauth) navigate(destination?.startsWith('/') && !destination.startsWith('//') && !destination.startsWith('/login') ? destination : '/today')
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
      const lock = detail as { code?: string; reason?: string; until?: string }
      if (detail === 'password_change_required') {
        setChanging(true)
        setShowPassword(false)
      } else if (lock?.code === 'account_locked') {
        setAccessMessage([t('lockedAccount'), lock.until && t('lockedTo', { date: new Date(lock.until).toLocaleString(i18n.language) }),
          lock.reason].filter(Boolean).join(' '))
      } else if (detail === 'temporary_expired') setAccessMessage(t('firstExpired'))
      else if (changing) setAccessMessage(t('initialFailed'))
      else setLoginError(error)
    } finally {
      submitting.current = false
      setIsLoading(false)
    }
  }

  const handleRegister = async (data: RegisterFormData) => {
    if (data.password !== data.confirmPassword) {
      toast.error(t('passwordMismatch'))
      return
    }

    setIsLoading(true)
    try {
      await register(data.email, data.username, data.password)
      toast.success(t('accountCreated'))
      const destination = sessionStorage.getItem('senpai-return-to')
      sessionStorage.removeItem('senpai-return-to')
      onAuthenticated?.()
      if (!reauth) navigate(destination?.startsWith('/') && !destination.startsWith('//') && !destination.startsWith('/login') ? destination : '/today')
    } catch (error: any) {
      toast.error(getErrorMessage(error))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[image:var(--bg-image)] px-4 py-10">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-md items-center">
        <div className="w-full space-y-6 rounded-3xl border border-[color:var(--border)]/70 bg-[color:var(--card-glass)] p-8 shadow-2xl backdrop-blur-md">
          <div className="flex justify-end"><LanguageSwitcher compact /></div>
          <div className="space-y-2 text-center">
            <h1 className="bg-[image:var(--primary-gradient)] bg-clip-text text-4xl font-extrabold tracking-tight text-transparent">
              SenpaiAI
            </h1>
            <p className="text-sm text-[color:var(--text-muted)]">{admin ? t('adminAi:adminSignIn') : t('tagline')}</p>
          </div>

          {!admin && !reauth && <div className="rounded-full bg-[color:var(--bg-elevated)] p-1">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => { setIsLogin(true); setLoginError(null); setChanging(false); setAccessMessage(''); loginForm.reset(); registerForm.reset(); setShowPassword(false); setShowConfirmPassword(false) }}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  isLogin
                    ? 'bg-[color:var(--primary)] text-[color:var(--primary-contrast)] shadow-sm'
                    : 'text-[color:var(--text-muted)] hover:bg-[color:var(--card-glass)] hover:text-[color:var(--text)]'
                }`}
              >
                {t('signInTab')}
              </button>
              <button
                type="button"
                onClick={() => { setIsLogin(false); setLoginError(null); setChanging(false); setAccessMessage(''); loginForm.reset(); registerForm.reset(); setShowPassword(false); setShowConfirmPassword(false) }}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  !isLogin
                    ? 'bg-[color:var(--primary)] text-[color:var(--primary-contrast)] shadow-sm'
                    : 'text-[color:var(--text-muted)] hover:bg-[color:var(--card-glass)] hover:text-[color:var(--text)]'
                }`}
              >
                {t('signUpTab')}
              </button>
            </div>
          </div>}

          <AnimatePresence mode="wait">
            {isLogin ? (
              <motion.form
                key="login-form" autoComplete="on"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                onSubmit={loginForm.handleSubmit(handleLogin)}
                className="space-y-5"
              >
                {accessMessage && <p role="alert" className="break-words text-sm font-semibold text-[color:var(--text)]">{accessMessage}</p>}
                {changing && <p role="status" className="text-sm text-[color:var(--text)]">{t('firstPassword')}</p>}
                {Boolean(loginError) && (
                  <p role="alert" className="rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-3 text-sm text-[color:var(--text)]">
                    {admin && (loginError as { response?: { status?: number } }).response?.status === 401
                      ? t('adminAi:adminLoginInvalid')
                      : getErrorMessage(loginError)}
                  </p>
                )}
                {sessionExpired && !loginError && (
                  <p role="status" className="rounded-xl bg-[color:var(--accent)] p-3 text-sm">
                    {t('errors:unauthorized')}
                  </p>
                )}
                <div>
                  <label htmlFor="login-email" className="mb-2 block text-sm font-medium text-[color:var(--text)]">
                    {t('email')}
                  </label>
                  <input
                    {...loginForm.register('email', {
                      required: 'validation.emailRequired',
                      validate: (value) => isValidEmail(value) || 'validation.emailInvalid'
                    })}
                    id="login-email" autoComplete="username" type="email"
                    readOnly={Boolean(admin)} value={admin?.email}
                    className={inputClassName}
                    placeholder={t('emailPlaceholder')}
                  />
                  {loginForm.formState.errors.email && (
                    <p className="mt-1 text-sm text-red-600">
                      {t(loginForm.formState.errors.email.message || '')}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="login-password" className="mb-2 block text-sm font-medium text-[color:var(--text)]">
                    {t('password')}
                  </label>
                  <div className="relative">
                    <input
                      {...loginForm.register('password', {
                        required: 'validation.passwordRequired'
                      })}
                      id="login-password" autoComplete="current-password" type={showPassword ? 'text' : 'password'}
                      className={`${inputClassName} pr-11`}
                      placeholder={t('passwordPlaceholder')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-[color:var(--text-muted)] transition hover:text-[color:var(--primary)]"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-sm text-red-600">
                      {t(loginForm.formState.errors.password.message || '')}
                    </p>
                  )}
                </div>
                {changing && <>
                  <label className="block">{t('newPasswordLabel')}
                    <input className={inputClassName} type="password" autoComplete="new-password"
                      {...loginForm.register('newPassword', { required: 'validation.passwordRequired',
                        validate: value => !isValidPassword(value || '') ? 'validation.passwordMin'
                          : value === loginForm.getValues('password') ? 'chooseDifferent'
                          : new TextEncoder().encode(value).length <= 72 || 'initialTooLong' })} />
                    {loginForm.formState.errors.newPassword && <span role="alert">{t(loginForm.formState.errors.newPassword.message || '')}</span>}
                  </label>
                  <label className="block">{t('confirmPassword')}
                    <input className={inputClassName} type="password" autoComplete="new-password"
                      {...loginForm.register('repeatPassword', { required:'validation.confirmRequired',
                        validate: value => value === loginForm.getValues('newPassword') || 'passwordMismatch' })} />
                    {loginForm.formState.errors.repeatPassword && <span role="alert">{t(loginForm.formState.errors.repeatPassword.message || '')}</span>}
                  </label>
                </>}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex w-full items-center justify-center rounded-xl bg-[image:var(--primary-gradient)] px-4 py-3 text-sm font-bold text-[color:var(--primary-contrast)] shadow-md transition hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {t('signingIn')}
                    </>
                  ) : (
                    changing ? t('replacePassword') : t('signIn')
                  )}
                </button>
              </motion.form>
            ) : (
              <motion.form
                key="register-form" autoComplete="off"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                onSubmit={registerForm.handleSubmit(handleRegister)}
                className="space-y-5"
              >
                <div>
                  <label htmlFor="register-email" className="mb-2 block text-sm font-medium text-[color:var(--text)]">
                    {t('email')}
                  </label>
                  <input
                    {...registerForm.register('email', {
                      required: 'validation.emailRequired',
                      validate: (value) => isValidEmail(value) || 'validation.emailInvalid'
                    })}
                    id="register-email" autoComplete="email" type="email"
                    className={inputClassName}
                    placeholder={t('emailPlaceholder')}
                  />
                  {registerForm.formState.errors.email && (
                    <p className="mt-1 text-sm text-red-600">
                      {t(registerForm.formState.errors.email.message || '')}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="register-username" className="mb-2 block text-sm font-medium text-[color:var(--text)]">
                    {t('username')}
                  </label>
                  <input
                    {...registerForm.register('username', {
                      required: 'validation.usernameRequired',
                      validate: (value) => isValidUsername(value) || 'validation.usernameInvalid'
                    })}
                    id="register-username" autoComplete="username" type="text"
                    className={inputClassName}
                    placeholder={t('usernamePlaceholder')}
                  />
                  {registerForm.formState.errors.username && (
                    <p className="mt-1 text-sm text-red-600">
                      {t(registerForm.formState.errors.username.message || '')}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="register-password" className="mb-2 block text-sm font-medium text-[color:var(--text)]">
                    {t('password')}
                  </label>
                  <div className="relative">
                    <input
                      {...registerForm.register('password', {
                        required: 'validation.passwordRequired',
                        validate: (value) => isValidPassword(value) || 'validation.passwordMin'
                      })}
                      id="register-password" autoComplete="new-password" type={showPassword ? 'text' : 'password'}
                      className={`${inputClassName} pr-11`}
                      placeholder={t('newPasswordPlaceholder')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? t('hidePassword') : t('showPassword')}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-[color:var(--text-muted)] transition hover:text-[color:var(--primary)]"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {registerForm.formState.errors.password && (
                    <p className="mt-1 text-sm text-red-600">
                      {t(registerForm.formState.errors.password.message || '')}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="register-confirm-password" className="mb-2 block text-sm font-medium text-[color:var(--text)]">
                    {t('confirmPassword')}
                  </label>
                  <div className="relative">
                    <input
                      {...registerForm.register('confirmPassword', {
                        required: 'validation.confirmRequired'
                      })}
                      id="register-confirm-password" autoComplete="new-password" type={showConfirmPassword ? 'text' : 'password'}
                      className={`${inputClassName} pr-11`}
                      placeholder={t('confirmPlaceholder')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? t('hidePassword') : t('showPassword')}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-[color:var(--text-muted)] transition hover:text-[color:var(--primary)]"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {registerForm.formState.errors.confirmPassword && (
                    <p className="mt-1 text-sm text-red-600">
                      {t(registerForm.formState.errors.confirmPassword.message || '')}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex w-full items-center justify-center rounded-xl bg-[image:var(--primary-gradient)] px-4 py-3 text-sm font-bold text-[color:var(--primary-contrast)] shadow-md transition hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {t('creatingAccount')}
                    </>
                  ) : (
                    t('signUp')
                  )}
                </button>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

