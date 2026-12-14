// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

/**
 * Unit Tests: /api/estimates (all 7 endpoints)
 * Runner  : node:test + node:assert/strict (npm test: isolated source copy and empty DB)
 * Created : 2026-03-16
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

import getDb from '../../lib/db';
import { GET as listEstimates, POST as createEstimate } from '../../app/api/estimates/route';
import {
  GET as getEstimate,
  PUT as updateEstimate,
  DELETE as deleteEstimate,
} from '../../app/api/estimates/[id]/route';
import { POST as duplicateEstimate } from '../../app/api/estimates/[id]/duplicate/route';
import { PATCH as updateStatus } from '../../app/api/estimates/[id]/status/route';

// ─── Helpers ──────────────────────────────────────────────────

const BASE = 'http://localhost:3000';

/** Builds a NextRequest */
function makeReq(method: string, path: string, body?: unknown): NextRequest {
  const url = `${BASE}${path}`;
  if (body !== undefined) {
    return new NextRequest(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  return new NextRequest(url, { method });
}

/** Builds the route context for [id] routes */
function makeCtx(id: string | number) {
  return { params: Promise.resolve({ id: String(id) }) };
}

/** Turns a response into { status, body } */
async function json(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

// ─── Sample data (Japanese on purpose: the API must keep it intact) ───

const sampleEstimate = {
  title: 'Webサイトリニューアル見積',
  client_name: '株式会社サンプル',
  tax_rate: 10,
  notes: '備考テキスト',
  items: [
    { description: 'フロントエンド開発', quantity: 1, unit_price: 500000 },
    { description: 'デザイン', quantity: 2, unit_price: 50000 },
  ],
};

// ─── Clean the DB before every test ─────────────────────────

beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM estimate_items');
  db.exec('DELETE FROM estimates');
});

// ============================================================
// POST /api/estimates: create
// ============================================================

describe('POST /api/estimates', () => {
  it('TC-001: creates an estimate (status=draft)', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    assert.equal(status, 201);
    assert.equal(body.status, 'draft');
    assert.equal(body.title, sampleEstimate.title);
    assert.equal(body.client_name, sampleEstimate.client_name);
    assert.equal(body.tax_rate, 10);
    assert.ok(Array.isArray(body.items));
    assert.equal((body.items as unknown[]).length, 2);
    assert.ok(typeof body.id === 'number');
  });

  it('TC-002: totals are correct (subtotal, tax_amount, total_amount)', async () => {
    // subtotal = 500000×1 + 50000×2 = 600000
    // tax_amount = Math.round(600000 × 10 / 100) = 60000
    // total_amount = 660000
    const { body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    assert.equal(body.subtotal, 600000);
    assert.equal(body.tax_amount, 60000);
    assert.equal(body.total_amount, 660000);
  });

  it('TC-003: tax is rounded with Math.round (tax_rate=3, subtotal=333)', async () => {
    // Math.round(333 × 3 / 100) = Math.round(9.99) = 10
    const req = {
      title: '四捨五入テスト',
      client_name: 'テスト顧客',
      tax_rate: 3,
      items: [{ description: 'テスト品目', quantity: 1, unit_price: 333 }],
    };
    const { body } = await json(await createEstimate(makeReq('POST', '/api/estimates', req)));
    assert.equal(body.subtotal, 333);
    assert.equal(body.tax_amount, 10);
    assert.equal(body.total_amount, 343);
  });

  it('TC-004: 0% tax (tax_amount=0)', async () => {
    const req = {
      title: '税率0テスト',
      client_name: 'テスト顧客',
      tax_rate: 0,
      items: [{ description: 'テスト', quantity: 1, unit_price: 100000 }],
    };
    const { body } = await json(await createEstimate(makeReq('POST', '/api/estimates', req)));
    assert.equal(body.tax_rate, 0);
    assert.equal(body.tax_amount, 0);
    assert.equal(body.total_amount, 100000);
  });

  it('TC-005: 100% tax (tax_amount=subtotal)', async () => {
    const req = {
      title: '税率100テスト',
      client_name: 'テスト顧客',
      tax_rate: 100,
      items: [{ description: 'テスト', quantity: 1, unit_price: 10000 }],
    };
    const { body } = await json(await createEstimate(makeReq('POST', '/api/estimates', req)));
    assert.equal(body.tax_amount, 10000);
    assert.equal(body.total_amount, 20000);
  });

  it('TC-006: a line item with unit_price=0 is allowed', async () => {
    const req = {
      title: '単価0テスト',
      client_name: 'テスト顧客',
      tax_rate: 10,
      items: [{ description: '無料オプション', quantity: 1, unit_price: 0 }],
    };
    const { status, body } = await json(await createEstimate(makeReq('POST', '/api/estimates', req)));
    assert.equal(status, 201);
    assert.equal(body.total_amount, 0);
  });

  it('TC-007: empty title -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, title: '' }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-008: no client_name -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, client_name: '' }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-009: empty items -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, items: [] }))
    );
    assert.equal(status, 400);
    assert.equal(body.code, 'items_required');
    assert.equal(body.error, 'At least one line item is required.');
  });

  it('TC-010: tax_rate=-1 (out of range) -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, tax_rate: -1 }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-011: tax_rate=101 (out of range) -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, tax_rate: 101 }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-012: quantity=0 -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(
        makeReq('POST', '/api/estimates', {
          ...sampleEstimate,
          items: [{ description: 'テスト', quantity: 0, unit_price: 1000 }],
        })
      )
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-013: unit_price=-1 -> 400', async () => {
    const { status, body } = await json(
      await createEstimate(
        makeReq('POST', '/api/estimates', {
          ...sampleEstimate,
          items: [{ description: 'テスト', quantity: 1, unit_price: -1 }],
        })
      )
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });
});

