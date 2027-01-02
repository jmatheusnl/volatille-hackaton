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

function jsonResponse(data: unknown, ok = true, status = ok ? 200 : 400): Response {
  return {
    ok,
    status,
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
        return jsonResponse({
          items: [{ productId: 'lavanda-100', quantity: 1 }],
          version: 0,
        })
      }
      if (url === '/api/basket/me/merge') {
        return jsonResponse({ id: 'me', items: [{ productId: 'lavanda-100', quantity: 3 }] })
      }
      if (url === '/api/basket/me' && init?.method !== 'PUT') {
        return jsonResponse({
          items: [{ productId: 'lavanda-100', quantity: 3 }],
          version: 2,
        })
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
        return jsonResponse({
          items: [{ productId: 'lavanda-100', quantity: 2 }],
          version: 1,
        })
      }
      if (url.startsWith('/api/basket/') && url !== '/api/basket/me') {
        return jsonResponse({ items: [], version: 0 })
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
        return jsonResponse({
          items: [{ productId: 'lavanda-100', quantity: 5 }],
          version: 3,
        })
      }
      return jsonResponse({ items: [], version: 0 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useCart([product]))
    await waitFor(() => {
      expect(result.current.basketId).toBe('me')
      expect(result.current.items[0]?.quantity).toBe(5)
    })
  })

  test('PUT velho recebe 409, recarrega e mostra alteração do agente', async () => {
      authMock.user = {
        username: 'sub-a',
        email: 'cliente@example.com',
      }
      let getCount = 0
      let putCount = 0
      const putBodies: string[] = []
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/basket/me/merge') {
          return jsonResponse({ id: 'me', items: [] })
        }
        if (url === '/api/basket/me' && init?.method !== 'PUT') {
          getCount += 1
          return jsonResponse({
            items: getCount < 3
              ? [{ productId: 'lavanda-100', quantity: 1 }]
              : [{ productId: 'lavanda-100', quantity: 5 }],
            version: getCount < 3 ? 1 : 2,
          })
        }
        if (url === '/api/basket/me' && init?.method === 'PUT') {
          putCount += 1
          putBodies.push(String(init.body))
          return jsonResponse({ message: 'Conflito' }, false, 409)
        }
        return jsonResponse({ items: [], version: 0 })
      })
      vi.stubGlobal('fetch', fetchMock)

      const { result } = renderHook(() => useCart([product]))
      await waitFor(() => expect(result.current.items[0]?.quantity).toBe(1))

      result.current.addToCart(product)

      await waitFor(() => {
        expect(putCount).toBe(2)
        expect(getCount).toBe(4)
        expect(result.current.items[0]?.quantity).toBe(5)
        expect(result.current.conflictError).toMatch(/atualizada em outro dispositivo/)
      })
      expect(JSON.parse(putBodies[0])).toEqual({
        items: [{ productId: 'lavanda-100', quantity: 2 }],
        expectedVersion: 1,
      })
      expect(JSON.parse(putBodies[1])).toEqual({
        items: [{ productId: 'lavanda-100', quantity: 6 }],
        expectedVersion: 2,
      })

    })
  })

  test('erro 500 mostra mensagem clara em português', async () => {
    authMock.user = null
    const anonymousId = '11111111-2222-3333-4444-555555555555'
    localStorage.setItem('volatille_basket_id', anonymousId)
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `/api/basket/${anonymousId}` && init?.method !== 'PUT') {
        return jsonResponse({ items: [], version: 0 })
      }
      if (url === `/api/basket/${anonymousId}` && init?.method === 'PUT') {
        return jsonResponse({ message: 'Internal Server Error' }, false, 500)
      }
      return jsonResponse({})
    })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useCart([product]))
    await waitFor(() => expect(result.current.items).toHaveLength(0))

    result.current.addToCart(product)

    await waitFor(() =>
      expect(result.current.saveError).toMatch(/Não foi possível salvar a sacola/)
    )
  })
