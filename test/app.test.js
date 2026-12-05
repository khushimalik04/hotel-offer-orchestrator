const { describe, it, mock, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const swaggerUi = require('swagger-ui-express');

const { config, getTemporalConnectionOptions } = require('../dist/config');
const redisModule = require('../dist/redis');
const temporalClient = require('../dist/temporal/client');
const { swaggerSpec } = require('../dist/swagger');
const { deduplicateOffers } = require('../dist/temporal/workflows');
const { suppliersRouter } = require('../dist/routes/suppliers');
const { hotelsRouter } = require('../dist/routes/hotels');
const { healthRouter } = require('../dist/routes/health');

function createTestServer() {
  const app = express();
  app.use(express.json());
  app.get('/api-docs.json', (_req, res) => res.json(swaggerSpec));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.use(suppliersRouter);
  app.use(hotelsRouter);
  app.use(healthRouter);
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://localhost:${port}` });
    });
  });
}

after(() => {
  redisModule.redis.disconnect();
});

describe('deduplicateOffers (workflow deduplication)', () => {
  it('picks the cheaper price for overlapping hotel names and keeps unique hotels', () => {
    const result = deduplicateOffers([
      { supplier: 'Supplier A', hotel: { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 } },
      { supplier: 'Supplier A', hotel: { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 } },
      { supplier: 'Supplier A', hotel: { hotelId: 'a3', name: 'Taj Palace', price: 8200, city: 'delhi', commissionPct: 15 } },
      { supplier: 'Supplier B', hotel: { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 } },
      { supplier: 'Supplier B', hotel: { hotelId: 'b2', name: 'Radison', price: 6200, city: 'delhi', commissionPct: 18 } },
      { supplier: 'Supplier B', hotel: { hotelId: 'b3', name: 'Marriott', price: 7100, city: 'delhi', commissionPct: 14 } },
    ]);

    assert.equal(result.length, 4);
    assert.deepEqual(
      result.find((h) => h.name === 'Holtin'),
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 }
    );
    assert.deepEqual(
      result.find((h) => h.name === 'Radison'),
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 }
    );
    assert.ok(result.some((h) => h.name === 'Taj Palace' && h.supplier === 'Supplier A'));
    assert.ok(result.some((h) => h.name === 'Marriott' && h.supplier === 'Supplier B'));
  });

  it('deduplicates case-insensitively and handles empty list', () => {
    assert.deepEqual(deduplicateOffers([]), []);

    const result = deduplicateOffers([
      { supplier: 'Supplier A', hotel: { hotelId: 'a1', name: 'holtin', price: 6000, city: 'delhi', commissionPct: 10 } },
      { supplier: 'Supplier B', hotel: { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 } },
    ]);
    assert.equal(result.length, 1);
    assert.equal(result[0].price, 5340);
    assert.equal(result[0].supplier, 'Supplier B');
  });
});

describe('Mock supplier endpoints', () => {
  it('returns overlapping hotels for delhi, empty for unknown city, and 503 when fail=true', async (t) => {
    const { server, baseUrl } = await createTestServer();
    t.after(() => server.close());

    const resA = await fetch(`${baseUrl}/supplierA/hotels?city=delhi`);
    assert.equal(resA.status, 200);
    const dataA = await resA.json();
    assert.ok(Array.isArray(dataA) && dataA.length >= 2);
    assert.ok(dataA.some((h) => h.name === 'Holtin'));

    const resB = await fetch(`${baseUrl}/supplierB/hotels?city=delhi`);
    assert.equal(resB.status, 200);
    const dataB = await resB.json();
    assert.ok(dataB.some((h) => h.name === 'Holtin'));

    const resEmpty = await fetch(`${baseUrl}/supplierA/hotels?city=unknowncity`);
    assert.equal(resEmpty.status, 200);
    assert.deepEqual(await resEmpty.json(), []);

    const resFail = await fetch(`${baseUrl}/supplierB/hotels?city=delhi&fail=true`);
    assert.equal(resFail.status, 503);
  });
});

