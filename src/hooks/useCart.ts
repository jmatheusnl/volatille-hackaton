import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/AuthContextState'
import type { CartItem } from '../types/Cart'
import type { Product } from '../types/Product'

const BASKET_ID_KEY = 'volatille_basket_id'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type BasketEntry = {
  productId: string
  quantity: number
}

class CartVersionConflictError extends Error {
  constructor() {
    super('A sacola foi atualizada em outro dispositivo.')
  }
}

function isBasketEntry(value: unknown): value is BasketEntry {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.productId === 'string' &&
    candidate.productId.trim().length > 0 &&
    typeof candidate.quantity === 'number' &&
    Number.isInteger(candidate.quantity) &&
    candidate.quantity > 0
  )
}

function createAnonymousId(): string {
  return crypto.randomUUID()
}

function getOrCreateAnonymousId(): string {
  try {
    const existing = localStorage.getItem(BASKET_ID_KEY)
    if (existing && UUID_RE.test(existing)) return existing
    const created = createAnonymousId()
    localStorage.setItem(BASKET_ID_KEY, created)
    return created
  } catch {
    return createAnonymousId()
  }
}

function createNewAnonymousId(): string {
  const created = createAnonymousId()
  try {
    localStorage.setItem(BASKET_ID_KEY, created)
  } catch {
    // O visitante continua usando a sacola em memória se o localStorage estiver indisponível.
  }
  return created
}

function mergeEntries(loaded: BasketEntry[], pending: BasketEntry[]): BasketEntry[] {
  if (pending.length === 0) return loaded
  const merged = new Map<string, number>()
  for (const item of loaded) merged.set(item.productId, item.quantity)
  for (const item of pending) {
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity)
  }
  return Array.from(merged, ([productId, quantity]) => ({ productId, quantity }))
}

export type UseCartResult = {
  basketId: string
  items: CartItem[]
  totalItems: number
  totalPrice: number
  isEmpty: boolean
  error: string | null
  conflictError: string | null
  saveError: string | null
  addToCart: (product: Product) => void
  updateQuantity: (productId: string, delta: number) => void
  removeFromCart: (productId: string) => void
  clearCart: () => void
  resetLocalCart: () => void
  reload: () => Promise<void>
  waitForSave: () => Promise<void>
  retryMerge: () => Promise<void>
}

