import { useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthContextState'
import type { UseCartResult } from '../../hooks/useCart'
import { CheckoutAuthError, placeOrder, type PaymentInput } from '../../services/checkout'
import type { AgentBlock } from '../../types/agent'
import type { CartItem } from '../../types/Cart'
import type { OrderPayload } from '../../types/Order'
import { formatPrice } from '../../utils/formatPrice'
import { PaymentStep } from '../PaymentStep'
import '../CartModal.css'

type ChatCheckoutProps = {
    data: Extract<AgentBlock, {type: "checkout"}>["data"]
    isLatest: boolean
    cart: UseCartResult
    onSend: (message: string) => void
    onRequireLogin: () => void
    onOrder: (order: OrderPayload) => void
}

function signature(items: CartItem[]){
    return items.map((item) => `${item.product.id}:${item.quantity}`).sort().join()
}

export function ChatCheckout({
    data,
    isLatest,
    cart,
    onSend,
    onRequireLogin,
    onOrder,
}: ChatCheckoutProps) {
    const auth = useAuth()
    const lockRef = useRef(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [pendingId, setPendingId] = useState<string | null>(null)

    //O SERVIDOR COBRA A SACOLA SALVA: UM RESUMO ANTIGO NÃO PODE SER CONFIRMADO
    const isOutdated = signature(data.items) !== signature(cart.items)

    const confirm = async (payment: PaymentInput) => {
        if(lockRef.current){
            return
        }

        lockRef.current = true
        setIsSubmitting(true)
        setError(null)
        try{
            await cart.waitForSave()
            const {orderId, order} = await placeOrder({
                basketId: cart.basketId,
                accessToken: await auth.getAccessToken(),
                payment,
                onAccepted: cart.resetLocalCart,
            })

            if(order){
                onOrder(order)
            }else{
                setPendingId(orderId)
            }
        }catch(cause){

            if(cause instanceof CheckoutAuthError){
                onRequireLogin()
            }else{
                setError("Não foi possível finalizar a compra. Tente novamente.")
            }
        }finally{
            lockRef.current = false
            setIsSubmitting(false)
        }
    }

    let action
    if(pendingId){
        action = <p role="status">Pedido {pendingId} recebido e em processamento.</p>
    }else if(isSubmitting){
        action = <p role="status">Processando seu pedido...</p>
    }else if(!isLatest){
        action = <small>Há um resumo mais recente abaixo.</small>
    }else if(isOutdated){
        action = (
            <>
                <small>Sua sacola está diferente deste resumo.</small>
                <button
                    type="button"
                    className="chat-card__button"
                    onClick={() => onSend('Quero finalizar a compra')}
                    >Atualizar resumo
                </button>
            </>
        )
    }else if(!auth.user){
        action = (
            <button type="button" className="chat-card__button" onClick={onRequireLogin}>
                Entrar para pagar
            </button>
        )
    }else{
        action = (
            <div className="chat-card__payment">
                <PaymentStep
                total={data.totalAmount}
                error={error}
                onConfirm={confirm}
                isAuthenticated
                onRequireLogin={onRequireLogin}
                />
            </div>
        )
    }

    return (
        <div className="chat-card">
            <ul className="chat-card__list">
                {data.items.map(({ product, quantity }) => (
                <li key={product.id} className="chat-card__total">
                    <span>{quantity}× {product.scent} {product.size}</span>
                    <span>{formatPrice(product.price * quantity)}</span>
                </li>
                ))}
            </ul>
            <p className="chat-card__total">
                <span>Frete</span>
                <span>{formatPrice(data.shippingAmount)}</span>
            </p>
            <p className="chat-card__total">
                <span>Total</span>
                <strong>{formatPrice(data.totalAmount)}</strong>
            </p>
            {action}
        </div>
    )
}