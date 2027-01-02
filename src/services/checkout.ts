import type { OrderPayload } from '../types/Order'

export type PaymentInput = {
    method: "pix" | "card"
    cardId?: string
    installments?: number
}

const MAX_ATTEMPTS = 15
const INTERVAL_MS = 1000

export class CheckoutAuthError extends Error {}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'))
    if (signal?.aborted) return abort()
    const timer = window.setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      window.clearTimeout(timer)
      abort()
    }, { once: true })
  })
}

function isOrderPayload(value: unknown): value is OrderPayload {
    if(typeof value !== "object" || value === null){
        return false
    }

    const order = value as Record<string, unknown>
    return (
        typeof order.orderId === "string" &&
        typeof order.createdAt === "string" &&
        typeof order.currency === "string" &&
        Array.isArray(order.items) &&
        typeof order.totalItems === "number" &&
        typeof order.totalAmount === "number" &&
        order.status === "confirmed"
    )
}

type PlaceOrderInput = {
    basketId: string
    accessToken: string
    payment: PaymentInput
    signal?: AbortSignal
    onAccepted?: () => void
}

//ORDER === NULL: O PEDIDO FOI ACEITO, MAS AINDA ESTÁ EM PROCESSAMENTO
export async function placeOrder({
    basketId,
    accessToken,
    payment,
    signal,
    onAccepted,
}: PlaceOrderInput): Promise<{ orderId: string; order: OrderPayload | null }> {
    const headers = { Authorization: `Bearer ${accessToken}` }
    const response = await fetch(`/api/basket/${basketId}/checkout-auth`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ payment }),
        signal,
    })

    if(response.status === 401 || response.status === 403){
        throw new CheckoutAuthError()
    }

    if(!response.ok){
        throw new Error(`HTTP ${response.status}`)
    }

    const {orderId} = (await response.json()) as {orderId: unknown}

    if(typeof orderId !== "string" || !orderId){
        throw new Error("Resposta de checkout inválida")
    }

    onAccepted?.()

    for(let attempt = 0; attempt < MAX_ATTEMPTS; attempt++){
        try{
            const result = await fetch(`/api/orders/me/${orderId}`, { headers, signal })

            if(result.ok){
                const order: unknown = await result.json()
                return {orderId, order: isOrderPayload(order) ? order : null}
            }

            if(result.status !== 404){
                break
            }
        }catch(error){
            if(error instanceof DOMException && error.name === "AbortError"){
                throw error
            }
            break
        }

        if(attempt < MAX_ATTEMPTS - 1){
            await sleep(INTERVAL_MS, signal)
        }
    }
    return {orderId, order: null}
}

