import type { Product } from '../../../src/types/Product.js';

type CartItem = {
  product: Product;
  quantity: number;
};

type BasketEntry = {
  productId: string;
  quantity: number;
};

type BasketSnapshot = {
  items: BasketEntry[];
  version: number;
};

type CartViewItem = {
  name: string;
  size: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

type CartView = {
  items: CartViewItem[];
  totalItems: number;
  totalAmount: number;
};

type CartBlock = {
  type: 'cart';
  data: {
    items: CartItem[];
    totalItems: number;
    totalAmount: number;
  };
};

type MutationResult = {
  block: CartBlock;
  view: CartView;
};

export type CartApiClient = {
  request(path: string, init?: RequestInit): Promise<Response>;
};

export type CartToolsContext = {
  apiClient: CartApiClient;
  accessToken?: string;
  anonymousBasketId?: string;
};

export type CartTools = {
  ver_sacola(): Promise<CartView>;
  adicionar_item(input: { productId: string; quantity?: number }): Promise<MutationResult>;
  alterar_quantidade(input: { productId: string; quantity: number }): Promise<MutationResult>;
  remover_item(input: { productId: string }): Promise<MutationResult>;
};

export class CartToolError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function structuredError(code: string, message: string): never {
  throw new CartToolError(code, message);
}

function isBasketEntry(value: unknown): value is BasketEntry {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.productId === 'string' &&
    candidate.productId.trim().length > 0 &&
    typeof candidate.quantity === 'number' &&
    Number.isInteger(candidate.quantity) &&
    candidate.quantity > 0
  );
}

function isProduct(value: unknown): value is Product {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.scent === 'string' &&
    typeof candidate.size === 'string' &&
    typeof candidate.price === 'number'
  );
}

function parseBasketSnapshot(value: unknown): BasketSnapshot {
  if (typeof value !== 'object' || value === null) {
    structuredError('INVALID_CART_RESPONSE', 'A resposta da sacola não é válida.');
  }
  const candidate = value as Record<string, unknown>;
  if (
    !Array.isArray(candidate.items) ||
    !candidate.items.every(isBasketEntry) ||
    typeof candidate.version !== 'number' ||
    !Number.isInteger(candidate.version) ||
    candidate.version < 0
  ) {
    structuredError('INVALID_CART_RESPONSE', 'A resposta da sacola não é válida.');
  }
  return { items: candidate.items, version: candidate.version };
}

async function requestJson(
  apiClient: CartApiClient,
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  let response: Response;
  try {
    response = await apiClient.request(path, init);
  } catch {
    structuredError('CART_CONNECTION_ERROR', 'Não foi possível acessar a sacola. Confira sua conexão.');
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const message =
      typeof data === 'object' &&
      data !== null &&
      'message' in data &&
      typeof (data as { message?: unknown }).message === 'string'
        ? (data as { message: string }).message
        : 'Não foi possível acessar a sacola.';
    if (response.status === 401 || response.status === 403) {
      structuredError('CART_ACCESS_DENIED', 'Você não tem acesso a essa sacola.');
    }
    if (response.status === 409) {
      structuredError('BASKET_VERSION_CONFLICT', message);
    }
    structuredError('CART_API_ERROR', message);
  }

  return data;
}

function basketPath(context: CartToolsContext): string {
  if (context.accessToken) return '/api/basket/me';
  if (!context.anonymousBasketId || !UUID_RE.test(context.anonymousBasketId)) {
    structuredError('INVALID_ANONYMOUS_BASKET', 'Sacola anônima inválida.');
  }
  return `/api/basket/${context.anonymousBasketId}`;
}

function basketHeaders(context: CartToolsContext, jsonBody = false): Record<string,string> {
  return {
    ...(context.accessToken ? { Authorization: `Bearer ${context.accessToken}` } : {}),
    ...(jsonBody ? { 'content-type': 'application/json' } : {}),
  };
}

async function readCart(context: CartToolsContext): Promise<BasketSnapshot> {
  const data = await requestJson(context.apiClient, basketPath(context), {
    headers: basketHeaders(context),
  });
  return parseBasketSnapshot(data);
}

async function writeCart(
  context: CartToolsContext,
  items: BasketEntry[],
  expectedVersion: number,
): Promise<BasketSnapshot> {
  const data = await requestJson(context.apiClient, basketPath(context), {
    method: 'PUT',
    headers: basketHeaders(context, true),
    body: JSON.stringify({ items, expectedVersion }),
  });
  return parseBasketSnapshot(data);
}

