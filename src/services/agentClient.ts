import type { AgentBlock, AgentRequest, AgentResponse } from '../types/agent'
import type { Product } from '../types/Product'

type HistoryItem = {
    role: 'user' | 'assistant';
    content: string;
}

type SendOptions = {
    history?: HistoryItem[];
    products: Product[];
    accessToken?: string;
}

const FALLBACK = "Não foi possível responder agora. Tente novamente em instantes.";

async function postJson(url: string, body: unknown, accessToken?: string){
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as {
        reply?: string
        blocks?: AgentBlock[]
        products?: { id: string }[]
        message?: string
    }
    if(!response.ok || !data.reply) {
        throw new Error(data.message || FALLBACK);
    }
    return {...data, reply: data.reply};
}

export async function sendToAgent(
    request: AgentRequest,
    {history, products, accessToken}: SendOptions,
): Promise<AgentResponse> {
    const mode = import.meta.env.VITE_CHAT_MODE

    //EXEMPLOS FALSOS
    if(import.meta.env.DEV && mode === 'mock') {
        const { findMock } = await import('../mocks/findMock')
        return findMock(request.message)
    }

    if (mode === 'agent') {
        const data = await postJson('/api/agent', request, accessToken)
        return { reply: data.reply, blocks: Array.isArray(data.blocks) ? data.blocks : [] }
    }

    const data = await postJson("/api/chat", {
        message: request.message,
        history
    })

    const items = (data.products ?? []).flatMap(
        ({ id }) => products.find((product) => product.id === id) ?? [],
    )

    return {
        reply: data.reply,
        blocks: items.length ? [{ type: 'products', data: { items } }] : [],
    }
}
    