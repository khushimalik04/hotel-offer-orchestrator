# Hotel Offer Orchestrator — Process & Implementation Guide

A simple, end-to-end plan to build, containerize, and test the **Hotel Offer Orchestrator** using **Node.js (TypeScript)**, **Express**, **Temporal**, **Redis**, and **Docker Compose**.

---

## 1. Tech Stack (Strictly Kept Simple)

- **Runtime & Language:** Node.js + TypeScript
- **API Framework:** Express
- **Workflow Orchestration:** Temporal (`@temporalio/client`, `@temporalio/worker`, `@temporalio/workflow`, `@temporalio/activity`)
- **Cache & Price Filtering:** Redis (`ioredis`) using Sorted Sets (`ZSET`)
- **Containerization:** Docker + Docker Compose (`app`, `redis`, `temporal`)
- **API Testing:** Swagger UI (`/api-docs`) + optional `postman_collection.json`

---

## 2. Project Structure

```text
.
├── src/
│   ├── index.ts                # Express server + Swagger UI + Temporal worker bootstrap
│   ├── config.ts               # Environment variables & defaults
│   ├── swagger.ts              # OpenAPI 3.0 specification for Swagger UI
│   ├── types.ts                # Shared TypeScript interfaces
│   ├── redis.ts                # Redis client, ZADD save & ZRANGEBYSCORE filtering
│   ├── routes/
│   │   ├── hotels.ts           # GET /api/hotels (orchestration + Redis filtering)
│   │   ├── suppliers.ts        # GET /supplierA/hotels & GET /supplierB/hotels
│   │   └── health.ts           # GET /health (checks Supplier A, Supplier B, Redis, Temporal)
│   └── temporal/
│       ├── activities.ts       # Parallel HTTP calls to Supplier A & Supplier B
│       ├── workflows.ts        # Temporal workflow: parallel fetch + deduplication
│       ├── worker.ts           # Registers workflows & activities on task queue
│       └── client.ts           # Starts/executes workflow from Express
├── Dockerfile
├── docker-compose.yml
├── package.json
├── tsconfig.json
├── postman_collection.json
└── README.md
```

---

## 3. End-to-End Request Flow

```text
Client
  │
  ▼
GET /api/hotels?city=delhi[&minPrice=5000&maxPrice=5800]
  │
  ├─► (No price filter OR city not yet in Redis)
  │     │
  │     ▼
  │   Temporal Workflow (hotelAggregatorWorkflow)
  │     ├─► Activity: fetchSupplierA(city) ──► GET /supplierA/hotels?city=delhi
  │     └─► Activity: fetchSupplierB(city) ──► GET /supplierB/hotels?city=delhi
  │           (executed in parallel with Promise.allSettled)
  │     │
  │     ▼
  │   Deduplicate by `name` -> pick cheaper `price`
  │     │
  │     ▼
  │   Save deduplicated offers to Redis Sorted Set (`hotels:<city>`)
  │
  └─► (If `minPrice` or `maxPrice` is provided)
        │
        ▼
      Filter inside Redis using `ZRANGEBYSCORE hotels:<city> <min> <max>`
        │
        ▼
      Return JSON array of HotelOffer
```

---

## 4. Core Components & Logic

### A. Mock Supplier Endpoints (`src/routes/suppliers.ts`)
- `GET /supplierA/hotels` and `GET /supplierB/hotels`
- Return static hotel arrays with overlapping hotel names (e.g. `Holtin`, `Radison`) across cities (e.g. `delhi`, `mumbai`), plus supplier-unique hotels.
- Filter by `city` query parameter if provided (case-insensitive), matching the format:
  ```json
  [
    {
      "hotelId": "a1",
      "name": "Holtin",
      "price": 6000,
      "city": "delhi",
      "commissionPct": 10
    }
  ]
  ```
- Support an optional `?fail=true` query param or env toggle (e.g. `SUPPLIER_A_DOWN=true`) so simulating a supplier outage in Postman is effortless.

### B. Temporal Workflow & Activities (`src/temporal/`)
1. **Activities (`activities.ts`)**:
   - `fetchSupplierHotels(supplierName, url, city)` (or `fetchSupplierA` / `fetchSupplierB`).
   - Calls the mock supplier HTTP endpoint, logs request/response, and configures clean error handling & Temporal retry limits (short timeout/retries so failure simulation returns quickly).