async function resolveCatalog(
  apiClient: CartApiClient,
  productIds: string[],
): Promise<Map<string, Product>> {
  const data = await requestJson(apiClient, '/api/products');
  if (!Array.isArray(data) || !data.every(isProduct)) {
    structuredError('INVALID_CATALOG_RESPONSE', 'O catálogo retornou dados inválidos.');
  }
  const products = new Map(data.map((product) => [product.id, product]));
  for (const productId of productIds) {
    if (!products.has(productId)) {
      structuredError('PRODUCT_NOT_FOUND', 'Produto não encontrado no catálogo.');
    }
  }
  return products;
}

function buildView(
  snapshot: BasketSnapshot,
  catalog: Map<string, Product>,
): CartView {
  let totalItems = 0;
  let totalAmount = 0;
  const items = snapshot.items.map((entry) => {
    const product = catalog.get(entry.productId);
    if (!product) {
      structuredError('PRODUCT_NOT_FOUND', 'Produto não encontrado no catálogo.');
    }
    const subtotal = Number((product.price * entry.quantity).toFixed(2));
    totalItems += entry.quantity;
    totalAmount += subtotal;
    return {
      name: product.scent,
      size: product.size,
      quantity: entry.quantity,
      unitPrice: product.price,
      subtotal,
    };
  });
  return {
    items,
    totalItems,
    totalAmount: Number(totalAmount.toFixed(2)),
  };
}

function buildBlock(
  snapshot: BasketSnapshot,
  catalog: Map<string, Product>,
): CartBlock {
  let totalItems = 0;
  let totalAmount = 0;
  const items = snapshot.items.map((entry) => {
    const product = catalog.get(entry.productId);
    if (!product) {
      structuredError('PRODUCT_NOT_FOUND', 'Produto não encontrado no catálogo.');
    }
    totalItems += entry.quantity;
    totalAmount += product.price * entry.quantity;
    return { product, quantity: entry.quantity };
  });
  return {
    type: 'cart',
    data: {
      items,
      totalItems,
      totalAmount: Number(totalAmount.toFixed(2)),
    },
  };
}

async function mutation(
  context: CartToolsContext,
  productIds: string[],
  apply: (items: BasketEntry[]) => BasketEntry[],
): Promise<MutationResult> {
  let snapshot = await readCart(context);
  const catalog = await resolveCatalog(context.apiClient, productIds);
  let nextItems = apply(snapshot.items);
  try {
    snapshot = await writeCart(context, nextItems, snapshot.version);
  } catch (caught) {
    if (!(caught instanceof CartToolError) || caught.code !== 'BASKET_VERSION_CONFLICT') {
      throw caught;
    }
    snapshot = await readCart(context);
    nextItems = apply(snapshot.items);
    snapshot = await writeCart(context, nextItems, snapshot.version);
  }
  return {
    block: buildBlock(snapshot, catalog),
    view: buildView(snapshot, catalog),
  };
}

export function createCartTools(context: CartToolsContext): CartTools {
  return {
    async ver_sacola() {
      const snapshot = await readCart(context);
      const catalog = await resolveCatalog(
        context.apiClient,
        snapshot.items.map((item) => item.productId),
      );
      return buildView(snapshot, catalog);
    },

    async adicionar_item(input) {
      const productId = input.productId?.trim();
      const quantity = input.quantity ?? 1;
      if (!productId) structuredError('INVALID_PRODUCT_ID', 'Informe o ID do produto.');
      if (!Number.isInteger(quantity) || quantity <= 0) {
        structuredError('INVALID_QUANTITY', 'Quantidade deve ser um inteiro positivo.');
      }
      return mutation(context, [productId], (items) => {
        const existing = items.find((item) => item.productId === productId);
        return existing
          ? items.map((item) =>
              item.productId === productId
                ? { ...item, quantity: item.quantity + quantity }
                : item,
            )
          : [...items, { productId, quantity }];
      });
    },

    async alterar_quantidade(input) {
      const productId = input.productId?.trim();
      if (!productId) structuredError('INVALID_PRODUCT_ID', 'Informe o ID do produto.');
      if (!Number.isInteger(input.quantity) || input.quantity < 0) {
        structuredError('INVALID_QUANTITY', 'Quantidade deve ser um inteiro maior ou igual a zero.');
      }
      return mutation(context, [productId], (items) =>
        input.quantity === 0
          ? items.filter((item) => item.productId !== productId)
          : items.map((item) =>
              item.productId === productId
                ? { ...item, quantity: input.quantity }
                : item,
            ),
      );
    },

    async remover_item(input) {
      const productId = input.productId?.trim();
      if (!productId) structuredError('INVALID_PRODUCT_ID', 'Informe o ID do produto.');
      return mutation(context, [productId], (items) =>
        items.filter((item) => item.productId !== productId),
      );
    },
  };
}

export function createHttpCartApiClient(
  baseUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): CartApiClient {
  return {
    request(path, init) {
      return fetchImpl(`${baseUrl}${path}`, init);
    },
  };
}
