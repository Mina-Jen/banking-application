/**
 * Who is signed in, and how to sign in or out.
 *
 * Signing in is two steps now: `signIn` proves the password and returns the
 * challenge that was mailed; `verifyCode` exchanges the code for tokens. The
 * provider owns the second step so every screen stores the pair the same way.
 *
 * The provider does not hold its own copy of the session. It subscribes to
 * `sessionStore` with `useSyncExternalStore`, so the UI updates no matter who
 * changed the session: the code screen, the API client's silent token refresh,
 * a failed refresh that cleared it, or another browser tab.
 */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { bankingApi } from '../api/banking'
import type { OtpChallenge, OtpResend } from '../api/types'
import type { Role } from './jwt'
import { sessionStore, type StoredSession } from './tokenStorage'

export interface AuthContextValue {
  session: StoredSession | null
  isAuthenticated: boolean
  username: string
  role: Role
  isAdmin: boolean
  /** Proves the password; resolves with the challenge that was mailed. */
  signIn(username: string, password: string): Promise<OtpChallenge>
  /** Creates the login and mails the verification code. */
  signUp(username: string, email: string, password: string): Promise<OtpChallenge>
  /** Exchanges the emailed code for a stored session. */
  verifyCode(challengeId: string, code: string): Promise<void>
  /** Mails a replacement code for a live challenge. */
  resendCode(challengeId: string): Promise<OtpResend>
  signOut(): void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  // load() returns a cached object, which is what makes it a legal snapshot.
  const session = useSyncExternalStore(sessionStore.subscribe, sessionStore.load, sessionStore.load)

  const signIn = useCallback(async (username: string, password: string) => {
    return bankingApi.login(username, password)
  }, [])

  const signUp = useCallback(async (username: string, email: string, password: string) => {
    return bankingApi.register(username, email, password)
  }, [])

  const verifyCode = useCallback(async (challengeId: string, code: string) => {
    const tokens = await bankingApi.verifyOtp(challengeId, code)
    sessionStore.save({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken })
  }, [])

  const resendCode = useCallback(async (challengeId: string) => {
    return bankingApi.resendOtp(challengeId)
  }, [])

  const signOut = useCallback(() => {
    // Revoke the refresh token server-side first, but never let a slow or
    // unreachable backend keep the user signed in on this device.
    const refreshToken = sessionStore.load()?.refreshToken
    if (refreshToken) {
      void bankingApi.logout(refreshToken).catch(() => undefined)
    }
    sessionStore.clear()
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAuthenticated: session !== null,
      username: session?.username ?? '',
      role: session?.role ?? 'CUSTOMER',
      isAdmin: session?.role === 'ADMIN',
      signIn,
      signUp,
      verifyCode,
      resendCode,
      signOut,
    }),
    [session, signIn, signUp, verifyCode, resendCode, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/** Reads the session. Throws when used outside an AuthProvider, by design. */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (context === null) {
    throw new Error('useAuth must be used inside an <AuthProvider>.')
  }
  return context
}
