// Use npm test: API suites must never run against the application's real data/.
if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Run npm test to use a fresh isolated database');

/**
 * Unit Tests: /api/estimates (全7エンドポイント)
 * Runner  : node:test + node:assert/strict (npm test: isolated source copy and empty DB)
 * 作成日  : 2026-03-16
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

// ─── ヘルパー ──────────────────────────────────────────────────

const BASE = 'http://localhost:3000';

/** NextRequest を生成するヘルパー */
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

/** [id] ルート用コンテキストを生成するヘルパー */
function makeCtx(id: string | number) {
  return { params: Promise.resolve({ id: String(id) }) };
}

/** レスポンスを { status, body } に変換するヘルパー */
async function json(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

// ─── テスト用サンプルデータ ────────────────────────────────────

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

// ─── DB クリーンアップ（全テスト前に実行）─────────────────────

beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM estimate_items');
  db.exec('DELETE FROM estimates');
});

// ============================================================
// POST /api/estimates — 見積書新規作成
// ============================================================

describe('POST /api/estimates', () => {
  it('TC-001: 正常系: 見積書を新規作成できる（status=draft）', async () => {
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

  it('TC-002: 正常系: 金額計算が正確（subtotal・tax_amount・total_amount）', async () => {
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

  it('TC-003: 正常系: Math.round 四捨五入テスト（tax_rate=3, subtotal=333）', async () => {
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

  it('TC-004: 正常系: 税率0%（tax_amount=0）', async () => {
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

  it('TC-005: 正常系: 税率100%（tax_amount=subtotal）', async () => {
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

  it('TC-006: 正常系: unit_price=0の明細が作成できる', async () => {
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

  it('TC-007: 異常系: titleなし（空文字）→ 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, title: '' }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-008: 異常系: client_nameなし → 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, client_name: '' }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-009: 異常系: items空配列 → 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, items: [] }))
    );
    assert.equal(status, 400);
    assert.equal(body.code, 'items_required');
    assert.equal(body.error, 'At least one line item is required.');
  });

  it('TC-010: 異常系: tax_rate=-1（範囲外）→ 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, tax_rate: -1 }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-011: 異常系: tax_rate=101（範囲外）→ 400', async () => {
    const { status, body } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', { ...sampleEstimate, tax_rate: 101 }))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });

  it('TC-012: 異常系: quantity=0 → 400', async () => {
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

  it('TC-013: 異常系: unit_price=-1 → 400', async () => {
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
// GET /api/estimates — 見積書一覧取得
// ============================================================

describe('GET /api/estimates', () => {
  it('TC-014: 正常系: 空DB → 空配列を返す', async () => {
    const { status, body } = await json(await listEstimates(makeReq('GET', '/api/estimates')));
    assert.equal(status, 200);
    assert.deepEqual(body, []);
  });

  it('TC-015: 正常系: 全件取得（items は含まない）', async () => {
    await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate));
    const { status, body } = await json(await listEstimates(makeReq('GET', '/api/estimates')));
    assert.equal(status, 200);
    const list = body as unknown as Record<string, unknown>[];
    assert.equal(list.length, 1);
    assert.ok(!('items' in list[0]), 'items フィールドは一覧に含まれてはいけない');
  });

  it('TC-016: 正常系: statusフィルタ（draft）', async () => {
    // 1件目を作成して sent に変更
    const { body: first } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${first.id}/status`, { status: 'sent' }),
      makeCtx(first.id as number)
    );
    // 2件目（draft）を作成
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

  it('TC-017: 正常系: client_name部分一致検索', async () => {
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

  it('TC-018: 正常系: status + client_name AND検索', async () => {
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

  it('TC-019: 異常系: status不正値 → 400', async () => {
    const { status, body } = await json(
      await listEstimates(makeReq('GET', '/api/estimates?status=invalid'))
    );
    assert.equal(status, 400);
    assert.ok(body.error);
  });
});

// ============================================================
// GET /api/estimates/[id] — 見積書詳細取得
// ============================================================

describe('GET /api/estimates/[id]', () => {
  it('TC-020: 正常系: 詳細取得（subtotal/tax_amount/items 含む）', async () => {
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
    assert.ok('subtotal' in body, 'subtotal フィールドが必要');
    assert.ok('tax_amount' in body, 'tax_amount フィールドが必要');
    assert.ok(Array.isArray(body.items), 'items フィールドが必要');
    assert.equal(body.subtotal, 600000);
    assert.equal(body.tax_amount, 60000);
    assert.equal(body.total_amount, 660000);
    assert.equal((body.items as unknown[]).length, 2);
  });

  it('TC-021: 異常系: 存在しないID → 404', async () => {
    const { status, body } = await json(
      await getEstimate(makeReq('GET', '/api/estimates/99999'), makeCtx(99999))
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });
});

// ============================================================
// PUT /api/estimates/[id] — 見積書全体更新
// ============================================================

describe('PUT /api/estimates/[id]', () => {
  it('TC-022: 正常系: 見積書を更新できる（金額再計算）', async () => {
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

  it('TC-023: 正常系: statusはPUTで変更されない', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    // status を sent に変更
    await updateStatus(
      makeReq('PATCH', `/api/estimates/${created.id}/status`, { status: 'sent' }),
      makeCtx(created.id as number)
    );
    // PUT 実行（status 指定しない）
    const { body } = await json(
      await updateEstimate(
        makeReq('PUT', `/api/estimates/${created.id}`, {
          ...sampleEstimate,
          title: '変更後タイトル',
        }),
        makeCtx(created.id as number)
      )
    );
    // status は sent のまま維持されるべき
    assert.equal(body.status, 'sent', 'PUT でステータスが変更されてはいけない');
  });

  it('TC-024: 異常系: 存在しないID → 404', async () => {
    const { status, body } = await json(
      await updateEstimate(
        makeReq('PUT', '/api/estimates/99999', sampleEstimate),
        makeCtx(99999)
      )
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });

  it('TC-025: 異常系: titleなし → 400', async () => {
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
// DELETE /api/estimates/[id] — 見積書削除
// ============================================================

describe('DELETE /api/estimates/[id]', () => {
  it('TC-026: 正常系: 削除成功 → { message: "deleted" }', async () => {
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

  it('TC-027: 正常系: 削除後に GET → 404', async () => {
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

  it('TC-028: 正常系: CASCADE削除 - estimate_items も削除される', async () => {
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
    assert.equal(items.length, 0, 'CASCADE削除で estimate_items が0件になるべき');
  });

  it('TC-029: 異常系: 存在しないID → 404', async () => {
    const { status, body } = await json(
      await deleteEstimate(makeReq('DELETE', '/api/estimates/99999'), makeCtx(99999))
    );
    assert.equal(status, 404);
    assert.equal(body.code, 'not_found');
  });
});

// ============================================================
// POST /api/estimates/[id]/duplicate — 見積書複製
// ============================================================

describe('POST /api/estimates/[id]/duplicate', () => {
  it('TC-030: 正常系: [複製] プレフィックスがタイトルに付く', async () => {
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
    assert.equal(body.title, `[複製] ${sampleEstimate.title}`);
  });

  it('TC-031: 正常系: 複製後のstatusがdraftにリセットされる', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    // status を sent に変更してから複製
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
    assert.equal(body.status, 'draft', '複製後は常にdraftにリセットされるべき');
  });

  it('TC-032: 正常系: 明細行が全件コピーされる', async () => {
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

  it('TC-033: 正常系: 複製元と複製先でIDが異なる', async () => {
    const { body: created } = await json(
      await createEstimate(makeReq('POST', '/api/estimates', sampleEstimate))
    );
    const { body } = await json(
      await duplicateEstimate(
        makeReq('POST', `/api/estimates/${created.id}/duplicate`),
        makeCtx(created.id as number)
      )
    );
    assert.notEqual(body.id, created.id, '複製元と複製先のIDは異なるべき');
  });

  it('TC-034: 正常系: 複製後の金額が元と同じ', async () => {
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

  it('TC-035: 異常系: 存在しないID → 404', async () => {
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
// PATCH /api/estimates/[id]/status — ステータス変更
// ============================================================

describe('PATCH /api/estimates/[id]/status', () => {
  it('TC-036: 正常系: draft → sent', async () => {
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

  it('TC-037: 正常系: sent → won（受注）', async () => {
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

  it('TC-038: 正常系: sent → lost（失注）', async () => {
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

  it('TC-039: 正常系: won → draft（逆遷移 — 遷移制限なし）', async () => {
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
    assert.equal(body.status, 'draft', '遷移制限なし: won→draft も可能であるべき');
  });

  it('TC-040: 異常系: status不正値 → 400', async () => {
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

  it('TC-041: 異常系: statusフィールドなし → 400', async () => {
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

  it('TC-042: 異常系: 存在しないID → 404', async () => {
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
