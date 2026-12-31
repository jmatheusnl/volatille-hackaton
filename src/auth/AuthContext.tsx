import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { AuthContext, type AuthContextValue } from './AuthContextState'
import {
  accessToken,
  configureCognito,
  confirmPasswordReset,
  confirmSignupWithCognito,
  currentCognitoUser,
  isCognitoConfigured,
  loginWithCognito,
  logoutCognito,
  requestPasswordReset,
  resendSignupCode,
  signupWithCognito,
  type CognitoUser,
} from './cognito'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CognitoUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const refreshUser = useCallback(async () => {
    const current = await currentCognitoUser()
    setUser(current)
    return current
  }, [])

  useEffect(() => {
    configureCognito()
    void (async () => {
      try {
        await refreshUser()
      } catch {
        setAuthError(
          'Não foi possível restaurar sua sessão. Entre novamente para continuar.',
        )
      } finally {
        setIsLoading(false)
      }
    })()
  }, [refreshUser])

  const login = useCallback(
    async (email: string, password: string) => {
      setAuthError(null)
      await loginWithCognito(email, password)
      await refreshUser()
    },
    [refreshUser],
  )

  const logout = useCallback(async () => {
    await logoutCognito()
    setUser(null)
  }, [])

  const signup = useCallback(
    async (email: string, password: string) => {
      return signupWithCognito(email, password)
    },
    [],
  )

  const confirmSignup = useCallback(
    async (email: string, code: string) => {
      await confirmSignupWithCognito(email, code)
    },
    [],
  )

  const resendCode = useCallback(async (email: string) => {
    await resendSignupCode(email)
  }, [])

  const resetPassword = useCallback(async (email: string) => {
    await requestPasswordReset(email)
  }, [])

  const confirmReset = useCallback(
    async (email: string, code: string, newPassword: string) => {
      await confirmPasswordReset(email, code, newPassword)
    },
    [],
  )

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      authError,
      isConfigured: isCognitoConfigured,
      login,
      logout,
      signup,
      confirmSignup,
      resendSignupCode: resendCode,
      resetPassword,
      confirmResetPassword: confirmReset,
      getAccessToken: accessToken,
    }),
    [
      user,
      isLoading,
      authError,
      login,
      logout,
      signup,
      confirmSignup,
      resendCode,
      resetPassword,
      confirmReset,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