// ============================================================
// GET /api/estimates: list
// ============================================================

describe('GET /api/estimates', () => {
  it('TC-014: empty DB returns an empty array', async () => {
    const { status, body } = await json(await listEstimates(makeReq('GET', '/api/estimates')));
    assert.equal(status, 200);
    assert.deepEqual(body, []);
  });

  it('TC-015: lists every estimate (without items)', async () => {
    await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate));
    const { status, body } = await json(await listEstimates(makeReq('GET', '/api/estimates')));
    assert.equal(status, 200);
    const list = body as unknown as Record<string, unknown>[];
    assert.equal(list.length, 1);
    assert.ok(!('items' in list[0]), 'the list must not include items');
  });

  it('TC-016: status filter (draft)', async () => {
    // Create the first one and mark it sent
    const { body: first } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${first.id}/status`, { status: 'sent' }),
      makeCtx(first.id as number)
    );
    // Create the second one (draft)
    await createEstimate(
      makeReq('POST', '/api/estimates', { ...sampleEstimate, title: '下書き2' })
    );

    const { body } = await json(
      await listEstimates(makeReq('GET', '/api/estimates?status=draft'))
    );
    const list = body as unknown as Record<string, unknown>[];
    assert.equal(list.length, 1);
    assert.equal(list[0].status, 'draft');
  });

  it('TC-017: client_name partial match', async () => {
    await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate));
    await createEstimate(
      makeReq('POST', '/api/estimates', { ...sampleEstimate, client_name: '別会社' })
    );
    const { body } = await json(
      await listEstimates(makeReq('GET', '/api/estimates?client_name=株式会社'))
    );
    const list = body as unknown as Record<string, unknown>[];
    assert.equal(list.length, 1);
    assert.equal(list[0].client_name, '株式会社サンプル');
  });

  it('TC-018: status AND client_name', async () => {
    await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate));
    await createEstimate(
      makeReq('POST', '/api/estimates', { ...sampleEstimate, client_name: '別会社' })
    );
    const { body } = await json(
      await listEstimates(
        makeReq('GET', '/api/estimates?status=draft&client_name=株式会社')
      )
    );
    const list = body as unknown as Record<string, unknown>[];
    assert.equal(list.length, 1);
    assert.equal(list[0].client_name, '株式会社サンプル');
  });

  it('TC-019: invalid status -> 400', async () => {
    const { status, body } = await json(
      await listEstimates(makeReq('GET', '/api/estimates?status=invalid'))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });
});

// ============================================================
// GET /api/estimates/[id]: detail
// ============================================================

describe('GET /api/estimates/[id]', () => {
  it('TC-020: detail includes subtotal, tax_amount and items', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status, body } = await json(
      await getEstimate(
        makeReq('GET', `/api/estimates/${created.id}`),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 200);
    assert.equal(body.id, created.id);
    assert.ok('subtotal' in body, 'subtotal is required');
    assert.ok('tax_amount' in body, 'tax_amount is required');
    assert.ok(Array.isArray(body.items), 'items is required');
    assert.equal(body.subtotal, 600000);
    assert.equal(body.tax_amount, 60000);
    assert.equal(body.total_amount, 660000);
    assert.equal((body.items as unknown[]).length, 2);
  });

  it('TC-021: unknown id -> 404', async () => {
    const { status, body } = await json(
      await getEstimate(makeReq('GET', '/api/estimates/99999'), makeCtx(99999))
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });
});

// ============================================================
// PUT /api/estimates/[id]: full update
// ============================================================

describe('PUT /api/estimates/[id]', () => {
  it('TC-022: updates an estimate and recalculates totals', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const updatedData = {
      title: '更新後タイトル',
      client_name: '更新後顧客',
      tax_rate: 8,
      items: [{ description: '新品目', quantity: 3, unit_price: 100000 }],
    };
    const { status, body } = await json(
      await updateEstimate(
        makeReq('PUT', `/api/estimates/${created.id}`, updatedData),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 200);
    assert.equal(body.title, '更新後タイトル');
    // subtotal=300000, tax=Math.round(300000*8/100)=24000, total=324000
    assert.equal(body.subtotal, 300000);
    assert.equal(body.tax_amount, 24000);
    assert.equal(body.total_amount, 324000);
    assert.equal((body.items as unknown[]).length, 1);
  });

  it('TC-023: PUT does not change the status', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    // Mark it sent
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'sent' }),
      makeCtx(created.id as number)
    );
    // PUT without a status
    const { body } = await json(
      await updateEstimate(
        makeReq('PUT', `/api/estimates/${created.id}`, {
          ...sampleEstimate,
          title: '変更後タイトル',
        }),
        makeCtx(created.id as number)
      )
    );
    // The status must stay sent
    assert.equal(body.status, 'sent', 'PUT must not change the status');
  });

  it('TC-024: unknown id -> 404', async () => {
    const { status, body } = await json(
      await updateEstimate(
        makeReq('PUT', '/api/estimates/99999', sampleEstimate),
        makeCtx(99999)
      )
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });

  it('TC-025: no title -> 400', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status } = await json(
      await updateEstimate(
        makeReq('PUT', `/api/estimates/${created.id}`, { ...sampleEstimate, title: '' }),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 400);
  });
});

// ============================================================
// DELETE /api/estimates/[id]: delete
// ============================================================

describe('DELETE /api/estimates/[id]', () => {
  it('TC-026: delete returns { message: "deleted" }', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status, body } = await json(
      await deleteEstimate(
        makeReq('DELETE', `/api/estimates/${created.id}`),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 200);
    assert.equal(body.message, 'deleted');
  });

  it('TC-027: GET after delete -> 404', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await deleteEstimate(
      makeReq('DELETE', `/api/estimates/${created.id}`),
      makeCtx(created.id as number)
    );
    const { status } = await json(
      await getEstimate(
        makeReq('GET', `/api/estimates/${created.id}`),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 404);
  });

  it('TC-028: CASCADE removes the estimate_items too', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await deleteEstimate(
      makeReq('DELETE', `/api/estimates/${created.id}`),
      makeCtx(created.id as number)
    );
    const db = getDb();
    const items = db
      .prepare('SELECT * FROM estimate_items WHERE estimate_id = ?')
      .all(created.id as number);
    assert.equal(items.length, 0, 'CASCADE should leave 0 estimate_items');
  });

  it('TC-029: unknown id -> 404', async () => {
    const { status, body } = await json(
      await deleteEstimate(makeReq('DELETE', '/api/estimates/99999'), makeCtx(99999))
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });
});

// ============================================================
// POST /api/estimates/[id]/duplicate: copy
// ============================================================

describe('POST /api/estimates/[id]/duplicate', () => {
  it('TC-030: a copy requested without a language gets the English "Copy of" prefix', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status, body } = await json(
      await duplicateEstimate(
        makeReq('POST', `/api/estimates/${created.id}/duplicate`),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 201);
    assert.equal(body.title, `Copy of ${sampleEstimate.title}`);
  });

  it('TC-030b: the copy prefix follows the UI language sent in the body', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const copy = async (body?: unknown) =>
      (await json(
        await duplicateEstimate(
          makeReq('POST', `/api/estimates/${created.id}/duplicate`, body),
          makeCtx(created.id as number)
        )
      )).body.title;
    assert.equal(await copy({ lang: 'en' }), `Copy of ${sampleEstimate.title}`);
    assert.equal(await copy({ lang: 'ja' }), `[複製] ${sampleEstimate.title}`);
    // Only lang=ja gets the Japanese prefix; no body or an unknown language gets English.
    assert.equal(await copy(), `Copy of ${sampleEstimate.title}`);
    assert.equal(await copy({ lang: 'fr' }), `Copy of ${sampleEstimate.title}`);
    assert.equal(await copy({ lang: 'JA' }), `Copy of ${sampleEstimate.title}`);
  });

  it('TC-031: the copy goes back to draft', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    // Mark it sent, then copy it
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'sent' }),
      makeCtx(created.id as number)
    );
    const { body } = await json(
      await duplicateEstimate(
        makeReq('POST', `/api/estimates/${created.id}/duplicate`),
        makeCtx(created.id as number)
      )
    );
    assert.equal(body.status, 'draft', 'a copy must always start as draft');
  });

  it('TC-032: every line item is copied', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { body } = await json(
      await duplicateEstimate(
        makeReq('POST', `/api/estimates/${created.id}/duplicate`),
        makeCtx(created.id as number)
      )
    );
    const srcItems = (created.items as Record<string, unknown>[]);
    const dupItems = (body.items as Record<string, unknown>[]);
    assert.equal(dupItems.length, sampleEstimate.items.length);
    assert.equal(dupItems[0].description, sampleEstimate.items[0].description);
    assert.equal(dupItems[0].quantity, sampleEstimate.items[0].quantity);
    assert.equal(dupItems[0].unit_price, sampleEstimate.items[0].unit_price);
    assert.equal(dupItems[0].amount, srcItems[0].amount);
  });

  it('TC-033: the copy has a new id', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { body } = await json(
      await duplicateEstimate(
        makeReq('POST', `/api/estimates/${created.id}/duplicate`),
        makeCtx(created.id as number)
      )
    );
    assert.notEqual(body.id, created.id, 'the copy must have a different id');
  });

  it('TC-034: the copy has the same totals', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { body } = await json(
      await duplicateEstimate(
        makeReq('POST', `/api/estimates/${created.id}/duplicate`),
        makeCtx(created.id as number)
      )
    );
    assert.equal(body.total_amount, created.total_amount);
    assert.equal(body.subtotal, created.subtotal);
    assert.equal(body.tax_amount, created.tax_amount);
  });

  it('TC-035: unknown id -> 404', async () => {
    const { status, body } = await json(
      await duplicateEstimate(
        makeReq('POST', '/api/estimates/99999/duplicate'),
        makeCtx(99999)
      )
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });
});

// ============================================================
// PATCH /api/estimates/[id]/status: status change
// ============================================================

describe('PATCH /api/estimates/[id]/status', () => {
  it('TC-036: draft -> sent', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status, body } = await json(
      await updateStatus(
        makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'sent' }),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 200);
    assert.equal(body.status, 'sent');
  });

  it('TC-037: sent -> won', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'sent' }),
      makeCtx(created.id as number)
    );
    const { body } = await json(
      await updateStatus(
        makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'won' }),
        makeCtx(created.id as number)
      )
    );
    assert.equal(body.status, 'won');
  });

  it('TC-038: sent -> lost', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'sent' }),
      makeCtx(created.id as number)
    );
    const { body } = await json(
      await updateStatus(
        makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'lost' }),
        makeCtx(created.id as number)
      )
    );
    assert.equal(body.status, 'lost');
  });

  it('TC-039: won -> draft (any transition is allowed)', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'won' }),
      makeCtx(created.id as number)
    );
    const { body } = await json(
      await updateStatus(
        makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'draft' }),
        makeCtx(created.id as number)
      )
    );
    assert.equal(body.status, 'draft', 'no transition rules: won -> draft must work');
  });

  it('TC-040: invalid status -> 400', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status, body } = await json(
      await updateStatus(
        makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'invalid' }),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-041: no status field -> 400', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { status, body } = await json(
      await updateStatus(
        makeReq('PATCH', `/api/estimates/${created.id}/status`, {}),
        makeCtx(created.id as number)
      )
    );
    assert.equal(status, 400);
    assert.equal(body.code, 'status_required');
  });

  it('TC-042: unknown id -> 404', async () => {
    const { status, body } = await json(
      await updateStatus(
        makeReq('PATCH', '/api/estimates/99999/status', { status: 'sent' }),
        makeCtx(99999)
      )
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });
});
