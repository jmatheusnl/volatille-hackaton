import type { CartApiClient } from '../lambda/basket/agent-cart-tools';
import {
  CartToolError,
  createCartTools,
} from '../lambda/basket/agent-cart-tools';

const product = {
  id: 'lavanda-100',
  scent: 'Lavanda',
  description: 'Aroma',
  size: '100ml',
  price: 89.9,
  categories: ['Suaves'],
  image: '/lavanda.jpg',
  longDescription: 'Aroma',
  olfactoryNotes: [],
  recommendedSpaces: [],
  occasions: [],
  faqs: [],
  keywords: [],
};

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

function createApiClient(
  handler: (path: string, init?: RequestInit) => Promise<Response>,
): CartApiClient {
  return { request: jest.fn(handler) };
}

describe('agent cart tools', () => {
  test('ver_sacola resolve nome, tamanho, preço unitário e subtotal pelo catálogo', async () => {
    const apiClient = createApiClient(async (path) => {
      if (path === '/api/basket/11111111-2222-3333-4444-555555555555') {
        return jsonResponse({
          id: '11111111-2222-3333-4444-555555555555',
          items: [{ productId: 'lavanda-100', quantity: 2 }],
          version: 3,
        });
      }
      if (path === '/api/products') return jsonResponse([product]);
      throw new Error(`unexpected path ${path}`);
    });
    const tools = createCartTools({
      apiClient,
      anonymousBasketId: '11111111-2222-3333-4444-555555555555',
    });

    await expect(tools.ver_sacola()).resolves.toEqual({
      items: [{
        name: 'Lavanda',
        size: '100ml',
        quantity: 2,
        unitPrice: 89.9,
        subtotal: 179.8,
      }],
      totalItems: 2,
      totalAmount: 179.8,
    });
  });

  test('adicionar_item soma quantidade repetida e retorna bloco cart', async () => {
    let putBody = '';
    const apiClient = createApiClient(async (path, init) => {
      if (path === '/api/basket/me' && init?.method === 'PUT') {
        putBody = String(init.body);
        return jsonResponse({
          id: 'me',
          items: [{ productId: 'lavanda-100', quantity: 3 }],
          version: 2,
        });
      }
      if (path === '/api/basket/me') {
        return jsonResponse({
          id: 'me',
          items: [{ productId: 'lavanda-100', quantity: 1 }],
          version: 1,
        });
      }
      if (path === '/api/products') return jsonResponse([product]);
      throw new Error(`unexpected path ${path}`);
    });
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });

    const result = await tools.adicionar_item({
      productId: 'lavanda-100',
      quantity: 2,
    });

    expect(JSON.parse(putBody)).toEqual({
      items: [{ productId: 'lavanda-100', quantity: 3 }],
      expectedVersion: 1,
    });
    expect(result.block.data.items[0]?.quantity).toBe(3);
    expect(result.block.data.totalAmount).toBe(269.7);
    expect(apiClient.request).toHaveBeenCalledWith(
      '/api/basket/me',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer token-sub-a' }),
      }),
    );
  });

  test('alterar_quantidade zero remove o item', async () => {
    const apiClient = createApiClient(async (path, init) => {
      if (path === '/api/basket/me' && init?.method === 'PUT') {
        return jsonResponse({ id: 'me', items: [], version: 2 });
      }
      if (path === '/api/basket/me') {
        return jsonResponse({
          id: 'me',
          items: [{ productId: 'lavanda-100', quantity: 2 }],
          version: 1,
        });
      }
      if (path === '/api/products') return jsonResponse([product]);
      throw new Error(`unexpected path ${path}`);
    });
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });

    const result = await tools.alterar_quantidade({
      productId: 'lavanda-100',
      quantity: 0,
    });

    expect(result.block.data.items).toEqual([]);
    expect(result.view.items).toEqual([]);
  });

  test('remover_item tira o item da sacola', async () => {
    const apiClient = createApiClient(async (path, init) => {
      if (path === '/api/basket/me' && init?.method === 'PUT') {
        return jsonResponse({ id: 'me', items: [], version: 2 });
      }
      if (path === '/api/basket/me') {
        return jsonResponse({
          id: 'me',
          items: [{ productId: 'lavanda-100', quantity: 2 }],
          version: 1,
        });
      }
      if (path === '/api/products') return jsonResponse([product]);
      throw new Error(`unexpected path ${path}`);
    });
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });

    const result = await tools.remover_item({ productId: 'lavanda-100' });
    expect(result.block.data.items).toEqual([]);
  });

  test('produto inexistente retorna erro estruturado sem escrever', async () => {
    const apiClient = createApiClient(async (path, init) => {
      if (path === '/api/basket/me') {
        return jsonResponse({ id: 'me', items: [], version: 0 });
      }
      if (path === '/api/products') return jsonResponse([]);
      if (init?.method === 'PUT') throw new Error('não deve escrever');
      throw new Error(`unexpected path ${path}`);
    });
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });

    await expect(
      tools.adicionar_item({ productId: 'produto-inexistente' }),
    ).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
      message: 'Produto não encontrado no catálogo.',
    });
  });

  test('quantidade inválida retorna erro estruturado sem chamar API', async () => {
    const apiClient = createApiClient(async () => jsonResponse({}));
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });

    await expect(
      tools.adicionar_item({ productId: 'lavanda-100', quantity: 0 }),
    ).rejects.toMatchObject({ code: 'INVALID_QUANTITY' });
    expect(apiClient.request).not.toHaveBeenCalled();
  });

  test('sacola de outro dono inacessível retorna erro estruturado', async () => {
    const apiClient = createApiClient(async () => jsonResponse({ message: 'Forbidden' }, 403));
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-b' });

    await expect(tools.ver_sacola()).rejects.toMatchObject({
      code: 'CART_ACCESS_DENIED',
      message: 'Você não tem acesso a essa sacola.',
    });
  });

  test('conflito de versão recarrega, reaplica intenção e tenta uma vez', async () => {
    let getCount = 0;
    let putCount = 0;
    const apiClient = createApiClient(async (path, init) => {
      if (path === '/api/basket/me' && init?.method === 'PUT') {
        putCount += 1;
        if (putCount === 1) {
          return jsonResponse({ message: 'Conflito' }, 409);
        }
        const body = JSON.parse(String(init.body)) as {
          items: Array<{ productId: string; quantity: number }>;
          expectedVersion: number;
        };
        expect(body.expectedVersion).toBe(2);
        expect(body.items).toEqual([
          { productId: 'lavanda-100', quantity: 4 },
        ]);
        return jsonResponse({ id: 'me', items: body.items, version: 3 });
      }
      if (path === '/api/basket/me') {
        getCount += 1;
        return jsonResponse({
          id: 'me',
          items: getCount === 1
            ? [{ productId: 'lavanda-100', quantity: 1 }]
            : [{ productId: 'lavanda-100', quantity: 2 }],
          version: getCount === 1 ? 1 : 2,
        });
      }
      if (path === '/api/products') return jsonResponse([product]);
      throw new Error(`unexpected path ${path}`);
    });
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });

    const result = await tools.adicionar_item({
      productId: 'lavanda-100',
      quantity: 2,
    });

    expect(getCount).toBe(2);
    expect(putCount).toBe(2);
    expect(result.block.data.items[0]?.quantity).toBe(4);
  });

  test('erro estruturado é CartToolError', async () => {
    const apiClient = createApiClient(async () => jsonResponse({}, 500));
    const tools = createCartTools({ apiClient, accessToken: 'token-sub-a' });
    await expect(tools.ver_sacola()).rejects.toBeInstanceOf(CartToolError);
  });
});