2. **Workflow (`workflows.ts`)**:
   - Calls Supplier A and Supplier B **in parallel** using `Promise.allSettled`.
   - If one supplier fails, logs a warning and continues with the available supplier's results.
   - Deduplicates by hotel `name` (case-insensitive key, preserving display `name`):
     - If present in both, keeps the offer with the lower `price`.
     - If present in only one, keeps that offer.
   - Maps each result to the required response shape:
     ```json
     {
       "name": "Holtin",
       "price": 5340,
       "supplier": "Supplier B",
       "commissionPct": 20
     }
     ```

### C. Redis Storage & In-Redis Price Filtering (`src/redis.ts`)
- Store each city's deduplicated list in a **Redis Sorted Set** keyed by `hotels:<city>` (lowercase):
  - **Score:** `offer.price`
  - **Member:** `JSON.stringify(offer)`
- Saving (`saveHotelsToRedis(city, offers)`):
  - Uses a Redis transaction (`MULTI` / `EXEC`) to `DEL` old entries for `hotels:<city>`, `ZADD` all deduplicated offers with `price` as score, and set a TTL (e.g., `EXPIRE` 300 seconds).
- Filtering (`filterHotelsByPrice(city, minPrice, maxPrice)`):
  - Runs `ZRANGEBYSCORE hotels:<city> <min> <max>` directly inside Redis (`-inf` / `+inf` when a bound is omitted).
  - Parses and returns the matching offers sorted by price.

### D. API Endpoints
1. `GET /api/hotels?city=delhi`
   - Validates `city` (400 if missing).
   - Executes the Temporal workflow to aggregate & deduplicate offers.
   - Saves the deduplicated list in Redis.
   - Returns the deduplicated list (or `[]` if no hotels exist for that city).
2. `GET /api/hotels?city=delhi&minPrice=<min>&maxPrice=<max>`
   - If `hotels:<city>` is not in Redis yet, runs the Temporal workflow and caches it first.
   - Queries Redis with `ZRANGEBYSCORE` for `[minPrice, maxPrice]`.
   - Returns the filtered list.
3. `GET /health` *(Bonus)*
   - Pings Supplier A, Supplier B, Redis, and checks Temporal connection, returning per-supplier and overall status (`200 OK` or `503` if degraded).

---

## 5. Docker & Local Deployment (`Dockerfile` + `docker-compose.yml`)

Keep deployment simple with **3 services** in `docker-compose.yml`:
1. `temporal`: Official `temporalio/temporal:latest` running `server start-dev --ip 0.0.0.0` (single container with Temporal gRPC on `7233` and Web UI on `8233` — no extra Postgres/Elasticsearch setup needed).
2. `redis`: Official `redis:7-alpine` on port `6379`.
3. `app`: Built from `Dockerfile` (multi-stage Node 20 Alpine build), running compiled Express + Temporal Worker on port `3000`.

---

## 6. Build & Verification Process (Step-by-Step)

1. **Step 1 — Initialize Project:** Create `package.json`, `tsconfig.json`, and install `express`, `ioredis`, `@temporalio/*`, and TypeScript dev dependencies.
2. **Step 2 — Implement Mock Suppliers & Health Check:** Build `/supplierA/hotels`, `/supplierB/hotels`, and `/health`.
3. **Step 3 — Implement Redis Helper:** Build Sorted Set storage (`ZADD`) and price-range query (`ZRANGEBYSCORE`).
4. **Step 4 — Implement Temporal Activities, Workflow & Worker:** Parallel supplier calls, logging/error handling, and price-based deduplication.
5. **Step 5 — Implement `/api/hotels` Route:** Connect Express -> Temporal -> Redis -> Response.
6. **Step 6 — Containerize:** Add `Dockerfile` and `docker-compose.yml`, verify everything boots with `docker compose up --build`.
7. **Step 7 — Create Postman Collection & README:** Add `postman_collection.json` (valid city with overlaps, price range filter, empty city, health check, simulated supplier down) and `README.md`.
8. **Step 8 — End-to-End Verification:** Test all endpoints live against running Docker containers and verify Redis keys/filtering and Temporal UI workflow execution.

