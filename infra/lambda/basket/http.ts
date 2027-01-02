import { randomUUID } from 'node:crypto';
import {
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
} from '@aws-sdk/client-dynamodb';
import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { forbiddenOriginResponse, hasValidOriginHeader } from '../shared/origin-verify';
import type { OriginHeadersEvent } from '../shared/origin-verify';
import { handleCards, resolvePayment } from './payment';

const dynamo = new DynamoDBClient({});
const lambda = new LambdaClient({});
const eventBridge = new EventBridgeClient({});

const TTL_SECONDS = 30 * 24 * 60 * 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type BasketItem = {
  productId: string;
  quantity: number;
};

type CatalogProductSummary = {
  price: number;
  scent: string;
  size: string;
};

type HttpEvent = OriginHeadersEvent & {
  routeKey?: string;
  rawPath?: string;
  pathParameters?: { id?: string; cardId?: string };
  body?: string | null;
  isBase64Encoded?: boolean;
  queryStringParameters?: { expectedVersion?: string };
  requestContext?: {
    http?: {
      method?: string;
    };
    authorizer?: {
      jwt?: {
        claims?: {
          sub?: string;
        };
      };
    };
  };
};

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} não configurada`);
  }
  return value;
}

function json(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function parseBody(event: HttpEvent): unknown {
  if (!event.body) {
    return null;
  }
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  return JSON.parse(raw) as unknown;
}

function parseBasketItems(payload: unknown): BasketItem[] | null {
  if (typeof payload !== 'object' || payload === null || !('items' in payload)) {
    return null;
  }

  const rawItems = (payload as { items: unknown }).items;
  if (!Array.isArray(rawItems)) {
    return null;
  }

  const seen = new Set<string>();
  const items: BasketItem[] = [];

  for (const entry of rawItems) {
    if (typeof entry !== 'object' || entry === null) {
      return null;
    }

    const { productId, quantity } = entry as Record<string, unknown>;
    if (
      typeof productId !== 'string' ||
      productId.trim().length === 0 ||
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      seen.has(productId)
    ) {
      return null;
    }

    seen.add(productId);
    items.push({ productId, quantity });
  }

  return items;
}

function parseExpectedVersion(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null || !('expectedVersion' in payload)) {
    return null;
  }
  const value = (payload as { expectedVersion?: unknown }).expectedVersion;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : null;
}

function parseDeleteExpectedVersion(event: HttpEvent): number | null {
  const value = event.queryStringParameters?.expectedVersion;
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}

function toBasketItems(attribute: AttributeValue | undefined): BasketItem[] {
  const list = attribute?.L ?? [];
  const items: BasketItem[] = [];

  for (const entry of list) {
    const map = entry.M;
    const productId = map?.productId?.S;
    const quantity = Number(map?.quantity?.N ?? '0');
    if (productId && Number.isInteger(quantity) && quantity > 0) {
      items.push({ productId, quantity });
    }
  }

  return items;
}

function toStringList(attribute: AttributeValue | undefined): string[] {
  return (attribute?.L ?? []).flatMap((entry) =>
    entry.S ? [entry.S] : [],
  );
}

function accountKey(sub: string): string {
  return `account#${sub}`;
}

function mergeBasketEntries(
  account: BasketItem[],
  anonymous: BasketItem[],
): BasketItem[] {
  const merged = new Map<string, number>();
  for (const item of account) {
    merged.set(item.productId, item.quantity);
  }
  for (const item of anonymous) {
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
  }
  return Array.from(merged, ([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

function isExpired(item: Record<string, AttributeValue>): boolean {
  const expiresAt = Number(item.expiresAt?.N ?? '0');
  return expiresAt > 0 && expiresAt <= Math.floor(Date.now() / 1000);
}

function toVersion(item: Record<string, AttributeValue> | undefined): number {
  if (!item || isExpired(item)) return 0;
  const value = Number(item.version?.N ?? '0');
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function versionConflictResponse() {
  return json(409, {
    code: 'BASKET_VERSION_CONFLICT',
    message: 'A sacola foi atualizada em outro dispositivo. Recarregue e tente novamente.',
  });
}

function isConditionalCheckFailed(caught: unknown): boolean {
  return (
    typeof caught === 'object' &&
    caught !== null &&
    'name' in caught &&
    (caught as { name?: unknown }).name === 'ConditionalCheckFailedException'
  );
}

async function fetchCatalogProducts(
  productIds: string[],
): Promise<Map<string, CatalogProductSummary>> {
  const response = await lambda.send(
    new InvokeCommand({
      FunctionName: env('PRICE_LOOKUP_FUNCTION_NAME'),
      Payload: Buffer.from(JSON.stringify({ productIds })),
    }),
  );

  if (response.FunctionError || !response.Payload) {
    throw new Error('Falha ao consultar catálogo de produtos');
  }

  const parsed = JSON.parse(Buffer.from(response.Payload).toString('utf8')) as {
    products?: Record<string, unknown>;
  };

  const catalog = new Map<string, CatalogProductSummary>();
  for (const [id, value] of Object.entries(parsed.products ?? {})) {
    if (typeof value !== 'object' || value === null) continue;
    const product = value as Record<string, unknown>;
    if (
      typeof product.price === 'number' &&
      typeof product.scent === 'string' &&
      typeof product.size === 'string'
    ) {
      catalog.set(id, {
        price: product.price,
        scent: product.scent,
        size: product.size,
      });
    }
  }
  return catalog;
}

async function handleGet(tableName: string, id: string) {
  const result = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: id } },
    }),
  );

  if (!result.Item || isExpired(result.Item)) {
    return json(200, { id, items: [], version: 0 });
  }

  return json(200, {
    id,
    items: toBasketItems(result.Item.items),
    version: toVersion(result.Item),
  });
}

