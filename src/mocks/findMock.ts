import type { AgentResponse } from '../types/agent'
import { agentResponseMocks } from './agentResponses'

const KEYWORDS: Array<[RegExp, keyof typeof agentResponseMocks]> = [
  [/sacola/i, 'cart'],
  [/cep|frete|entrega/i, 'shipping'],
  [/finalizar|checkout|pagar/i, 'checkout'],
  [/pedido/i, 'order'],
  [/entrar|login/i, 'login'],
]

export function findMock(message: string): AgentResponse {
    const match = KEYWORDS.find(([pattern]) => pattern.test(message))
    return agentResponseMocks[match?.[1] ?? 'products']
}