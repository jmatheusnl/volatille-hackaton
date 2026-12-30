import { createContext, useContext } from 'react'
import type { CognitoUser } from './cognito'

export type AuthContextValue = {
  user: CognitoUser | null
  isLoading: boolean
  authError: string | null
  isConfigured: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  signup: (email: string, password: string) => Promise<boolean>
  confirmSignup: (email: string, code: string) => Promise<void>
  resendSignupCode: (email: string) => Promise<void>
  resetPassword: (email: string) => Promise<void>
  confirmResetPassword: (
    email: string,
    code: string,
    newPassword: string,
  ) => Promise<void>
  getAccessToken: () => Promise<string>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider')
  }
  return value
}