async function handlePut(tableName: string, id: string, event: HttpEvent) {
  let body: unknown;
  try {
    body = parseBody(event);
  } catch {
    return json(400, { message: 'JSON inválido' });
  }

  const items = parseBasketItems(body);
  if (!items) {
    return json(400, { message: 'Itens inválidos: informe productId e quantidade inteira positiva' });
  }
  const expectedVersion = parseExpectedVersion(body);
  if (expectedVersion === null) {
    return json(400, { message: 'expectedVersion obrigatório' });
  }

  if (items.length > 0) {
    const catalog = await fetchCatalogProducts(items.map((item) => item.productId));
    const hasInvalidProduct = items.some((item) => !catalog.has(item.productId));
    if (hasInvalidProduct) {
      return json(400, { message: 'Produto não encontrado no catálogo' });
    }
  }

  const expiresAt = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const existing = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: id } },
    }),
  );
  const currentVersion = toVersion(existing.Item);
  if (currentVersion !== expectedVersion) return versionConflictResponse();
  const nextVersion = currentVersion + 1;

  try {
    await dynamo.send(
      new PutItemCommand({
        TableName: tableName,
        Item: {
          id: { S: id },
          items: {
            L: items.map((item) => ({
              M: {
                productId: { S: item.productId },
                quantity: { N: String(item.quantity) },
              },
            })),
          },
          expiresAt: { N: String(expiresAt) },
          version: { N: String(nextVersion) },
        },
        ConditionExpression:
          'attribute_not_exists(id) OR (:expectedVersion = :zero AND expiresAt <= :now) OR attribute_not_exists(version) OR version = :expectedVersion',
        ExpressionAttributeValues: {
          ':expectedVersion': { N: String(expectedVersion) },
          ':now': { N: String(Math.floor(Date.now() / 1000)) },
          ':zero': { N: '0' },
        },
      }),
    );
  } catch (caught) {
    if (isConditionalCheckFailed(caught)) return versionConflictResponse();
    throw caught;
  }

  return json(200, { id, items, version: nextVersion });
}

async function handleDelete(tableName: string, id: string, event: HttpEvent) {
  const expectedVersion = parseDeleteExpectedVersion(event);
  if (expectedVersion === null) {
    return json(400, { message: 'expectedVersion obrigatório' });
  }
  const existing = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: id } },
    }),
  );
  const currentVersion = toVersion(existing.Item);
  if (currentVersion !== expectedVersion) return versionConflictResponse();

  try {
    await dynamo.send(
      new DeleteItemCommand({
        TableName: tableName,
        Key: { id: { S: id } },
        ConditionExpression:
          'attribute_not_exists(id) OR (:expectedVersion = :zero AND expiresAt <= :now) OR attribute_not_exists(version) OR version = :expectedVersion',
        ExpressionAttributeValues: {
          ':expectedVersion': { N: String(expectedVersion) },
          ':now': { N: String(Math.floor(Date.now() / 1000)) },
          ':zero': { N: '0' },
        },
      }),
    );
  } catch (caught) {
    if (isConditionalCheckFailed(caught)) return versionConflictResponse();
    throw caught;
  }

  return { statusCode: 204 };
}

