# Hotel Offer Orchestrator

Aggregates overlapping hotel offers from two mock suppliers in parallel using **Temporal**, deduplicates hotels by name (selecting the lowest price), caches the deduplicated list in **Redis**, and filters results by price range directly inside Redis.

## Tech Stack

- **Node.js (TypeScript)** + **Express**
- **Temporal** (`@temporalio/client`, `@temporalio/worker`, `@temporalio/workflow`, `@temporalio/activity`)
- **Redis** (`ioredis` Sorted Sets)
- **Docker** & **Docker Compose**

---

## Quick Start (Docker Compose)

1. Make sure Docker and Docker Compose are installed and running.
2. Start the full stack (App + Redis + Temporal dev server):

```bash
docker compose up --build
```

3. Verify services:
   - **API:** `http://localhost:3000`
   - **Swagger UI (API Testing):** `http://localhost:3000/api-docs`
   - **OpenAPI JSON:** `http://localhost:3000/api-docs.json`
   - **Health Check:** `http://localhost:3000/health`
   - **Temporal Web UI:** `http://localhost:8233`

---

## Local Development (Without Docker for App)

If you run Redis (`localhost:6379`) and Temporal (`localhost:7233`) separately:

```bash
npm install
npm run build
npm start
```

Or run in watch mode:

```bash
npm run dev
```

Copy `.env.example` to `.env` if you need custom environment values.

---

## Deploy on Render (Blueprint + Temporal Cloud)

This repo includes [render.yaml](render.yaml) to deploy the Docker web service (`hotel-offer-orchestrator`) and a free Render Key Value/Redis instance (`hotel-offers-redis`).

1. Create a free namespace and API key in **Temporal Cloud** (`https://cloud.temporal.io`), and note:
   - `TEMPORAL_ADDRESS` (e.g. `<region>.aws.api.temporal.io:7233`)
   - `TEMPORAL_NAMESPACE` (e.g. `<namespace>.<accountId>`)
   - `TEMPORAL_API_KEY`
2. In the **Render Dashboard**, click **New -> Blueprint**, connect `https://github.com/khushimalik04/hotel-offer-orchestrator`, and enter those three Temporal Cloud values when prompted.
3. Once deployed, open `https://<your-render-url>/api-docs` for Swagger UI and `https://<your-render-url>/health` to verify Redis, Temporal, and both suppliers.

---

## API Endpoints

### 1. Aggregate & Deduplicate Hotels
`GET /api/hotels?city=delhi`

Runs a Temporal workflow that calls `/supplierA/hotels` and `/supplierB/hotels` in parallel, deduplicates by `name` keeping the cheaper `price`, stores the result in Redis (`hotels:delhi` Sorted Set), and returns:

```json
[
  { "name": "Holtin", "price": 5340, "supplier": "Supplier B", "commissionPct": 20 },
  { "name": "Radison", "price": 5900, "supplier": "Supplier A", "commissionPct": 13 },
  { "name": "Taj Palace", "price": 8200, "supplier": "Supplier A", "commissionPct": 15 },
  { "name": "Marriott", "price": 7100, "supplier": "Supplier B", "commissionPct": 14 }
]
```

### 2. Price Range Filtering (Inside Redis)
`GET /api/hotels?city=delhi&minPrice=5500&maxPrice=7500`

Populates Redis via Temporal if the city is not cached yet, then executes `ZRANGEBYSCORE` inside Redis to return offers within `[minPrice, maxPrice]`.

### 3. Mock Suppliers
- `GET /supplierA/hotels` (optional `?city=delhi`, `?fail=true`)
- `GET /supplierB/hotels` (optional `?city=delhi`, `?fail=true`)

### 4. Simulate One Supplier Down
`GET /api/hotels?city=delhi&failSupplier=A` (or `failSupplier=B`)

Temporal logs the failed supplier activity and continues returning offers from the healthy supplier.

### 5. Health Check
`GET /health`

Reports connectivity and status for Supplier A, Supplier B, Redis, and Temporal.

---

## Testing with Swagger UI

Open `http://localhost:3000/api-docs` in your browser to test all endpoints interactively:
- `GET /health` — Health check for Supplier A, Supplier B, Redis, and Temporal
- `GET /api/hotels?city=delhi` — Valid city with overlapping hotels
- `GET /api/hotels?city=delhi&minPrice=5500&maxPrice=7500` — Price range filter inside Redis
- `GET /api/hotels?city=unknowncity` — City with no results (`[]`)
- `GET /api/hotels?city=delhi&failSupplier=A` — Simulate Supplier A down (`503`)
- `GET /supplierA/hotels` and `GET /supplierB/hotels` — Direct mock supplier endpoints

*(A Postman collection is also included in `postman_collection.json` if needed for submission.)*

