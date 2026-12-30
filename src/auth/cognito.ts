import { Amplify } from 'aws-amplify'
import {
  confirmResetPassword,
  confirmSignUp,
  fetchAuthSession,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth'

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined
const userPoolClientId = import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID as
  | string
  | undefined

export const isCognitoConfigured =
  Boolean(userPoolId) && Boolean(userPoolClientId)

export function configureCognito(): void {
  if (!isCognitoConfigured || !userPoolId || !userPoolClientId) {
    return
  }

  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: { email: true },
      },
    },
  })
}

export type CognitoUser = {
  username: string
  email?: string
}

export async function currentCognitoUser(): Promise<CognitoUser | null> {
  if (!isCognitoConfigured) {
    return null
  }

  try {
    const current = await getCurrentUser()
    const session = await fetchAuthSession()
    const email = session.tokens?.idToken?.payload.email
    return {
      username: current.username,
      email: typeof email === 'string' ? email : undefined,
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'UserUnAuthenticatedException') {
      return null
    }
    throw error
  }
}

export async function loginWithCognito(
  email: string,
  password: string,
): Promise<void> {
  const output = await signIn({ username: email, password })
  if (!output.isSignedIn) {
    const signInStep = output.nextStep.signInStep
    if (signInStep === 'CONFIRM_SIGN_UP') {
      const error = new Error('CONFIRM_SIGN_UP')
      error.name = 'CONFIRM_SIGN_UP'
      throw error
    }
    throw new Error(`SIGN_IN_STEP_${signInStep}`)
  }
}

export async function logoutCognito(): Promise<void> {
  await signOut()
}

export async function signupWithCognito(
  email: string,
  password: string,
): Promise<boolean> {
  const output = await signUp({
    username: email,
    password,
    options: {
      userAttributes: { email },
      autoSignIn: false,
    },
  })
  return output.isSignUpComplete
}

export async function confirmSignupWithCognito(
  email: string,
  code: string,
): Promise<void> {
  await confirmSignUp({ username: email, confirmationCode: code })
}

export async function resendSignupCode(email: string): Promise<void> {
  await resendSignUpCode({ username: email })
}

export async function requestPasswordReset(email: string): Promise<void> {
  await resetPassword({ username: email })
}

export async function confirmPasswordReset(
  email: string,
  code: string,
  newPassword: string,
): Promise<void> {
  await confirmResetPassword({
    username: email,
    confirmationCode: code,
    newPassword,
  })
}

export async function accessToken(): Promise<string> {
  const session = await fetchAuthSession()
  const token = session.tokens?.accessToken?.toString()
  if (!token) {
    throw new Error('Sessão Cognito sem access token')
  }
  return token
}
