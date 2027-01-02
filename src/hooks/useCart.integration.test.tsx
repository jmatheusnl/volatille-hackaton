// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Product } from '../types/Product'
import { useCart } from './useCart'

const authMock = vi.hoisted(() => ({
  user: null,
  isLoading: false,
  authError: null,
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

function response(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response
}

describe('useCart integration with versioned basket API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    authMock.user = null
    authMock.isLoading = false
  })

  test('fluxo visitante persiste, recarrega, altera exatamente 1 e conflito reaplica', async () => {
    const id = '11111111-2222-3333-4444-555555555555'
    localStorage.setItem('volatille_basket_id', id)
    let serverItems: Array<{ productId: string; quantity: number }> = []
    let serverVersion = 0
    let conflictOnNextPut = false
    let putCount = 0

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `/api/basket/${id}` && init?.method !== 'PUT' && init?.method !== 'DELETE') {
        return response({ id, items: serverItems, version: serverVersion })
      }
      if (url === `/api/basket/${id}` && init?.method === 'PUT') {
        putCount += 1
        const body = JSON.parse(String(init.body)) as {
          items: Array<{ productId: string; quantity: number }>
          expectedVersion: number
        }
        if (conflictOnNextPut) {
          conflictOnNextPut = false
          serverItems = [{ productId: 'lavanda-100', quantity: 5 }]
          serverVersion = 2
          return response({ code: 'BASKET_VERSION_CONFLICT' }, 409)
        }
        if (body.expectedVersion !== serverVersion) {
          return response({ code: 'BASKET_VERSION_CONFLICT' }, 409)
        }
        serverItems = body.items
        serverVersion += 1
        return response({ id, items: serverItems, version: serverVersion })
      }
      if (url.startsWith(`/api/basket/${id}?expectedVersion=`) && init?.method === 'DELETE') {
        const expectedVersion = Number(url.split('=')[1])
        if (expectedVersion !== serverVersion) {
          return response({ code: 'BASKET_VERSION_CONFLICT' }, 409)
        }
        serverItems = []
        serverVersion = 0
        return response({}, 204)
      }
      throw new Error(`unexpected ${url} ${init?.method}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const first = renderHook(() => useCart([product]))
    await waitFor(() => expect(first.result.current.items).toHaveLength(0))

    first.result.current.addToCart(product)
    await waitFor(() => expect(first.result.current.items[0]?.quantity).toBe(1))
    await first.result.current.reload()
    expect(first.result.current.items[0]?.quantity).toBe(1)

    first.result.current.addToCart(product)
    await waitFor(() => expect(first.result.current.items[0]?.quantity).toBe(2))
    first.result.current.updateQuantity(product.id, 1)
    await waitFor(() => expect(first.result.current.items[0]?.quantity).toBe(3))
    first.result.current.updateQuantity(product.id, -1)
    await waitFor(() => expect(first.result.current.items[0]?.quantity).toBe(2))

    first.result.current.removeFromCart(product.id)
    await waitFor(() => expect(first.result.current.items).toHaveLength(0))
    await first.result.current.reload()
    expect(first.result.current.items).toHaveLength(0)

    first.result.current.addToCart(product)
    await waitFor(() => expect(first.result.current.items[0]?.quantity).toBe(1))
    first.unmount()

    const second = renderHook(() => useCart([product]))
    await waitFor(() => expect(second.result.current.items[0]?.quantity).toBe(1))

    serverItems = [{ productId: 'lavanda-100', quantity: 1 }]
    serverVersion = 1
    conflictOnNextPut = true
    second.result.current.addToCart(product)
    await waitFor(() => {
      expect(putCount).toBeGreaterThanOrEqual(7)
      expect(second.result.current.items[0]?.quantity).toBe(6)
      expect(second.result.current.conflictError).toBeNull()
    })
    await new Promise((resolve) => setTimeout(resolve, 50))

    serverItems = [{ productId: 'lavanda-100', quantity: 7 }]
    serverVersion = 4
    await second.result.current.reload()
    await waitFor(() => expect(second.result.current.items[0]?.quantity).toBe(7))
    second.result.current.addToCart(product)
    await waitFor(() => expect(second.result.current.items[0]?.quantity).toBe(8))
  })
})
