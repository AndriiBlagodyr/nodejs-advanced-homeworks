import { readFileSync } from 'node:fs';
import path from 'path';
import { Verifier } from '@pact-foundation/pact';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { createDataSourceOptions } from '../../src/data-source';
import { ensureEphemeralAuthEnv } from '../../src/demos/ephemeral-auth';

let app: INestApplication;
let container: StartedPostgreSqlContainer;
let seedDs: DataSource;

async function seedState(ds: DataSource): Promise<void> {
  await ds.query(`TRUNCATE TABLE idempotency_records, order_items, orders, jobs, products, users RESTART IDENTITY CASCADE`);
  await ds.query(
    `INSERT INTO users (id, email, full_name, balance_cents) VALUES (1, 'pact@test.com', 'Pact User', 10000000)
     ON CONFLICT (id) DO NOTHING`,
  );
  await ds.query(
    `INSERT INTO products (id, name, price_cents, stock) VALUES (1, 'Widget', 500, 50)
     ON CONFLICT (id) DO NOTHING`,
  );
}

async function setup(): Promise<void> {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const url = container.getConnectionUri();
  process.env.DATABASE_URL = url;
  ensureEphemeralAuthEnv();

  seedDs = new DataSource(createDataSourceOptions({ url, migrationsRun: true }));
  await seedDs.initialize();

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  app = moduleFixture.createNestApplication();
  configureApp(app);
  await app.init();
  await app.listen(0);
}

async function teardown(): Promise<void> {
  await app?.close();
  await seedDs?.destroy();
  await container?.stop();
}

async function run(): Promise<void> {
  await setup();

  const address = app.getHttpServer().address();
  const port = typeof address === 'string' ? 3000 : address.port;
  const providerBaseUrl = `http://127.0.0.1:${port}`;
  await assertServiceMatchesOpenApi(providerBaseUrl);

  const providerVersion = process.env.PROVIDER_VERSION ?? '1.0.0-local';
  const brokerUrl = process.env.PACT_BROKER_URL;

  const opts: any = {
    providerBaseUrl,
    provider: 'MarketplaceAPI',
    providerVersion,
    stateHandlers: {
      'products exist': async () => {
        await seedState(seedDs);
      },
      'product 1 exists': async () => {
        await seedState(seedDs);
      },
    },
  };

  if (brokerUrl) {
    opts.pactBrokerUrl = brokerUrl;
    opts.publishVerificationResult = true;
    opts.consumerVersionSelectors = [{ latest: true }];
    if (process.env.PACT_BROKER_TOKEN) {
      opts.pactBrokerToken = process.env.PACT_BROKER_TOKEN;
    }
    if (process.env.PACT_BROKER_USERNAME || !process.env.PACT_BROKER_TOKEN) {
      opts.pactBrokerUsername = process.env.PACT_BROKER_USERNAME ?? 'pact';
      opts.pactBrokerPassword = process.env.PACT_BROKER_PASSWORD ?? 'pact';
    }
  } else {
    opts.pactUrls = [
      path.resolve(process.cwd(), 'pacts', 'MarketplaceFrontend-MarketplaceAPI.json'),
    ];
  }

  try {
    const verifier = new Verifier(opts);
    await verifier.verifyProvider();
    console.log('Provider verification passed');
  } finally {
    await teardown();
  }
}

/**
 * The Pact file used to cover only GET /products 200. This reads openapi.yaml
 * and checks the promises that file makes: Idempotency-Key is required, and
 * the refusal is application/problem+json with the Problem fields.
 */
async function assertServiceMatchesOpenApi(baseUrl: string): Promise<void> {
  const spec = readFileSync(path.resolve(process.cwd(), 'openapi.yaml'), 'utf8');
  const keyRequired = /name:\s*Idempotency-Key[\s\S]{0,120}?required:\s*true/.test(spec);
  if (!keyRequired) throw new Error('openapi.yaml does not mark Idempotency-Key required');
  if (!spec.includes('application/problem+json')) {
    throw new Error('openapi.yaml does not declare application/problem+json');
  }
  const problemRequired = spec.match(/Problem:[\s\S]*?required:\s*\[([^\]]+)\]/);
  const fields = (problemRequired?.[1] ?? '')
    .split(',')
    .map((field) => field.trim())
    .filter(Boolean);
  if (fields.length === 0) throw new Error('openapi.yaml Problem schema has no required fields');

  const res = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items: [{ product_id: 1, quantity: 1 }] }),
  });
  const contentType = res.headers.get('content-type') ?? '';
  if (res.status !== 400 || !contentType.includes('application/problem+json')) {
    throw new Error(`POST /orders without Idempotency-Key: status=${res.status} content-type=${contentType}`);
  }
  const body = (await res.json()) as Record<string, unknown>;
  const missing = fields.filter((field) => body[field] === undefined || body[field] === null || body[field] === '');
  if (missing.length > 0) {
    throw new Error(`problem body is missing ${missing.join(', ')}`);
  }
  if (body.status !== 400) throw new Error(`problem status is ${String(body.status)}`);
}

run().catch((err) => {
  console.error('Provider verification failed:', err);
  process.exit(1);
});