describe('Redis Sorted Set storage and price filtering', () => {
  it('writes ZADD scored by price on saveHotelsToRedis and queries ZRANGEBYSCORE on filterHotelsByPrice', async (t) => {
    const calls = [];
    const multiMock = {
      del: (...args) => calls.push(['del', ...args]),
      zadd: (...args) => calls.push(['zadd', ...args]),
      expire: (...args) => calls.push(['expire', ...args]),
      set: (...args) => calls.push(['set', ...args]),
      exec: async () => [],
    };

    t.after(() => mock.restoreAll());
    mock.method(redisModule.redis, 'multi', () => multiMock);

    const offers = [
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
    ];
    await redisModule.saveHotelsToRedis('Delhi', offers);

    assert.deepEqual(calls[0], ['del', 'hotels:delhi']);
    assert.deepEqual(calls[1], ['del', 'hotels:delhi:empty']);
    assert.equal(calls[2][0], 'zadd');
    assert.equal(calls[2][1], 'hotels:delhi');
    assert.equal(calls[2][2], 5340);
    assert.equal(calls[2][4], 5900);
    assert.equal(calls[3][0], 'expire');

    let zrangeArgs;
    mock.method(redisModule.redis, 'zrangebyscore', async (...args) => {
      zrangeArgs = args;
      return [JSON.stringify(offers[0]), JSON.stringify(offers[1])];
    });

    const filtered = await redisModule.filterHotelsByPrice('Delhi', 5000, 6000);
    assert.deepEqual(zrangeArgs, ['hotels:delhi', 5000, 6000]);
    assert.deepEqual(filtered, offers);

    await redisModule.filterHotelsByPrice('Delhi', 5000, undefined);
    assert.deepEqual(zrangeArgs, ['hotels:delhi', 5000, '+inf']);

    await redisModule.filterHotelsByPrice('Delhi', undefined, 6000);
    assert.deepEqual(zrangeArgs, ['hotels:delhi', '-inf', 6000]);
  });

  it('stores empty city marker when offers list is empty', async (t) => {
    const calls = [];
    const multiMock = {
      del: (...args) => calls.push(['del', ...args]),
      zadd: (...args) => calls.push(['zadd', ...args]),
      expire: (...args) => calls.push(['expire', ...args]),
      set: (...args) => calls.push(['set', ...args]),
      exec: async () => [],
    };

    t.after(() => mock.restoreAll());
    mock.method(redisModule.redis, 'multi', () => multiMock);

    await redisModule.saveHotelsToRedis('unknown', []);
    assert.ok(calls.some((c) => c[0] === 'set' && c[1] === 'hotels:unknown:empty'));
    assert.ok(!calls.some((c) => c[0] === 'zadd'));
  });
});

describe('GET /api/hotels route', () => {
  it('validates query parameters', async (t) => {
    const { server, baseUrl } = await createTestServer();
    t.after(() => server.close());

    const noCity = await fetch(`${baseUrl}/api/hotels`);
    assert.equal(noCity.status, 400);

    const badMin = await fetch(`${baseUrl}/api/hotels?city=delhi&minPrice=-5`);
    assert.equal(badMin.status, 400);

    const inverted = await fetch(`${baseUrl}/api/hotels?city=delhi&minPrice=7000&maxPrice=5000`);
    assert.equal(inverted.status, 400);
  });

  it('runs Temporal workflow and saves to Redis when no price filter is given', async (t) => {
    const { server, baseUrl } = await createTestServer();
    t.after(() => {
      mock.restoreAll();
      server.close();
    });

    const expected = [{ name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 }];
    let savedCity;
    let savedOffers;

    mock.method(temporalClient, 'runHotelAggregatorWorkflow', async (city) => {
      assert.equal(city, 'delhi');
      return expected;
    });
    mock.method(redisModule, 'saveHotelsToRedis', async (city, offers) => {
      savedCity = city;
      savedOffers = offers;
    });

    const res = await fetch(`${baseUrl}/api/hotels?city=delhi`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), expected);
    assert.equal(savedCity, 'delhi');
    assert.deepEqual(savedOffers, expected);
  });

  it('uses Redis price filtering when city is already cached', async (t) => {
    const { server, baseUrl } = await createTestServer();
    t.after(() => {
      mock.restoreAll();
      server.close();
    });

    let workflowCalled = false;
    const filtered = [{ name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 }];

    mock.method(temporalClient, 'runHotelAggregatorWorkflow', async () => {
      workflowCalled = true;
      return [];
    });
    mock.method(redisModule, 'hasHotelsInRedis', async () => true);
    mock.method(redisModule, 'filterHotelsByPrice', async (city, min, max) => {
      assert.equal(city, 'delhi');
      assert.equal(min, 5500);
      assert.equal(max, 6500);
      return filtered;
    });

    const res = await fetch(`${baseUrl}/api/hotels?city=delhi&minPrice=5500&maxPrice=6500`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), filtered);
    assert.equal(workflowCalled, false);
  });

  it('populates Redis via Temporal first on cache miss with price filter', async (t) => {
    const { server, baseUrl } = await createTestServer();
    t.after(() => {
      mock.restoreAll();
      server.close();
    });

    let workflowCalled = false;
    let savedToRedis = false;
    const allOffers = [
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
    ];

    mock.method(redisModule, 'hasHotelsInRedis', async () => false);
    mock.method(temporalClient, 'runHotelAggregatorWorkflow', async () => {
      workflowCalled = true;
      return allOffers;
    });
    mock.method(redisModule, 'saveHotelsToRedis', async () => {
      savedToRedis = true;
    });
    mock.method(redisModule, 'filterHotelsByPrice', async () => [allOffers[1]]);

    const res = await fetch(`${baseUrl}/api/hotels?city=delhi&minPrice=5500&maxPrice=6500`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), [allOffers[1]]);
    assert.equal(workflowCalled, true);
    assert.equal(savedToRedis, true);
  });
});

