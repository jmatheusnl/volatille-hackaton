const mockDynamoSend = jest.fn();
const mockLambdaSend = jest.fn();
const mockEventBridgeSend = jest.fn();

jest.mock('@aws-sdk/client-dynamodb', () => {
  const actual = jest.requireActual('@aws-sdk/client-dynamodb');
  return {
    ...actual,
    DynamoDBClient: jest.fn(() => ({
      send: (...args: unknown[]) => mockDynamoSend(...args),
    })),
  };
});

jest.mock('@aws-sdk/client-lambda', () => {
  const actual = jest.requireActual('@aws-sdk/client-lambda');
  return {
    ...actual,
    LambdaClient: jest.fn(() => ({
      send: (...args: unknown[]) => mockLambdaSend(...args),
    })),
  };
});

jest.mock('@aws-sdk/client-eventbridge', () => {
  const actual = jest.requireActual('@aws-sdk/client-eventbridge');
  return {
    ...actual,
    EventBridgeClient: jest.fn(() => ({
      send: (...args: unknown[]) => mockEventBridgeSend(...args),
    })),
  };
});

import { handler } from '../lambda/basket/http';

const VALID_BASKET_ID = '11111111-2222-3333-4444-555555555555';
const ORIGIN_SECRET = 'test-origin-secret';

function makeEvent(
  method: string,
  options: {
    id?: string;
    body?: string | null;
    rawPath?: string;
    headers?: Record<string, string | undefined>;
    sub?: string;
    account?: boolean;
    queryStringParameters?: { expectedVersion?: string };
  } = {},
) {
  return {
    headers: options.headers ?? { 'x-origin-verify': ORIGIN_SECRET },
    pathParameters: options.account
      ? undefined
      : { id: options.id ?? VALID_BASKET_ID },
    body: options.body ?? null,
    queryStringParameters: options.queryStringParameters,
    rawPath: options.rawPath ?? `/api/basket/${options.id ?? VALID_BASKET_ID}`,
    requestContext: {
      http: { method },
      ...(options.sub
        ? {
            authorizer: {
              jwt: { claims: { sub: options.sub } },
            },
          }
        : {}),
    },
  };
}

function catalogPayload(products: Record<string, { price: number; scent: string; size: string }>) {
  return {
    Payload: Buffer.from(JSON.stringify({ products })),
  };
}

function parseJsonBody(response: { statusCode: number; body?: string }) {
  return JSON.parse(response.body ?? '{}');
}
const PIX_BODY = JSON.stringify({ payment: { method: 'pix' } });