export function useCart(products: Product[]): UseCartResult {
  const auth = useAuth()
  const initialAnonymousId = useMemo(() => getOrCreateAnonymousId(), [])
  const anonymousIdRef = useRef(initialAnonymousId)
  const [basketId, setBasketId] = useState(initialAnonymousId)
  const [entries, setEntries] = useState<BasketEntry[]>([])
  const entriesRef = useRef<BasketEntry[]>([])
  const versionRef = useRef(0)
  const isLoadedRef = useRef(false)
  const loadPromiseRef = useRef<Promise<void> | null>(null)
  const saveControllerRef = useRef<AbortController | null>(null)
  const pendingSaveRef = useRef<Promise<void> | null>(null)
  const lastSaveFailedRef = useRef(false)
  const accountModeRef = useRef(false)
  const mergePromiseRef = useRef<Promise<void> | null>(null)
  const operationQueueRef = useRef<Promise<void>>(Promise.resolve())
  const lastMergedUserRef = useRef<string | null>(null)
  const previousUserRef = useRef(auth.user)
  const [error, setError] = useState<string | null>(null)
  const [conflictError, setConflictError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    const controller = new AbortController()
    const request = async (): Promise<Response> => {
      if (accountModeRef.current) {
        const token = await auth.getAccessToken()
        return fetch('/api/basket/me', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
      }
      return fetch(`/api/basket/${anonymousIdRef.current}`, {
        signal: controller.signal,
      })
    }
    const response = await request()
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = (await response.json()) as unknown
    if (
      typeof data !== 'object' ||
      data === null ||
      !('items' in data) ||
      !Array.isArray(data.items) ||
      !data.items.every(isBasketEntry) ||
      !('version' in data) ||
      typeof data.version !== 'number' ||
      !Number.isInteger(data.version) ||
      data.version < 0
    ) {
      throw new Error('Sacola em formato inesperado')
    }
    entriesRef.current = data.items
    versionRef.current = data.version
    setEntries(data.items)
  }, [auth])

  const persistEntries = useCallback(
    (nextEntries: BasketEntry[]): Promise<void> => {
      saveControllerRef.current?.abort()
      const controller = new AbortController()
      saveControllerRef.current = controller
      lastSaveFailedRef.current = false

      const request = async (): Promise<Response> => {
        if (accountModeRef.current) {
          const token = await auth.getAccessToken()
          return fetch('/api/basket/me', {
            method: nextEntries.length === 0 ? 'DELETE' : 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              ...(nextEntries.length > 0
                ? { 'content-type': 'application/json' }
                : {}),
            },
            ...(nextEntries.length > 0
              ? {
                  body: JSON.stringify({
                    items: nextEntries,
                    expectedVersion: versionRef.current,
                  }),
                }
              : {}),
            signal: controller.signal,
          })
        }

        return nextEntries.length === 0
          ? fetch(`/api/basket/${anonymousIdRef.current}?expectedVersion=${versionRef.current}`, {
              method: 'DELETE',
              signal: controller.signal,
            })
          : fetch(`/api/basket/${anonymousIdRef.current}`, {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                items: nextEntries,
                expectedVersion: versionRef.current,
              }),
              signal: controller.signal,
            })
      }

      const promise = request()
        .then(async (response) => {
          if (response.status === 409) {
            throw new CartVersionConflictError()
          }
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          if (nextEntries.length > 0) {
            const data = (await response.json()) as { version?: unknown }
            if (
              typeof data.version !== 'number' ||
              !Number.isInteger(data.version) ||
              data.version < 0
            ) {
              throw new Error('Resposta de sacola inválida')
            }
            versionRef.current = data.version
          } else {
            versionRef.current = 0
          }
          setSaveError(null)
          if (pendingSaveRef.current === promise) {
            lastSaveFailedRef.current = false
          }
        })
        .catch((caught: unknown) => {
          if (caught instanceof DOMException && caught.name === 'AbortError') {
            return
          }
          if (pendingSaveRef.current === promise) {
            lastSaveFailedRef.current = true
          }
          if (
            !(caught instanceof DOMException && caught.name === 'AbortError') &&
            !(caught instanceof CartVersionConflictError)
          ) {
            setSaveError(
              'Não foi possível salvar a sacola. Confira sua conexão e tente novamente.',
            )
          }
          console.error('Erro ao salvar sacola:', caught)
          throw caught
        })

      promise.catch(() => {})
      pendingSaveRef.current = promise
      return promise
    },
    [auth],
  )

  const loadBasket = useCallback(
    async (account: boolean, anonymousId: string): Promise<void> => {
      const controller = new AbortController()
      const request = async (): Promise<Response> => {
        if (account) {
          const token = await auth.getAccessToken()
          return fetch('/api/basket/me', {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          })
        }
        return fetch(`/api/basket/${anonymousId}`, {
          signal: controller.signal,
        })
      }

      const loadPromise = request()
        .then(async (response) => {
          if (!response.ok) {
            if (response.status === 409) {
              await reload()
            }
            throw new Error(`HTTP ${response.status}`)
          }
          return (await response.json()) as unknown
        })
        .then((data) => {
          if (
            typeof data !== 'object' ||
            data === null ||
            !('items' in data) ||
            !Array.isArray(data.items) ||
            !data.items.every(isBasketEntry) ||
            !('version' in data) ||
            typeof data.version !== 'number' ||
            !Number.isInteger(data.version) ||
            data.version < 0
          ) {
            throw new Error('Sacola em formato inesperado')
          }

          const pending = entriesRef.current
          const nextEntries = account
            ? data.items
            : mergeEntries(data.items, pending)
          isLoadedRef.current = true
          versionRef.current = data.version
          entriesRef.current = nextEntries
          setEntries(nextEntries)
          if (!account && pending.length > 0) {
            persistEntries(nextEntries)
          }
        })
        .catch((caught: unknown) => {
          if (caught instanceof DOMException && caught.name === 'AbortError') {
            return
          }
          console.error('Erro ao carregar sacola:', caught)
          throw caught
        })

      loadPromise.catch(() => {})
      loadPromiseRef.current = loadPromise
      await loadPromise
    },
    [auth, persistEntries, reload],
  )

  const waitForSave = useCallback(async () => {
    if (loadPromiseRef.current) await loadPromiseRef.current
    if (lastSaveFailedRef.current) await persistEntries(entriesRef.current)
    while (pendingSaveRef.current) {
      const current = pendingSaveRef.current
      try {
        await current
      } finally {
        if (pendingSaveRef.current === current) pendingSaveRef.current = null
      }
    }
  }, [persistEntries])

  const mergeAnonymous = useCallback(async () => {
    if (!auth.user) return
    const mergeKey = auth.user.username
    if (lastMergedUserRef.current === mergeKey && accountModeRef.current) return
    if (mergePromiseRef.current) {
      await mergePromiseRef.current
      return
    }

    const promise = (async () => {
      setError(null)
      await waitForSave()
      const token = await auth.getAccessToken()
      const response = await fetch('/api/basket/me/merge', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          anonymousBasketId: anonymousIdRef.current,
        }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)

      accountModeRef.current = true
      setBasketId('me')
      lastMergedUserRef.current = mergeKey
      await loadBasket(true, anonymousIdRef.current)
    })()
      .catch((caught: unknown) => {
        setError(
          caught instanceof Error && caught.message.startsWith('HTTP ')
            ? 'Não foi possível unir sua sacola. Tente novamente.'
            : 'Não foi possível unir sua sacola. Confira sua conexão.',
        )
        throw caught
      })

    mergePromiseRef.current = promise
    try {
      await promise
    } finally {
      if (mergePromiseRef.current === promise) mergePromiseRef.current = null
    }
  }, [auth, loadBasket, waitForSave])

  const switchToAnonymous = useCallback(async (createNew: boolean) => {
    const created = createNew
      ? createNewAnonymousId()
      : initialAnonymousId
    anonymousIdRef.current = created
    accountModeRef.current = false
    lastMergedUserRef.current = null
    entriesRef.current = []
    versionRef.current = 0
    setEntries([])
    setBasketId(created)
    setError(null)
    await loadBasket(false, created)
  }, [initialAnonymousId, loadBasket])

  useEffect(() => {
    if (auth.isLoading) return
    if (auth.user) {
      previousUserRef.current = auth.user
      void mergeAnonymous().catch(() => {})
    } else {
      const createNew = previousUserRef.current !== null
      previousUserRef.current = null
      void switchToAnonymous(createNew).catch(() => {})
    }
  }, [auth.isLoading, auth.user, mergeAnonymous, switchToAnonymous])

  useEffect(() => {
    const handleFocus = () => {
      void reload().catch(() => {})
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleFocus()
    }
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [reload])

  const retryMerge = useCallback(async () => {
    lastMergedUserRef.current = null
    await mergeAnonymous()
  }, [mergeAnonymous])

  const commitEntries = useCallback(
    (transform: (current: BasketEntry[]) => BasketEntry[]): Promise<void> => {
      const operation = operationQueueRef.current.then(async () => {
        setConflictError(null)
        await reload()
        const applyIntent = () => {
          const nextEntries = transform(entriesRef.current)
          entriesRef.current = nextEntries
          setEntries(nextEntries)
          return nextEntries
        }
        let nextEntries = applyIntent()
        try {
          if (isLoadedRef.current) await persistEntries(nextEntries)
        } catch (caught) {
          if (!(caught instanceof CartVersionConflictError)) throw caught
          await reload()
          nextEntries = applyIntent()
          try {
            if (isLoadedRef.current) await persistEntries(nextEntries)
          } catch (retryCaught) {
            if (!(retryCaught instanceof CartVersionConflictError)) throw retryCaught
            await reload()
            setConflictError(
              'A sacola foi atualizada em outro dispositivo. Recarregue a página e tente novamente.',
            )
            throw retryCaught
          }
        }
      })
      operationQueueRef.current = operation.catch(() => {})
      return operation
    },
    [persistEntries, reload],
  )

  const addToCart = useCallback(
    (product: Product) => {
      void commitEntries((prev) => {
        const existingIndex = prev.findIndex((item) => item.productId === product.id)
        return existingIndex >= 0
          ? prev.map((item, index) =>
              index === existingIndex
                ? { ...item, quantity: item.quantity + 1 }
                : item,
            )
          : [...prev, { productId: product.id, quantity: 1 }]
      }).catch(() => {})
    },
    [commitEntries],
  )

  const updateQuantity = useCallback(
    (productId: string, delta: number) => {
      void commitEntries((current) =>
        current
          .map((item) => {
            if (item.productId !== productId) return item
            const newQuantity = item.quantity + delta
            return newQuantity > 0 ? { ...item, quantity: newQuantity } : null
          })
          .filter((item): item is BasketEntry => item !== null),
      ).catch(() => {})
    },
    [commitEntries],
  )

  const removeFromCart = useCallback(
    (productId: string) => {
      void commitEntries((current) =>
        current.filter((item) => item.productId !== productId),
      ).catch(() => {})
    },
    [commitEntries],
  )

  const clearCart = useCallback(() => {
    void commitEntries(() => []).catch(() => {})
  }, [commitEntries])

  const resetLocalCart = useCallback(() => {
    saveControllerRef.current?.abort()
    pendingSaveRef.current = null
    lastSaveFailedRef.current = false
    entriesRef.current = []
    versionRef.current = 0
    versionRef.current = 0
    setEntries([])
  }, [])

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  )

  const items = useMemo<CartItem[]>(
    () =>
      entries.flatMap((entry) => {
        const product = productsById.get(entry.productId)
        return product ? [{ product, quantity: entry.quantity }] : []
      }),
    [entries, productsById],
  )

  const totalItems = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items],
  )

  const totalPrice = useMemo(
    () => items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    [items],
  )

  return {
    basketId,
    items,
    totalItems,
    totalPrice,
    isEmpty: items.length === 0,
    error,
    conflictError,
    saveError,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    resetLocalCart,
    reload,
    waitForSave,
    retryMerge,
  }
}
