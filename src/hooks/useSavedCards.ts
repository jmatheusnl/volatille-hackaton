import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContextState'

export type SavedCard = {
  id: string
  brand: string
  last4: string
  holder: string
  expiry: string
}

async function request<T>(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

export function useSavedCards(enabled: boolean) {
  const auth = useAuth()
  const [cards, setCards] = useState<SavedCard[]>([])
  const [cardsError, setCardsError] = useState<string | null>(null)
  const url = '/api/basket/me/cards'

  useEffect(() => {
    if (!enabled) {
      void Promise.resolve().then(() => {
        setCards([])
        setCardsError(null)
      })
      return
    }

    void (async () => {
      try {
        const token = await auth.getAccessToken()
        const data = await request<{ cards: SavedCard[] }>(url, token)
        setCards(data.cards)
        setCardsError(null)
      } catch {
        setCardsError('Não foi possível carregar os cartões.')
      }
    })()
  }, [enabled, auth, url])

  const addCard = async (card: SavedCard) => {
    if (!enabled) return null
    const exists = cards.some(
      (current) =>
        current.brand === card.brand &&
        current.last4 === card.last4 &&
        current.expiry === card.expiry,
    )
    if (exists) {
      setCardsError('Este cartão já está cadastrado.')
      return null
    }
    try {
      const token = await auth.getAccessToken()
      const data = await request<{ card: SavedCard }>(url, token, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(card),
      })
      setCards((current) => [...current, data.card])
      setCardsError(null)
      return data.card
    } catch {
      setCardsError('Não foi possível salvar o cartão.')
      return null
    }
  }

  const removeCard = async (id: string) => {
    if (!enabled) return
    try {
      const token = await auth.getAccessToken()
      await request(`${url}/${id}`, token, { method: 'DELETE' })
      setCards((current) => current.filter((card) => card.id !== id))
      setCardsError(null)
    } catch {
      setCardsError('Não foi possível excluir o cartão.')
    }
  }

  return {
    cards: enabled ? cards : [],
    cardsError: enabled ? cardsError : null,
    addCard,
    removeCard,
  }
}