async function handleGetAccount(tableName: string, sub: string) {
  const result = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: accountKey(sub) } },
    }),
  );

  if (!result.Item || isExpired(result.Item)) {
    return json(200, { id: 'me', items: [], version: 0 });
  }

  return json(200, {
    id: 'me',
    items: toBasketItems(result.Item.items),
    version: toVersion(result.Item),
  });
}

async function handlePutAccount(
  tableName: string,
  sub: string,
  event: HttpEvent,
) {
  let body: unknown;
  try {
    body = parseBody(event);
  } catch {
    return json(400, { message: 'JSON inválido' });
  }

  const items = parseBasketItems(body);
  if (!items) {
    return json(400, {
      message: 'Itens inválidos: informe productId e quantidade inteira positiva',
    });
  }
  const expectedVersion = parseExpectedVersion(body);
  if (expectedVersion === null) {
    return json(400, { message: 'expectedVersion obrigatório' });
  }

  if (items.length > 0) {
    const catalog = await fetchCatalogProducts(items.map((item) => item.productId));
    if (items.some((item) => !catalog.has(item.productId))) {
      return json(400, { message: 'Produto não encontrado no catálogo' });
    }
  }

  const key = accountKey(sub);
  const existing = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: key } },
    }),
  );
  const currentVersion = toVersion(existing.Item);
  if (currentVersion !== expectedVersion) return versionConflictResponse();
  const mergedFrom = toStringList(existing.Item?.mergedFrom);
  const expiresAt = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const nextVersion = currentVersion + 1;

  try {
    await dynamo.send(
      new PutItemCommand({
        TableName: tableName,
        Item: {
          id: { S: key },
          items: {
            L: items.map((item) => ({
              M: {
                productId: { S: item.productId },
                quantity: { N: String(item.quantity) },
              },
            })),
          },
          ...(mergedFrom.length > 0
            ? { mergedFrom: { L: mergedFrom.map((value) => ({ S: value })) } }
            : {}),
          expiresAt: { N: String(expiresAt) },
          version: { N: String(nextVersion) },
        },
        ConditionExpression:
          'attribute_not_exists(id) OR (:expectedVersion = :zero AND expiresAt <= :now) OR attribute_not_exists(version) OR version = :expectedVersion',
        ExpressionAttributeValues: {
          ':expectedVersion': { N: String(expectedVersion) },
          ':now': { N: String(Math.floor(Date.now() / 1000)) },
          ':zero': { N: '0' },
        },
      }),
    );
  } catch (caught) {
    if (isConditionalCheckFailed(caught)) return versionConflictResponse();
    throw caught;
  }

  return json(200, { id: 'me', items, version: nextVersion });
}

async function handleDeleteAccount(
  tableName: string,
  sub: string,
  event: HttpEvent,
) {
  const expectedVersion = parseDeleteExpectedVersion(event);
  if (expectedVersion === null) {
    return json(400, { message: 'expectedVersion obrigatório' });
  }
  const existing = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: accountKey(sub) } },
    }),
  );
  const currentVersion = toVersion(existing.Item);
  if (currentVersion !== expectedVersion) return versionConflictResponse();

  try {
    await dynamo.send(
      new DeleteItemCommand({
        TableName: tableName,
        Key: { id: { S: accountKey(sub) } },
        ConditionExpression:
          'attribute_not_exists(id) OR (:expectedVersion = :zero AND expiresAt <= :now) OR attribute_not_exists(version) OR version = :expectedVersion',
        ExpressionAttributeValues: {
          ':expectedVersion': { N: String(expectedVersion) },
          ':now': { N: String(Math.floor(Date.now() / 1000)) },
          ':zero': { N: '0' },
        },
      }),
    );
  } catch (caught) {
    if (isConditionalCheckFailed(caught)) return versionConflictResponse();
    throw caught;
  }
  return { statusCode: 204 };
}

