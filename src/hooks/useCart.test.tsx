// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Product } from '../types/Product'
import { useCart } from './useCart'

const authMock = vi.hoisted(() => ({
  user: null as { username: string; email?: string } | null,
  isLoading: false,
  authError: null as string | null,
  isConfigured: true,
  login: vi.fn(),
  logout: vi.fn(),
  signup: vi.fn(),
  confirmSignup: vi.fn(),
  resendSignupCode: vi.fn(),
  resetPassword: vi.fn(),
  confirmResetPassword: vi.fn(),
  getAccessToken: vi.fn(),
}))

vi.mock('../auth/AuthContextState', () => ({
  useAuth: () => authMock,
}))

const product: Product = {
  id: 'lavanda-100',
  scent: 'Lavanda',
  description: 'Aroma',
  size: '100ml',
  price: 89.9,
  categories: ['Suaves'],
  image: '/lavanda.jpg',
  longDescription: 'Aroma',
  olfactoryNotes: [],
  recommendedSpaces: [],
  occasions: [],
  faqs: [],
  keywords: [],
}

function jsonResponse(data: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 400,
    json: async () => data,
  } as Response
}

describe('useCart account flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    authMock.user = null
    authMock.isLoading = false
    authMock.getAccessToken.mockResolvedValue('token')
  })

  test('login merge item repetido resulta na quantidade somada da conta', async () => {
    const anonymousId = '11111111-2222-3333-4444-555555555555'
    localStorage.setItem('volatille_basket_id', anonymousId)
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `/api/basket/${anonymousId}` && init?.method !== 'PUT') {
        return jsonResponse({ items: [{ productId: 'lavanda-100', quantity: 1 }] })
      }
      if (url === '/api/basket/me/merge') {
        return jsonResponse({ id: 'me', items: [{ productId: 'lavanda-100', quantity: 3 }] })
      }
      if (url === '/api/basket/me' && init?.method !== 'PUT') {
        return jsonResponse({ items: [{ productId: 'lavanda-100', quantity: 3 }] })
      }
      return jsonResponse({})
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result, rerender } = renderHook(() => useCart([product]))
    await waitFor(() => expect(result.current.items[0]?.quantity).toBe(1))

    authMock.user = {
      username: 'sub-a',
      email: 'cliente@example.com',
    }
    rerender()

    await waitFor(() => {
      expect(result.current.basketId).toBe('me')
      expect(result.current.items[0]?.quantity).toBe(3)
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/basket/me/merge',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ anonymousBasketId: anonymousId }),
      }),
    )
  })

  test('logout cria sacola anônima nova sem vazar itens da conta', async () => {
    const anonymousId = '11111111-2222-3333-4444-555555555555'
    localStorage.setItem('volatille_basket_id', anonymousId)
    authMock.user = {
      username: 'sub-a',
      email: 'cliente@example.com',
    }
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/basket/me/merge') {
        return jsonResponse({ id: 'me', items: [] })
      }
      if (url === '/api/basket/me' && init?.method !== 'PUT') {
        return jsonResponse({ items: [{ productId: 'lavanda-100', quantity: 2 }] })
      }
      if (url.startsWith('/api/basket/') && url !== '/api/basket/me') {
        return jsonResponse({ items: [] })
      }
      return jsonResponse({})
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result, rerender } = renderHook(() => useCart([product]))
    await waitFor(() => expect(result.current.items[0]?.quantity).toBe(2))

    authMock.user = null
    rerender()

    await waitFor(() => {
      expect(result.current.basketId).not.toBe('me')
      expect(result.current.basketId).not.toBe(anonymousId)
      expect(result.current.items).toHaveLength(0)
    })
  })

  test('recarga da conta lê o servidor e não sobrescreve com estado velho', async () => {
    authMock.user = {
      username: 'sub-a',
      email: 'cliente@example.com',
    }
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/basket/me/merge') {
        return jsonResponse({ id: 'me', items: [] })
      }
      if (url === '/api/basket/me' && init?.method !== 'PUT') {
        return jsonResponse({ items: [{ productId: 'lavanda-100', quantity: 5 }] })
      }
      return jsonResponse({ items: [] })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useCart([product]))
    await waitFor(() => {
      expect(result.current.basketId).toBe('me')
      expect(result.current.items[0]?.quantity).toBe(5)
    })
  })
})
