import { useEffect, useState } from 'react'

export type SavedCard = {
  id: string
  brand: string
  last4: string
  holder: string
  expiry: string
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

export function useSavedCards(basketId: string) {
  const [cards, setCards] = useState<SavedCard[]>([])
  const [cardsError, setCardsError] = useState<string | null>(null)
  const url = `/api/basket/${basketId}/cards`

  useEffect(() => {
    request<{ cards: SavedCard[] }>(url)
      .then((data) => setCards(data.cards))
      .catch(() => setCardsError('Não foi possível carregar os cartões.'))
  }, [url])

  const addCard = async (card: SavedCard) => {
    const exists = cards.some(
      (c) => c.brand === card.brand && c.last4 === card.last4 && c.expiry === card.expiry,
    )
    if (exists) {
      setCardsError('Este cartão já está cadastrado.')
      return null
    }
    try {
      const data = await request<{ card: SavedCard }>(url, {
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
    try {
      await request(`${url}/${id}`, { method: 'DELETE' })
      setCards((current) => current.filter((card) => card.id !== id))
      setCardsError(null)
    } catch {
      setCardsError('Não foi possível excluir o cartão.')
    }
  }

  return { cards, cardsError, addCard, removeCard }
}