async function handleMergeAccount(
  tableName: string,
  sub: string,
  event: HttpEvent,
) {
  let body: unknown;
  try {
    body = parseBody(event);
  } catch {
    return json(400, { message: 'JSON inválido' });
  }

  const anonymousBasketId =
    typeof body === 'object' &&
    body !== null &&
    'anonymousBasketId' in body &&
    typeof (body as { anonymousBasketId?: unknown }).anonymousBasketId === 'string'
      ? (body as { anonymousBasketId: string }).anonymousBasketId
      : '';

  if (!UUID_RE.test(anonymousBasketId)) {
    return json(400, { message: 'ID da sacola anônima inválido' });
  }

  const accountKeyValue = accountKey(sub);
  const [accountResult, anonymousResult] = await Promise.all([
    dynamo.send(
      new GetItemCommand({
        TableName: tableName,
        Key: { id: { S: accountKeyValue } },
      }),
    ),
    dynamo.send(
      new GetItemCommand({
        TableName: tableName,
        Key: { id: { S: anonymousBasketId } },
      }),
    ),
  ]);

  const accountItems =
    accountResult.Item && !isExpired(accountResult.Item)
      ? toBasketItems(accountResult.Item.items)
      : [];
  const accountVersion = toVersion(accountResult.Item);
  const anonymousItems =
    anonymousResult.Item && !isExpired(anonymousResult.Item)
      ? toBasketItems(anonymousResult.Item.items)
      : [];

  if (!anonymousResult.Item || isExpired(anonymousResult.Item)) {
    return json(200, { id: 'me', items: accountItems, version: accountVersion });
  }

  const mergedFrom = toStringList(accountResult.Item?.mergedFrom);
  if (mergedFrom.includes(anonymousBasketId)) {
    try {
      await dynamo.send(
        new DeleteItemCommand({
          TableName: tableName,
          Key: { id: { S: anonymousBasketId } },
        }),
      );
    } catch {
      return json(502, {
        message:
          'O merge já foi confirmado, mas a sacola anônima não pôde ser removida. Tente novamente.',
      });
    }
    return json(200, { id: 'me', items: accountItems, version: accountVersion });
  }

  const mergedItems = mergeBasketEntries(accountItems, anonymousItems);
  const catalog = await fetchCatalogProducts(
    mergedItems.map((item) => item.productId),
  );
  if (mergedItems.some((item) => !catalog.has(item.productId))) {
    return json(400, { message: 'Produto não encontrado no catálogo' });
  }

  const expiresAt = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const nextMergedFrom = [...mergedFrom, anonymousBasketId];
  const nextVersion = accountVersion + 1;

  try {
    await dynamo.send(
      new PutItemCommand({
        TableName: tableName,
        Item: {
          id: { S: accountKeyValue },
          items: {
            L: mergedItems.map((item) => ({
              M: {
                productId: { S: item.productId },
                quantity: { N: String(item.quantity) },
              },
            })),
          },
          mergedFrom: {
            L: nextMergedFrom.map((value) => ({ S: value })),
          },
          expiresAt: { N: String(expiresAt) },
          version: { N: String(nextVersion) },
        },
        ConditionExpression:
          'attribute_not_exists(id) OR (:expectedVersion = :zero AND expiresAt <= :now) OR attribute_not_exists(version) OR version = :expectedVersion',
        ExpressionAttributeValues: {
          ':expectedVersion': { N: String(accountVersion) },
          ':now': { N: String(Math.floor(Date.now() / 1000)) },
          ':zero': { N: '0' },
        },
      }),
    );
  } catch {
    return json(502, {
      message: 'Não foi possível unir a sacola. Tente novamente.',
    });
  }

  try {
    await dynamo.send(
      new DeleteItemCommand({
        TableName: tableName,
        Key: { id: { S: anonymousBasketId } },
      }),
    );
  } catch {
    return json(502, {
      message:
        'O merge foi confirmado, mas a sacola anônima não pôde ser removida. Tente novamente.',
    });
  }

  return json(200, { id: 'me', items: mergedItems, version: nextVersion });
}

async function handleCheckout(
  tableName: string,
  id: string,
  body: string,
  userSub?: string,
) {
  const result = await dynamo.send(
    new GetItemCommand({
      TableName: tableName,
      Key: { id: { S: id } },
    }),
  );

  const items =
    result.Item && !isExpired(result.Item) ? toBasketItems(result.Item.items) : [];

  if (items.length === 0) {
    return json(400, { message: 'Sacola vazia' });
  }

  const payment = await resolvePayment(tableName, id, body);
  if(!payment){
    return json(400, {message: "Forma de pagamento inválida"})
  }

  const catalog = await fetchCatalogProducts(items.map((item) => item.productId));
  const orderItems = [];
  let totalItems = 0;
  let totalAmount = 0;

  for (const item of items) {
    const product = catalog.get(item.productId);
    if (!product) {
      return json(400, { message: 'Produto não encontrado no catálogo' });
    }

    const subtotal = Number((product.price * item.quantity).toFixed(2));
    totalItems += item.quantity;
    totalAmount += subtotal;
    orderItems.push({
      productId: item.productId,
      scent: product.scent,
      size: product.size,
      unitPrice: product.price,
      quantity: item.quantity,
      subtotal,
    });
  }

  //PARCELA MÍNIMA DE R$ 10, NO MÁXIMO 12X
  const maxInstallments = Math.max(1, Math.min(12, Math.floor(Math.round(totalAmount * 100) / 1000)));
  if ((payment.installments ?? 1) > maxInstallments) {
    return json(400, { message: 'Número de parcelas inválido' });
  }

  const orderId = randomUUID();
  const detail = {
    orderId,
    createdAt: new Date().toISOString(),
    currency: 'BRL',
    payment,
    items: orderItems,
    totalItems,
    totalAmount: Number(totalAmount.toFixed(2)),
    ...(userSub ? { userSub } : {}),
  };

  const eventResult = await eventBridge.send(
    new PutEventsCommand({
      Entries: [
        {
          EventBusName: env('EVENT_BUS_NAME'),
          Source: 'volatille.basket',
          DetailType: 'CheckoutRequested',
          Detail: JSON.stringify(detail),
        },
      ],
    }),
  );

  if ((eventResult.FailedEntryCount ?? 0) > 0) {
    return json(502, { message: 'Não foi possível iniciar o processamento do pedido' });
  }

  await dynamo.send(
    new DeleteItemCommand({
      TableName: tableName,
      Key: { id: { S: id } },
    }),
  );

  return json(202, { orderId });
}

