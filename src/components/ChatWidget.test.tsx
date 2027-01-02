// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { UseCartResult } from '../hooks/useCart'
import { agentResponseMocks } from '../mocks/agentResponses'
import { ChatWidget } from './ChatWidget'

vi.mock('../auth/AuthContextState', () => ({
  useAuth: () => ({ user: null, getAccessToken: vi.fn() }),
}))

const product = agentResponseMocks.products.blocks[0].data.items[0]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ChatWidget', () => {
  test('mostra o cartão do produto recomendado e adiciona à sacola', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ reply: 'Veja esta opção.', products: [{ id: product.id }] })),
    ))
    const cart = {
      basketId: 'b',
      addToCart: vi.fn(),
      waitForSave: vi.fn().mockResolvedValue(undefined),
      items: [],
    } as unknown as UseCartResult
    const user = userEvent.setup()

    render(
      <MemoryRouter>
        <ChatWidget cart={cart} products={[product]} onRequireLogin={vi.fn()} />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'Abrir assistente da Volatille' }))
    await user.type(screen.getByRole('textbox'), 'algo suave{Enter}')
    await user.click(await screen.findByRole('button', { name: /Adicionar Chá Branco/ }))

    expect(cart.addToCart).toHaveBeenCalledWith(product)
  })
})