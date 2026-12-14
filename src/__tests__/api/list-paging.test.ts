if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
/** Sorting and paging of GET /api/estimates for long lists. */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { defaultOrder, pageCount, parseListQuery } from '../../lib/list-query';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'em-paging-'));

const q = (s: string) => parseListQuery(new URLSearchParams(s));

describe('list query parsing', () => {
  it('defaults to newest first with no paging, so old callers get the full list', () => {
    assert.deepEqual(q(''), { sort: 'created', order: 'desc', orderBy: 'created_at DESC, id DESC', page: null });
  });
  it('builds ORDER BY only from the whitelist, with id as the tie-breaker', () => {
    assert.equal((q('sort=client&order=asc') as { orderBy: string }).orderBy, 'client_name COLLATE NOCASE ASC, id ASC');
    assert.equal((q('sort=total') as { orderBy: string }).orderBy, 'currency ASC, total_amount DESC, id DESC');
    assert.equal((q('sort=title') as { order: string }).order, 'asc');
    assert.equal(defaultOrder('created'), 'desc');
  });
  it('rejects unknown sort keys, orders and bad page numbers', () => {
    for (const bad of ['sort=id', 'sort=created_at;DROP TABLE estimates', 'order=up', 'page=0', 'page=-1', 'page=1.5', 'page=x', 'per_page=0', 'per_page=101', 'per_page=']) {
      assert.ok('error' in q(bad), bad);
    }
  });
  it('fills in page 1 and 20 rows when only one paging value is given', () => {
    assert.deepEqual((q('page=3') as { page: unknown }).page, { page: 3, perPage: 20 });
    assert.deepEqual((q('per_page=50') as { page: unknown }).page, { page: 1, perPage: 50 });
  });
  it('counts pages, with at least one', () => {
    assert.equal(pageCount(0, 20), 1);
    assert.equal(pageCount(20, 20), 1);
    assert.equal(pageCount(21, 20), 2);
  });
});

describe('GET /api/estimates with sort and pages', () => {
  let list: typeof import('../../app/api/estimates/route').GET;
  before(async () => {
    list = (await import('../../app/api/estimates/route')).GET;
    const db = (await import('../../lib/db')).default();
    db.exec('DELETE FROM estimate_items; DELETE FROM estimates;');
    const insert = db.prepare(
      'INSERT INTO estimates (title, client_name, status, currency, tax_rate, total_amount, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    // 45 rows; created_at repeats in threes so the id tie-breaker matters.
    for (let i = 1; i <= 45; i++) {
      const day = String(1 + Math.floor((i - 1) / 3)).padStart(2, '0');
      insert.run(`Project ${String(i).padStart(2, '0')}`, i % 2 ? 'alpha Co' : 'Beta Co', i % 4 === 0 ? 'won' : 'sent', i % 3 === 0 ? 'CAD' : 'JPY', 10, i * 1000, `2026-11-${day}T00:00:00Z`);
    }
  });
  const get = async (query: string) => {
    const res = await list(new NextRequest(`http://localhost/api/estimates${query}`));
    return { status: res.status, total: res.headers.get('X-Total-Count'), body: await res.json() };
  };

  it('pages through every row exactly once, newest first', async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const { body, total } = await get(`?page=${page}&per_page=20`);
      assert.equal(total, '45');
      assert.equal(body.length, page < 3 ? 20 : 5);
      seen.push(...body.map((r: { title: string }) => r.title));
    }
    assert.equal(new Set(seen).size, 45, 'no row repeated or skipped');
    assert.equal(seen[0], 'Project 45');
    assert.equal(seen[44], 'Project 01');
    const beyond = await get('?page=4&per_page=20');
    assert.deepEqual(beyond.body, []);
    assert.equal(beyond.total, '45', 'the count tells the page to step back');
  });

  it('keeps the plain array when no paging is asked for', async () => {
    const { body, total } = await get('');
    assert.equal(body.length, 45);
    assert.equal(total, '45');
  });

  it('sorts by client (case-insensitive) and title', async () => {
    const byClient = (await get('?sort=client&order=asc&per_page=100')).body;
    assert.equal(byClient[0].client_name, 'alpha Co');
    assert.equal(byClient.at(-1).client_name, 'Beta Co');
    const byTitle = (await get('?sort=title&order=desc&per_page=5')).body;
    assert.deepEqual(byTitle.map((r: { title: string }) => r.title), ['Project 45', 'Project 44', 'Project 43', 'Project 42', 'Project 41']);
  });

  it('sorts totals within each currency, never mixing CAD and JPY', async () => {
    const rows = (await get('?sort=total&order=desc&per_page=100')).body as { currency: string; total_amount: number }[];
    const firstJpy = rows.findIndex((r) => r.currency === 'JPY');
    assert.ok(rows.slice(0, firstJpy).every((r) => r.currency === 'CAD'));
    assert.ok(rows.slice(firstJpy).every((r) => r.currency === 'JPY'));
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].currency === rows[i - 1].currency) assert.ok(rows[i].total_amount <= rows[i - 1].total_amount);
    }
  });

  it('counts only the filtered rows', async () => {
    const { body, total } = await get('?status=won&currency=JPY&page=1&per_page=3');
    const expected = Array.from({ length: 45 }, (_, k) => k + 1).filter((i) => i % 4 === 0 && i % 3 !== 0).length;
    assert.equal(total, String(expected));
    assert.equal(body.length, 3);
  });

  it('answers 400 for a bad sort or page instead of running it', async () => {
    for (const query of ['?sort=password', '?order=sideways', '?page=0', '?per_page=1000']) {
      assert.equal((await get(query)).status, 400, query);
    }
  });
});