export async function handler(event: HttpEvent) {
  if (!hasValidOriginHeader(event)) {
    return forbiddenOriginResponse();
  }

  const tableName = env('TABLE_NAME');
  const method = event.requestContext?.http?.method?.toUpperCase();
  const rawPath = event.rawPath ?? '';
  const routeKey = event.routeKey ?? '';
  const sub = event.requestContext?.authorizer?.jwt?.claims?.sub;
  const isAccountBasket =
    rawPath === '/api/basket/me' || routeKey.endsWith('/api/basket/me');
  const isAccountMerge =
    rawPath.endsWith('/api/basket/me/merge') ||
    routeKey.endsWith('/api/basket/me/merge');
  const isAccountCards =
    rawPath.includes('/api/basket/me/cards') ||
    routeKey.includes('/api/basket/me/cards');
  const isAccountCheckout =
    rawPath.endsWith('/api/basket/me/checkout-auth') ||
    routeKey.endsWith('/api/basket/me/checkout-auth');
  const isAuthCheckout =
    event.rawPath?.endsWith('/checkout-auth') ||
    event.routeKey?.endsWith('/checkout-auth');
  const body = event.isBase64Encoded
    ? Buffer.from(event.body ?? '', 'base64').toString('utf8')
    : (event.body ?? '');

  if (isAccountCards) {
    if (!sub) {
      return json(401, { message: 'Autenticação inválida' });
    }
    return handleCards(
      tableName,
      accountKey(sub),
      method,
      body,
      event.pathParameters?.cardId,
    );
  }

  if (isAccountMerge) {
    if (!sub) {
      return json(401, { message: 'Autenticação inválida' });
    }
    if (method === 'POST') {
      return handleMergeAccount(tableName, sub, event);
    }
    return json(405, { message: 'Método não permitido' });
  }

  if (isAccountBasket) {
    if (!sub) {
      return json(401, { message: 'Autenticação inválida' });
    }
    if (method === 'GET') {
      return handleGetAccount(tableName, sub);
    }
    if (method === 'PUT') {
      return handlePutAccount(tableName, sub, event);
    }
    if (method === 'DELETE') {
      return handleDeleteAccount(tableName, sub, event);
    }
    return json(405, { message: 'Método não permitido' });
  }

  if (isAccountCheckout) {
    if (!sub) {
      return json(401, { message: 'Autenticação inválida' });
    }
    if (method === 'POST') {
      return handleCheckout(tableName, accountKey(sub), body, sub);
    }
    return json(405, { message: 'Método não permitido' });
  }

  const id = event.pathParameters?.id;
  if (!id || !UUID_RE.test(id)) {
    return json(400, { message: 'ID da sacola inválido' });
  }

  if (method === 'GET') {
    return handleGet(tableName, id);
  }
  if (method === 'PUT') {
    return handlePut(tableName, id, event);
  }
  if (method === 'DELETE') {
    return handleDelete(tableName, id, event);
  }
  if (method === 'POST' && (event.rawPath?.endsWith('/checkout') || event.routeKey?.endsWith('/checkout'))) {
    return handleCheckout(tableName, id, body);
  }
  if (method === 'POST' && isAuthCheckout) {
    if (!sub) {
      return json(401, { message: 'Autenticação inválida' });
    }
    return handleCheckout(tableName, id, body, sub);
  }

  return json(405, { message: 'Método não permitido' });
}
