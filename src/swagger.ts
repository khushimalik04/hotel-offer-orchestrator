export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Hotel Offer Orchestrator API',
    version: '1.0.0',
    description:
      'Aggregates hotel offers from two mock suppliers in parallel via Temporal, deduplicates by hotel name keeping the lowest price, caches results in Redis, and filters by price range inside Redis.',
  },
  servers: [
    {
      url: '/',
      description: 'Current server',
    },
  ],
  paths: {
    '/api/hotels': {
      get: {
        summary: 'Get deduplicated hotel offers (with optional Redis price filtering)',
        tags: ['Hotels'],
        parameters: [
          {
            name: 'city',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'delhi' },
            description: 'City name (e.g. delhi, mumbai, or unknowncity for empty results)',
          },
          {
            name: 'minPrice',
            in: 'query',
            required: false,
            schema: { type: 'number', minimum: 0, example: 5500 },
            description: 'Minimum price filter (executed inside Redis)',
          },
          {
            name: 'maxPrice',
            in: 'query',
            required: false,
            schema: { type: 'number', minimum: 0, example: 7500 },
            description: 'Maximum price filter (executed inside Redis)',
          },
          {
            name: 'failSupplier',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: ['A', 'B'] },
            description: 'Optional test parameter to simulate Supplier A or B being down',
          },
        ],
        responses: {
          '200': {
            description: 'Deduplicated list of best-priced hotel offers',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/HotelOffer' },
                },
                example: [
                  { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
                  { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
                ],
              },
            },
          },
          '400': { description: 'Invalid or missing query parameters' },
          '502': { description: 'Both hotel suppliers or orchestration failed' },
        },
      },
    },
    '/supplierA/hotels': {
      get: {
        summary: 'Mock Supplier A hotels endpoint',
        tags: ['Mock Suppliers'],
        parameters: [
          {
            name: 'city',
            in: 'query',
            required: false,
            schema: { type: 'string', example: 'delhi' },
          },
          {
            name: 'fail',
            in: 'query',
            required: false,
            schema: { type: 'boolean', example: false },
            description: 'Set true to simulate HTTP 503 outage',
          },
        ],
        responses: {
          '200': {
            description: 'List of hotels from Supplier A',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/SupplierHotel' },
                },
              },
            },
          },
          '503': { description: 'Simulated supplier outage' },
        },
      },
    },
    '/supplierB/hotels': {
      get: {
        summary: 'Mock Supplier B hotels endpoint',
        tags: ['Mock Suppliers'],
        parameters: [
          {
            name: 'city',
            in: 'query',
            required: false,
            schema: { type: 'string', example: 'delhi' },
          },
          {
            name: 'fail',
            in: 'query',
            required: false,
            schema: { type: 'boolean', example: false },
            description: 'Set true to simulate HTTP 503 outage',
          },
        ],
        responses: {
          '200': {
            description: 'List of hotels from Supplier B',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/SupplierHotel' },
                },
              },
            },
          },
          '503': { description: 'Simulated supplier outage' },
        },
      },
    },
    '/health': {
      get: {
        summary: 'Health check for suppliers, Redis, and Temporal',
        tags: ['Health'],
        responses: {
          '200': { description: 'All dependencies are healthy' },
          '503': { description: 'One or more dependencies are degraded' },
        },
      },
    },
  },
  components: {
    schemas: {
      HotelOffer: {
        type: 'object',
        properties: {
          name: { type: 'string', example: 'Holtin' },
          price: { type: 'number', example: 5340 },
          supplier: { type: 'string', example: 'Supplier B' },
          commissionPct: { type: 'number', example: 20 },
        },
      },
      SupplierHotel: {
        type: 'object',
        properties: {
          hotelId: { type: 'string', example: 'a1' },
          name: { type: 'string', example: 'Holtin' },
          price: { type: 'number', example: 6000 },
          city: { type: 'string', example: 'delhi' },
          commissionPct: { type: 'number', example: 10 },
        },
      },
    },
  },
};

