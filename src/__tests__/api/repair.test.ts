if (process.env.ISOLATED_TEST_RUN !== '1') throw new Error('Use npm test: original data must never be opened');
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST, GET as LIST } from '../../app/api/estimates/route';
import { GET, PUT, DELETE } from '../../app/api/estimates/[id]/route';
import { POST as DUPLICATE } from '../../app/api/estimates/[id]/duplicate/route';
import { PATCH } from '../../app/api/estimates/[id]/status/route';
import getDb from '../../lib/db';
import { validateBody } from '../../lib/estimate-validation';

const body = { title: 'Synthetic repair', client_name: 'Synthetic 100%_client', tax_rate: 3, notes: 'Synthetic only', items: [{ description: 'Synthetic item', quantity: 1, unit_price: 333 }] };
const request = (method: string, value: unknown) => new NextRequest('http://localhost/api/estimates', { method, body: JSON.stringify(value), headers: { 'Content-Type': 'application/json' } });
const context = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
async function create() { const response = await POST(request('POST', body)); assert.equal(response.status, 201); return response.json(); }
function counts() { return [getDb().prepare('SELECT count(*) n FROM estimates').get(), getDb().prepare('SELECT count(*) n FROM estimate_items').get()].map(row => ({ ...row })); }
beforeEach(() => { const db=getDb(); db.exec('DROP TRIGGER IF EXISTS fail_item; DELETE FROM estimate_items; DELETE FROM estimates;'); });

describe('Repair regressions', () => {
  for (const notes of [{ invalid: true }, [], 1, true]) it(`rejects notes type ${JSON.stringify(notes)}`, async () => {
    const before=counts(); const response=await POST(request('POST', { ...body, notes })); assert.equal(response.status,400); assert.deepEqual(counts(),before);
  });
  it('rejects non-finite tax rates in shared validation', () => { for (const tax_rate of [NaN,Infinity,-Infinity]) assert.ok('error' in validateBody({ ...body,tax_rate })); });
  it('treats percent and underscore in customer search literally', async () => {
    await create(); await POST(request('POST',{...body,client_name:'Synthetic ordinary client'}));
    for (const q of ['%', '_', '100%_']) { const response=await LIST(new NextRequest('http://localhost/api/estimates?client_name='+encodeURIComponent(q))); const rows=await response.json(); assert.equal(rows.length,1); assert.equal(rows[0].client_name,body.client_name); }
  });
  it('returns 400 for malformed JSON in create, edit and status', async () => {
    const estimate=await create();
    for (const method of ['POST','PUT','PATCH']) { const req=new NextRequest('http://localhost/api/estimates',{method,body:'{invalid'}); const response=method==='POST'?await POST(req):method==='PUT'?await PUT(req,context(estimate.id)):await PATCH(req,context(estimate.id));assert.equal(response.status,400); }
    assert.equal((await(await GET(request('POST',{}),context(estimate.id))).json()).total_amount,343);
  });
  it('rolls back partial create on database failure', async () => {
    getDb().exec("CREATE TRIGGER fail_item BEFORE INSERT ON estimate_items BEGIN SELECT RAISE(ABORT, 'synthetic injected failure'); END;");
    assert.equal((await POST(request('POST',body))).status,500); assert.deepEqual(counts(),[{n:0},{n:0}]);
  });
  it('rolls back edit after deleting old items on database failure', async () => {
    const estimate=await create();getDb().exec("CREATE TRIGGER fail_item BEFORE INSERT ON estimate_items BEGIN SELECT RAISE(ABORT, 'synthetic injected failure'); END;");
    assert.equal((await PUT(request('PUT',{...body,title:'Synthetic changed'}),context(estimate.id))).status,500);
    const current=await(await GET(request('POST',{}),context(estimate.id))).json();assert.deepEqual(current,estimate);
  });
  it('rolls back partial duplicate on database failure', async () => {
    const estimate=await create();getDb().exec("CREATE TRIGGER fail_item BEFORE INSERT ON estimate_items BEGIN SELECT RAISE(ABORT, 'synthetic injected failure'); END;");
    assert.equal((await DUPLICATE(request('POST',{}),context(estimate.id))).status,500);assert.deepEqual(counts(),[{n:1},{n:1}]);
  });
  it('persists status, resets only duplicate status, and cascades delete', async () => {
    const estimate=await create();assert.equal((await PATCH(request('PATCH',{status:'won'}),context(estimate.id))).status,200);
    const copy=await(await DUPLICATE(request('POST',{}),context(estimate.id))).json();assert.equal(copy.status,'draft');assert.equal(copy.total_amount,343);
    assert.equal((await(await GET(request('POST',{}),context(estimate.id))).json()).status,'won');await DELETE(request('POST',{}),context(copy.id));assert.deepEqual(counts(),[{n:1},{n:1}]);
  });
});
