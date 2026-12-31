import type { AgentResponse } from '../types/agent'

const product = {
  id: 'cha-branco-30ml',
  scent: 'Chá Branco',
  description: 'Um aroma suave e delicado, que acolhe o ambiente sem pesar.',
  size: '30ml',
  price: 13,
  categories: ['Suaves'],
  image: '/images/products/cha-branco-30ml.jpg',
  longDescription:
    'Chá Branco é um aroma suave e delicado que acolhe o ambiente sem pesar.',
  olfactoryNotes: ['Suave', 'Delicado', 'Leveza', 'Acolhedor'],
  recommendedSpaces: ['Sala de estar', 'Quarto'],
  occasions: ['Rotina diária', 'Momentos de relaxamento'],
  faqs: [],
  keywords: ['Chá Branco', 'difusor de ambiente'],
}

const cartItem = { product, quantity: 2 }

// Dados ilustrativos para desenvolvimento de cartões; não representam uma compra real.
export const agentResponseMocks = {
  products: {
    reply: 'Encontrei uma opção suave para você.',
    blocks: [{ type: 'products', data: { items: [product] } }],
  },
  cart: {
    reply: 'Sua sacola tem 2 itens.',
    blocks: [
      {
        type: 'cart',
        data: { items: [cartItem], totalItems: 2, totalAmount: 26 },
      },
    ],
  },
  shipping: {
    reply: 'Esta é uma simulação de entrega para o CEP informado.',
    blocks: [
      {
        type: 'shipping',
        data: {
          postalCode: '00000-000',
          address: 'Endereço de demonstração',
          shippingAmount: 10,
          estimatedDeliveryDays: 5,
        },
      },
    ],
  },
  checkout: {
    reply: 'Revise o resumo antes de confirmar a compra.',
    blocks: [
      {
        type: 'checkout',
        data: {
          items: [cartItem],
          totalItems: 2,
          subtotal: 26,
          shippingAmount: 10,
          totalAmount: 36,
          paymentOptions: ['pix', 'card'],
        },
      },
    ],
  },
  order: {
    reply: 'Este é um pedido de demonstração.',
    blocks: [
      {
        type: 'order',
        data: {
          orderId: 'pedido-demo-001',
          createdAt: '2026-01-01T12:00:00.000Z',
          currency: 'BRL',
          items: [
            {
              productId: product.id,
              scent: product.scent,
              size: product.size,
              unitPrice: product.price,
              quantity: 2,
              subtotal: 26,
            },
          ],
          totalItems: 2,
          totalAmount: 36,
          status: 'confirmed',
          payment: { method: 'pix' },
        },
      },
    ],
  },
  login: {
    reply: 'Entre na sua conta para continuar com esta etapa.',
    blocks: [
      {
        type: 'login',
        data: { reason: 'Entre na sua conta para preparar o checkout.' },
      },
    ],
  },
} satisfies Record<keyof AgentResponseMocks, AgentResponse>

type AgentResponseMocks = {
  products: AgentResponse
  cart: AgentResponse
  shipping: AgentResponse
  checkout: AgentResponse
  order: AgentResponse
  login: AgentResponse
}
