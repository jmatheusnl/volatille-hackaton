// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { UseCartResult } from '../../hooks/useCart'
import { agentResponseMocks } from '../../mocks/agentResponses'
import { ChatCart } from './ChatCart'

const { data } = agentResponseMocks.cart.blocks[0]
const cart = {
  items: data.items,
  totalPrice: data.totalAmount,
  updateQuantity: vi.fn(),
} as unknown as UseCartResult

afterEach(cleanup)

describe('ChatCart', () => {
  test('o cartão mais recente altera a sacola', async () => {
    render(<ChatCart snapshot={data} isLatest cart={cart} onSend={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /Aumentar Chá Branco/ }))
    expect(cart.updateQuantity).toHaveBeenCalledWith(data.items[0].product.id, 1)
  })

  test('um cartão antigo é somente leitura', () => {
    render(<ChatCart snapshot={data} isLatest={false} cart={cart} onSend={vi.fn()} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})