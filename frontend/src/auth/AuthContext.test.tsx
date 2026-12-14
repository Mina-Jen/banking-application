import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { AuthProvider, useAuth } from './AuthContext'
import { sessionStore } from './tokenStorage'
import { bankingApi } from '../api/banking'
import { ApiError } from '../api/errors'
import { fakeAccessToken } from '../test/helpers'

vi.mock('../api/banking', () => ({
  bankingApi: {
    login: vi.fn(),
    register: vi.fn(),
    verifyOtp: vi.fn(),
    resendOtp: vi.fn(),
    logout: vi.fn(),
  },
}))

const login = vi.mocked(bankingApi.login)
const register = vi.mocked(bankingApi.register)
const verifyOtp = vi.mocked(bankingApi.verifyOtp)
const resendOtp = vi.mocked(bankingApi.resendOtp)
const logout = vi.mocked(bankingApi.logout)

const CHALLENGE = {
  status: 'OTP_REQUIRED',
  challengeId: 'challenge-1',
  maskedEmail: 'a***e@example.test',
  expiresAt: '2026-10-27T08:05:00Z',
  resendAvailableAt: '2026-10-27T08:00:30Z',
}

const TOKENS = {
  accessToken: fakeAccessToken({ username: 'alice' }),
  refreshToken: 'refresh-1',
  tokenType: 'Bearer',
  expiresInSeconds: 900,
}

function wrapper({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStore.clear()
})

describe('useAuth', () => {
  it('starts signed out', () => {
    const { result } = renderHook(() => useAuth(), { wrapper })

    expect(result.current.isAuthenticated).toBe(false)
    expect(result.current.username).toBe('')
    expect(result.current.isAdmin).toBe(false)
  })

  it('throws when used outside a provider, instead of failing silently', () => {
    expect(() => renderHook(() => useAuth())).toThrow(/inside an <AuthProvider>/)
  })

  it('signIn proves the password and returns the challenge without a session', async () => {
    login.mockResolvedValue(CHALLENGE)
    const { result } = renderHook(() => useAuth(), { wrapper })

    let challenge = null
    await act(async () => {
      challenge = await result.current.signIn('alice', 'correct-horse-battery')
    })

    expect(login).toHaveBeenCalledWith('alice', 'correct-horse-battery')
    expect(challenge).toEqual(CHALLENGE)
    // The password alone never signs anyone in.
    expect(result.current.isAuthenticated).toBe(false)
    expect(sessionStore.load()).toBeNull()
  })

  it('signIn leaves the user signed out when the backend rejects the password', async () => {
    login.mockRejectedValue(new ApiError(401, 'Unauthorized', 'Invalid username or password.'))
    const { result } = renderHook(() => useAuth(), { wrapper })

    await expect(
      act(async () => {
        await result.current.signIn('alice', 'wrong')
      }),
    ).rejects.toThrow('Invalid username or password.')

    expect(result.current.isAuthenticated).toBe(false)
  })

  it('verifyCode exchanges the code and stores the pair', async () => {
    verifyOtp.mockResolvedValue(TOKENS)
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.verifyCode('challenge-1', '123456')
    })

    expect(verifyOtp).toHaveBeenCalledWith('challenge-1', '123456')
    expect(result.current.isAuthenticated).toBe(true)
    expect(result.current.username).toBe('alice')
    expect(result.current.session?.refreshToken).toBe('refresh-1')
  })

  it('verifyCode leaves the user signed out when the code is rejected', async () => {
    verifyOtp.mockRejectedValue(new ApiError(400, 'Bad Request', 'Invalid or expired code.'))
    const { result } = renderHook(() => useAuth(), { wrapper })

    await expect(
      act(async () => {
        await result.current.verifyCode('challenge-1', '000000')
      }),
    ).rejects.toThrow('Invalid or expired code.')

    expect(result.current.isAuthenticated).toBe(false)
  })

  it('signUp always asks for CUSTOMER and includes the email', async () => {
    register.mockResolvedValue(CHALLENGE)
    const { result } = renderHook(() => useAuth(), { wrapper })

    let challenge = null
    await act(async () => {
      challenge = await result.current.signUp('alice', 'alice@example.test', 'correct-horse-battery')
    })

    expect(register).toHaveBeenCalledWith('alice', 'alice@example.test', 'correct-horse-battery')
    expect(challenge).toEqual(CHALLENGE)
    expect(result.current.isAuthenticated).toBe(false)
  })

  it('signUp propagates a taken username or email', async () => {
    register.mockRejectedValue(
      new ApiError(409, 'Conflict', 'That username or email is already registered.'),
    )
    const { result } = renderHook(() => useAuth(), { wrapper })

    await expect(
      act(async () => {
        await result.current.signUp('alice', 'alice@example.test', 'correct-horse-battery')
      }),
    ).rejects.toThrow('That username or email is already registered.')
  })

  it('resendCode rents a new code for the same challenge', async () => {
    resendOtp.mockResolvedValue({
      expiresAt: '2026-10-27T08:05:30Z',
      resendAvailableAt: '2026-10-27T08:01:00Z',
    })
    const { result } = renderHook(() => useAuth(), { wrapper })

    let resent = null
    await act(async () => {
      resent = await result.current.resendCode('challenge-1')
    })

    expect(resendOtp).toHaveBeenCalledWith('challenge-1')
    expect(resent).toEqual({
      expiresAt: '2026-10-27T08:05:30Z',
      resendAvailableAt: '2026-10-27T08:01:00Z',
    })
  })

  it('signOut revokes the refresh token and clears the session', async () => {
    verifyOtp.mockResolvedValue(TOKENS)
    logout.mockResolvedValue()
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.verifyCode('challenge-1', '123456')
    })
    expect(result.current.isAuthenticated).toBe(true)

    act(() => {
      result.current.signOut()
    })

    expect(logout).toHaveBeenCalledWith('refresh-1')
    expect(result.current.isAuthenticated).toBe(false)
    expect(sessionStore.load()).toBeNull()
  })

  it('exposes isAdmin only for an ADMIN token', async () => {
    verifyOtp.mockResolvedValue({
      ...TOKENS,
      accessToken: fakeAccessToken({ username: 'admin', role: 'ADMIN', uid: 3 }),
    })
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.verifyCode('challenge-1', '123456')
    })

    expect(result.current.role).toBe('ADMIN')
    expect(result.current.isAdmin).toBe(true)
  })
})
