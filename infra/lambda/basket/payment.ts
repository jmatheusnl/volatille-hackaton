import { randomUUID } from "node:crypto";
import { DynamoDBClient, GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";

const dynamo = new DynamoDBClient({});

type Card = {id: string; brand: string; last4: string; holder: string; expiry: string}

function reply(statusCode: number, body: unknown){
    return {statusCode, headers: {"content-type": "application/json"}, body: JSON.stringify(body)};
}

async function loadCards(table: string, id: string): Promise<Card[]> {
    const resul = await dynamo.send(
        new GetItemCommand({TableName: table, Key: {id: {S: `cards#${id}`}}}),
    );
    return JSON.parse(resul.Item?.cards?.S ?? "[]") as Card[];
}

//SEM EXPIRESAT: CARTÕES NÃO EXPIRAM JUNTO COM A SACOLA
async function saveCards(table: string, id: string, cards: Card[]) {
    await dynamo.send(
        new PutItemCommand({
            TableName: table,
            Item: {id: {S: `cards#${id}`}, cards: {S: JSON.stringify(cards)}},
        }),
    );
}

export async function handleCards(
    table: string,
    id: string,
    method: string | undefined,
    body: string,
    cardId?: string,
){
    const cards = await loadCards(table, id);

    if(method === "GET"){
        return reply(200, {cards});
    }

    if(method === "DELETE" && cardId){
        await saveCards(table, id, cards.filter((card) => card.id !== cardId));
        return reply(200, {id: cardId});
    }

    if(method === "POST"){
        let data: Record<string, unknown>;
        try{
            data = (JSON.parse(body) ?? {}) as Record<string, unknown>;
        }catch{
            return reply(400, {message: "JSON inválido"});
        }
        const {brand, last4, holder, expiry} = data;

        if(
            typeof brand !== 'string' || brand.length > 20 ||
            typeof last4 !== 'string' || !/^\d{4}$/.test(last4) ||
            typeof holder !== 'string' || !holder.trim() || holder.length > 80 ||
            typeof expiry !== 'string' || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry) ||
            cards.length >= 5
        ){
            return reply(400, {message: "Cartão inválido ou limite de 5 cartões atingido"});
        }
        if (cards.some((c) => c.brand === brand && c.last4 === last4 && c.expiry === expiry)) {
            return reply(409, { message: 'Cartão já cadastrado' });
        }
        //SÓ OS CAMPOS PERMITIDOS SÃO GRAVADOS
        const card: Card = {id: randomUUID(), brand, last4, holder: holder.trim(), expiry}
        await saveCards(table, id, [...cards, card]);
        return reply(201, {card});
    }

    return reply (405, {message: "Método não permitido"});
}

//PAGAMENTO SIMULADO
export async function resolvePayment(table: string, id: string, body: string) {
    let payment: { method?: unknown; cardId?: unknown; installments?: unknown } | undefined;
    try{
        payment = (JSON.parse(body) as {payment?: typeof payment} | null)?.payment;
    }catch{
        return null;
    }

    if(payment?.method === "pix"){
        return {method: "pix"};
    }

    if(payment?.method !== "card"){
        return null;
    }

    const card = (await loadCards(table, id)).find((c) => c.id === payment?.cardId);
    const installments = Number(payment.installments ?? 1);
    if(!card || !Number.isInteger(installments) || installments < 1){
        return null;
    }
    return { method: 'card', brand: card.brand, last4: card.last4, installments };
}