describe('Basket HTTP Lambda', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.TABLE_NAME = 'basket-table';
    process.env.PRICE_LOOKUP_FUNCTION_NAME = 'price-lookup-fn';
    process.env.EVENT_BUS_NAME = 'volatille-bus';
    process.env.ORIGIN_VERIFY_SECRET = ORIGIN_SECRET;
  });

  describe('proteção de origem (cabeçalho secreto)', () => {
    test('recusa chamada sem cabeçalho x-origin-verify com 403', async () => {
      const response = await handler(makeEvent('GET', { headers: {} }));
      expect(response.statusCode).toBe(403);
      expect(mockDynamoSend).not.toHaveBeenCalled();
    });

    test('recusa chamada com cabeçalho x-origin-verify inválido com 403', async () => {
      const response = await handler(
        makeEvent('GET', { headers: { 'x-origin-verify': 'segredo-errado' } }),
      );
      expect(response.statusCode).toBe(403);
      expect(mockDynamoSend).not.toHaveBeenCalled();
    });
  });

  describe('validação da sacola', () => {
    test('rejeita ID da sacola que não é UUID', async () => {
      const response = await handler(makeEvent('GET', { id: 'nao-e-uuid' }));
      expect(response.statusCode).toBe(400);
      expect(mockDynamoSend).not.toHaveBeenCalled();
    });

    test('PUT rejeita JSON inválido', async () => {
      const response = await handler(makeEvent('PUT', { body: '{invalido' }));
      expect(response.statusCode).toBe(400);
      expect(mockDynamoSend).not.toHaveBeenCalled();
    });

    test.each([
      ['sem items', JSON.stringify({})],
      ['items não é array', JSON.stringify({ items: 'abc' })],
      ['productId vazio', JSON.stringify({ items: [{ productId: '  ', quantity: 1 }] })],
      ['quantidade zero', JSON.stringify({ items: [{ productId: 'lavanda-100', quantity: 0 }] })],
      ['quantidade negativa', JSON.stringify({ items: [{ productId: 'lavanda-100', quantity: -2 }] })],
      ['quantidade decimal', JSON.stringify({ items: [{ productId: 'lavanda-100', quantity: 1.5 }] })],
      [
        'productId duplicado',
        JSON.stringify({
          items: [
            { productId: 'lavanda-100', quantity: 1 },
            { productId: 'lavanda-100', quantity: 2 },
          ],
        }),
      ],
    ])('PUT rejeita payload inválido (%s)', async (_label, body) => {
      const response = await handler(makeEvent('PUT', { body }));
      expect(response.statusCode).toBe(400);
      expect(mockLambdaSend).not.toHaveBeenCalled();
      expect(mockDynamoSend).not.toHaveBeenCalled();
    });

    test('PUT rejeita produto inexistente no catálogo', async () => {
      mockLambdaSend.mockResolvedValueOnce(catalogPayload({}));

      const response = await handler(
        makeEvent('PUT', {
          body: JSON.stringify({
            items: [{ productId: 'inexistente', quantity: 1 }],
            expectedVersion: 0,
          }),
        }),
      );

      expect(response.statusCode).toBe(400);
      expect(parseJsonBody(response).message).toMatch(/Produto não encontrado/i);
      expect(mockDynamoSend).not.toHaveBeenCalled();
    });

    test('PUT grava itens válidos com TTL de 30 dias no DynamoDB', async () => {
      mockLambdaSend.mockResolvedValueOnce(
        catalogPayload({
          'lavanda-100': { price: 89.9, scent: 'Lavanda', size: '100ml' },
        }),
      );
      mockDynamoSend
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({});

      const response = await handler(
        makeEvent('PUT', {
          body: JSON.stringify({
            items: [{ productId: 'lavanda-100', quantity: 2 }],
            expectedVersion: 0,
          }),
        }),
      );

      expect(response.statusCode).toBe(200);
      expect(parseJsonBody(response)).toEqual({
        id: VALID_BASKET_ID,
        items: [{ productId: 'lavanda-100', quantity: 2 }],
        version: 1,
      });

      expect(mockDynamoSend).toHaveBeenCalledTimes(2);
      const putCmd = mockDynamoSend.mock.calls[1][0];
      expect(Number(putCmd.input.Item.expiresAt.N)).toBeGreaterThan(Math.floor(Date.now() / 1000));
    });

    test('PUT antigo sem atributo version aceita expectedVersion 0', async () => {
      mockLambdaSend.mockResolvedValueOnce(
        catalogPayload({
          'lavanda-100': { price: 89.9, scent: 'Lavanda', size: '100ml' },
        }),
      );
      mockDynamoSend
        .mockResolvedValueOnce({
          Item: {
            id: { S: VALID_BASKET_ID },
            items: {
              L: [{
                M: {
                  productId: { S: 'lavanda-100' },
                  quantity: { N: '1' },
                },
              }],
            },
            expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
          },
        })
        .mockResolvedValueOnce({});

      const response = await handler(
        makeEvent('PUT', {
          body: JSON.stringify({
            items: [{ productId: 'lavanda-100', quantity: 2 }],
            expectedVersion: 0,
          }),
        }),
      );

      expect(response.statusCode).toBe(200);
      const putCmd = mockDynamoSend.mock.calls[1][0];
      expect(putCmd.input.ConditionExpression).toContain(
        'attribute_not_exists(version)',
      );
      expect(putCmd.input.ConditionExpression).toContain(
        ':expectedVersion = :zero',
      );
      expect(putCmd.input.ConditionExpression).not.toContain(
        ':expectedVersion = 0',
      );
      expect(putCmd.input.ExpressionAttributeValues[':zero']).toEqual({
        N: '0',
      });
    });

    test('DELETE antigo sem atributo version aceita expectedVersion 0', async () => {
      mockDynamoSend
        .mockResolvedValueOnce({
          Item: {
            id: { S: VALID_BASKET_ID },
            items: {
              L: [{
                M: {
                  productId: { S: 'lavanda-100' },
                  quantity: { N: '1' },
                },
              }],
            },
            expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
          },
        })
        .mockResolvedValueOnce({});

      const response = await handler(
        makeEvent('DELETE', {
          queryStringParameters: { expectedVersion: '0' },
        }),
      );

      expect(response.statusCode).toBe(204);
      const deleteCmd = mockDynamoSend.mock.calls[1][0];
      expect(deleteCmd.input.ConditionExpression).toContain(
        'attribute_not_exists(version)',
      );
      expect(deleteCmd.input.ConditionExpression).toContain(
        ':expectedVersion = :zero',
      );
      expect(deleteCmd.input.ExpressionAttributeValues[':zero']).toEqual({
        N: '0',
      });
    });

    test('PUT da conta antigo sem atributo version aceita expectedVersion 0', async () => {
      mockLambdaSend.mockResolvedValueOnce(
        catalogPayload({
          'lavanda-100': { price: 89.9, scent: 'Lavanda', size: '100ml' },
        }),
      );
      mockDynamoSend
        .mockResolvedValueOnce({
          Item: {
            id: { S: 'account#sub-a' },
            items: {
              L: [{
                M: {
                  productId: { S: 'lavanda-100' },
                  quantity: { N: '1' },
                },
              }],
            },
            expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
          },
        })
        .mockResolvedValueOnce({});

      const response = await handler(
        makeEvent('PUT', {
          account: true,
          sub: 'sub-a',
          rawPath: '/api/basket/me',
          body: JSON.stringify({
            items: [{ productId: 'lavanda-100', quantity: 2 }],
            expectedVersion: 0,
          }),
        }),
      );

      expect(response.statusCode).toBe(200);
      const putCmd = mockDynamoSend.mock.calls[1][0];
      expect(putCmd.input.ConditionExpression).toContain(
        ':expectedVersion = :zero',
      );
      expect(putCmd.input.ExpressionAttributeValues[':zero']).toEqual({
        N: '0',
      });
    });

    test('DELETE da conta antigo sem atributo version aceita expectedVersion 0', async () => {
      mockDynamoSend
        .mockResolvedValueOnce({
          Item: {
            id: { S: 'account#sub-a' },
            items: {
              L: [{
                M: {
                  productId: { S: 'lavanda-100' },
                  quantity: { N: '1' },
                },
              }],
            },
            expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
          },
        })
        .mockResolvedValueOnce({});

      const response = await handler(
        makeEvent('DELETE', {
          account: true,
          sub: 'sub-a',
          rawPath: '/api/basket/me',
          queryStringParameters: { expectedVersion: '0' },
        }),
      );

      expect(response.statusCode).toBe(204);
      const deleteCmd = mockDynamoSend.mock.calls[1][0];
      expect(deleteCmd.input.ConditionExpression).toContain(
        ':expectedVersion = :zero',
      );
      expect(deleteCmd.input.ExpressionAttributeValues[':zero']).toEqual({
        N: '0',
      });
    });

    test('PUT rejeita expectedVersion ausente ou tipo inválido com 400', async () => {
      const missing = await handler(
        makeEvent('PUT', {
          body: JSON.stringify({
            items: [{ productId: 'lavanda-100', quantity: 1 }],
          }),
        }),
      );
      const invalid = await handler(
        makeEvent('PUT', {
          body: JSON.stringify({
            items: [{ productId: 'lavanda-100', quantity: 1 }],
            expectedVersion: '0',
          }),
        }),
      );

      expect(missing.statusCode).toBe(400);
      expect(invalid.statusCode).toBe(400);
      expect(mockDynamoSend).not.toHaveBeenCalled();
      expect(mockLambdaSend).not.toHaveBeenCalled();
    });
  });

  describe('checkout com recálculo de preço no servidor', () => {
    test('retorna 400 quando a sacola está vazia ou expirada', async () => {
      mockDynamoSend.mockResolvedValueOnce({
        Item: {
          id: { S: VALID_BASKET_ID },
          items: { L: [{ M: { productId: { S: 'lavanda-100' }, quantity: { N: '1' } } }] },
          expiresAt: { N: String(Math.floor(Date.now() / 1000) - 10) },
        },
      });

      const response = await handler(
        makeEvent('POST', {
          rawPath: `/api/basket/${VALID_BASKET_ID}/checkout-auth`,
          body: PIX_BODY,
          sub: 'sub-a',
        }),
      );

      expect(response.statusCode).toBe(400);
      expect(mockEventBridgeSend).not.toHaveBeenCalled();
    });

    test('recalcula preços via catálogo, publica CheckoutRequested e apaga a sacola', async () => {
      mockDynamoSend
        .mockResolvedValueOnce({
          Item: {
            id: { S: VALID_BASKET_ID },
            items: {
              L: [
                { M: { productId: { S: 'lavanda-100' }, quantity: { N: '2' } } },
                { M: { productId: { S: 'capim-250' }, quantity: { N: '1' } } },
              ],
            },
            expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
          },
        })
        .mockResolvedValueOnce({});

      mockLambdaSend.mockResolvedValueOnce(
        catalogPayload({
          'lavanda-100': { price: 89.9, scent: 'Lavanda', size: '100ml' },
          'capim-250': { price: 149.5, scent: 'Capim-limão', size: '250ml' },
        }),
      );
      mockEventBridgeSend.mockResolvedValueOnce({ FailedEntryCount: 0 });

      const response = await handler(
        makeEvent('POST', {
          rawPath: `/api/basket/${VALID_BASKET_ID}/checkout-auth`,
          body: PIX_BODY,
          sub: 'sub-a',
        }),
      );

      expect(response.statusCode).toBe(202);
      const body = parseJsonBody(response);
      expect(body.orderId).toBeTruthy();

      expect(mockEventBridgeSend).toHaveBeenCalledTimes(1);
      const putEventsCmd = mockEventBridgeSend.mock.calls[0][0];
      const entry = putEventsCmd.input.Entries[0];
      expect(entry.Source).toBe('volatille.basket');
      expect(entry.DetailType).toBe('CheckoutRequested');

      const detail = JSON.parse(entry.Detail);
      expect(detail.orderId).toBe(body.orderId);
      expect(detail.currency).toBe('BRL');
      expect(detail.totalItems).toBe(3);
      expect(detail.totalAmount).toBe(329.3);
      expect(detail.userSub).toBe('sub-a');
      expect(detail.items).toEqual([
        {
          productId: 'lavanda-100',
          scent: 'Lavanda',
          size: '100ml',
          unitPrice: 89.9,
          quantity: 2,
          subtotal: 179.8,
        },
        {
          productId: 'capim-250',
          scent: 'Capim-limão',
          size: '250ml',
          unitPrice: 149.5,
          quantity: 1,
          subtotal: 149.5,
        },
      ]);

      // Sacola é apagada após publicação bem-sucedida
      expect(mockDynamoSend).toHaveBeenCalledTimes(2);
    });

    test('não apaga a sacola quando a publicação no EventBridge falha', async () => {
      mockDynamoSend.mockResolvedValueOnce({
        Item: {
          id: { S: VALID_BASKET_ID },
          items: {
            L: [{ M: { productId: { S: 'lavanda-100' }, quantity: { N: '1' } } }],
          },
          expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
        },
      });
      mockLambdaSend.mockResolvedValueOnce(
        catalogPayload({
          'lavanda-100': { price: 89.9, scent: 'Lavanda', size: '100ml' },
        }),
      );
      mockEventBridgeSend.mockResolvedValueOnce({ FailedEntryCount: 1 });

      const response = await handler(
        makeEvent('POST', {
          rawPath: `/api/basket/${VALID_BASKET_ID}/checkout-auth`,
          body: PIX_BODY,
          sub: 'sub-a',
        }),
      );

      expect(response.statusCode).toBe(502);
      // Apenas o GetItem inicial deve ter sido chamado; DeleteItem não pode ocorrer
      expect(mockDynamoSend).toHaveBeenCalledTimes(1);
    });

    describe('sacola da conta e merge', () => {
      test('merge soma item repetido e grava mergedFrom', async () => {
        mockDynamoSend
          .mockResolvedValueOnce({
            Item: {
              id: { S: 'account#sub-a' },
              items: {
                L: [
                  {
                    M: {
                      productId: { S: 'lavanda-100' },
                      quantity: { N: '2' },
                    },
                  },
                ],
              },
              mergedFrom: { L: [] },
              expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
            },
          })
          .mockResolvedValueOnce({
            Item: {
              id: { S: VALID_BASKET_ID },
              items: {
                L: [
                  {
                    M: {
                      productId: { S: 'lavanda-100' },
                      quantity: { N: '1' },
                    },
                  },
                ],
              },
              expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
            },
          })
          .mockResolvedValueOnce({})
          .mockResolvedValueOnce({});
        mockLambdaSend.mockResolvedValueOnce(
          catalogPayload({
            'lavanda-100': { price: 89.9, scent: 'Lavanda', size: '100ml' },
          }),
        );

        const response = await handler(
          makeEvent('POST', {
            account: true,
            sub: 'sub-a',
            rawPath: '/api/basket/me/merge',
            body: JSON.stringify({ anonymousBasketId: VALID_BASKET_ID }),
          }),
        );

        expect(response.statusCode).toBe(200);
        expect(parseJsonBody(response).items).toEqual([
          { productId: 'lavanda-100', quantity: 3 },
        ]);
        const putCmd = mockDynamoSend.mock.calls[2][0];
        expect(putCmd.input.Item.id.S).toBe('account#sub-a');
        expect(putCmd.input.Item.items.L[0].M.quantity.N).toBe('3');
        expect(putCmd.input.Item.mergedFrom.L[0].S).toBe(VALID_BASKET_ID);
        expect(putCmd.input.ConditionExpression).toContain(
          ':expectedVersion = :zero',
        );
        expect(putCmd.input.ExpressionAttributeValues[':zero']).toEqual({
          N: '0',
        });
        expect(mockDynamoSend.mock.calls[3][0].input.Key.id.S).toBe(
          VALID_BASKET_ID,
        );
      });

      test('merge idempotente não soma duas vezes quando mergedFrom já contém a sacola', async () => {
        mockDynamoSend
          .mockResolvedValueOnce({
            Item: {
              id: { S: 'account#sub-a' },
              items: {
                L: [
                  {
                    M: {
                      productId: { S: 'lavanda-100' },
                      quantity: { N: '3' },
                    },
                  },
                ],
              },
              mergedFrom: { L: [{ S: VALID_BASKET_ID }] },
              expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
            },
          })
          .mockResolvedValueOnce({
            Item: {
              id: { S: VALID_BASKET_ID },
              items: {
                L: [
                  {
                    M: {
                      productId: { S: 'lavanda-100' },
                      quantity: { N: '1' },
                    },
                  },
                ],
              },
              expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
            },
          })
          .mockResolvedValueOnce({});

        const response = await handler(
          makeEvent('POST', {
            account: true,
            sub: 'sub-a',
            rawPath: '/api/basket/me/merge',
            body: JSON.stringify({ anonymousBasketId: VALID_BASKET_ID }),
          }),
        );

        expect(response.statusCode).toBe(200);
        expect(parseJsonBody(response).items).toEqual([
          { productId: 'lavanda-100', quantity: 3 },
        ]);
        expect(mockDynamoSend).toHaveBeenCalledTimes(3);
        expect(mockDynamoSend.mock.calls.some(([cmd]) => cmd.constructor.name === 'PutItemCommand')).toBe(false);
      });

      test('token de outro usuário lê apenas account#sub-b', async () => {
        mockDynamoSend.mockResolvedValueOnce({});

        const response = await handler(
          makeEvent('GET', {
            account: true,
            sub: 'sub-b',
            rawPath: '/api/basket/me',
          }),
        );

        expect(response.statusCode).toBe(200);
        expect(parseJsonBody(response).items).toEqual([]);
        expect(mockDynamoSend.mock.calls[0][0].input.Key.id.S).toBe(
          'account#sub-b',
        );
      });

      test('cartão da conta só é acessível pelo sub dono', async () => {
        mockDynamoSend
          .mockResolvedValueOnce({
            Item: {
              id: { S: 'cards#account#sub-a' },
              cards: {
                S: JSON.stringify([
                  {
                    id: 'card-a',
                    brand: 'Visa',
                    last4: '1111',
                    holder: 'Cliente A',
                    expiry: '12/30',
                  },
                ]),
              },
            },
          })
          .mockResolvedValueOnce({});

        const ownerResponse = await handler(
          makeEvent('GET', {
            account: true,
            sub: 'sub-a',
            rawPath: '/api/basket/me/cards',
          }),
        );
        const otherResponse = await handler(
          makeEvent('GET', {
            account: true,
            sub: 'sub-b',
            rawPath: '/api/basket/me/cards',
          }),
        );

        expect(ownerResponse.statusCode).toBe(200);
        expect(parseJsonBody(ownerResponse).cards[0].id).toBe('card-a');
        expect(otherResponse.statusCode).toBe(200);
        expect(parseJsonBody(otherResponse).cards).toEqual([]);
        expect(mockDynamoSend.mock.calls[0][0].input.Key.id.S).toBe(
          'cards#account#sub-a',
        );
        expect(mockDynamoSend.mock.calls[1][0].input.Key.id.S).toBe(
          'cards#account#sub-b',
        );
      });
    });
  });
});