describe('GET /health endpoint', () => {
  it('returns 200 when suppliers, Redis, and Temporal are up, and 503 when a supplier is down', async (t) => {
    const { server, baseUrl } = await createTestServer();
    const prevBaseUrl = config.supplierBaseUrl;
    const prevSupplierADown = process.env.SUPPLIER_A_DOWN;
    config.supplierBaseUrl = baseUrl;

    t.after(() => {
      config.supplierBaseUrl = prevBaseUrl;
      if (prevSupplierADown === undefined) {
        delete process.env.SUPPLIER_A_DOWN;
      } else {
        process.env.SUPPLIER_A_DOWN = prevSupplierADown;
      }
      mock.restoreAll();
      server.close();
    });

    mock.method(redisModule, 'checkRedisHealth', async () => ({ status: 'up' }));
    mock.method(temporalClient, 'checkTemporalHealth', async () => ({ status: 'up' }));

    const okRes = await fetch(`${baseUrl}/health`);
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.status, 'ok');
    assert.equal(okBody.suppliers.supplierA.status, 'up');
    assert.equal(okBody.suppliers.supplierB.status, 'up');

    process.env.SUPPLIER_A_DOWN = 'true';
    const degRes = await fetch(`${baseUrl}/health`);
    assert.equal(degRes.status, 503);
    const degBody = await degRes.json();
    assert.equal(degBody.status, 'degraded');
    assert.equal(degBody.suppliers.supplierA.status, 'down');
    assert.equal(degBody.suppliers.supplierB.status, 'up');
  });
});

describe('Swagger UI & OpenAPI spec', () => {
  it('serves Swagger UI at /api-docs and OpenAPI JSON at /api-docs.json', async (t) => {
    const { server, baseUrl } = await createTestServer();
    t.after(() => server.close());

    const specRes = await fetch(`${baseUrl}/api-docs.json`);
    assert.equal(specRes.status, 200);
    const spec = await specRes.json();
    assert.equal(spec.openapi, '3.0.3');
    assert.ok(spec.paths['/api/hotels']);
    assert.ok(spec.paths['/health']);

    const uiRes = await fetch(`${baseUrl}/api-docs/`);
    assert.equal(uiRes.status, 200);
    const html = await uiRes.text();
    assert.ok(html.includes('Swagger UI'));
  });
});

describe('Temporal connection options', () => {
  it('defaults to insecure local connection and enables TLS when apiKey is set', () => {
    const prevApiKey = config.temporalApiKey;
    const prevTls = config.temporalTls;
    const prevAddr = config.temporalAddress;

    try {
      config.temporalAddress = 'localhost:7233';
      config.temporalApiKey = undefined;
      config.temporalTls = false;
      assert.deepEqual(getTemporalConnectionOptions(), { address: 'localhost:7233' });

      config.temporalAddress = 'us-west-2.aws.api.temporal.io:7233';
      config.temporalApiKey = 'test-key';
      config.temporalTls = true;
      assert.deepEqual(getTemporalConnectionOptions(), {
        address: 'us-west-2.aws.api.temporal.io:7233',
        tls: true,
        apiKey: 'test-key',
      });
    } finally {
      config.temporalAddress = prevAddr;
      config.temporalApiKey = prevApiKey;
      config.temporalTls = prevTls;
    }
  });
});

describe('Temporal workflow bundle', () => {
  it('bundles dist/temporal/workflows.js cleanly for the Temporal sandbox', async () => {
    const { bundleWorkflowCode } = require('@temporalio/worker');
    const bundle = await bundleWorkflowCode({
      workflowsPath: require.resolve('../dist/temporal/workflows.js'),
    });
    assert.ok(bundle.code.length > 0);
  });
});

