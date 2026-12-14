/** Demo drafter: titles named from the email and points to confirm that match its real gaps (EN + JA). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { demoDraft, findTitle } from '../../lib/demo-drafter';
import { SAMPLE_REQUESTS } from '../../lib/sample-requests';

const JAPANESE = /[぀-ヿ一-鿿]/;
const notes = (text: string, lang: 'en' | 'ja') => demoDraft(text, lang).assumptions;
const has = (list: string[], pattern: RegExp) => list.some((a) => pattern.test(a));

describe('demo drafter titles', () => {
  const cases: [string, 'en' | 'ja', string][] = [
    [SAMPLE_REQUESTS[2].text, 'en', 'E-commerce site with Stripe checkout'],
    [SAMPLE_REQUESTS[2].text, 'ja', 'ECサイト（Stripe決済付き）'],
    [SAMPLE_REQUESTS[0].text, 'en', 'Corporate website renewal with news updates'],
    [SAMPLE_REQUESTS[0].text, 'ja', 'コーポレートサイトリニューアル（お知らせ更新付き）'],
    [SAMPLE_REQUESTS[1].text, 'ja', '備品貸出管理Webアプリ（オンライン予約付き）'],
    ['We keep losing track of customer orders. Maybe a website could help?', 'en', 'Order tracking website'],
    ['Please quote 12 months of maintenance for our WordPress website.', 'en', 'Website maintenance'],
    ['現在のWordPressサイトの保守を12ヶ月お願いします。現在の制作会社からの引き継ぎです。', 'ja', 'Webサイト保守'],
    ['新商品のランディングページのデザインだけをお願いしたいです。', 'ja', 'ランディングページデザイン'],
    ['We need a booking feature for our iOS and Android app.', 'en', 'Mobile app with online booking'],
  ];
  for (const [text, lang, title] of cases) {
    it(`${lang}: ${title}`, () => assert.equal(demoDraft(text, lang).title, title));
  }
  it('uses a subject line in the output language when no kind of project is recognised', () => {
    assert.equal(findTitle('Subject: Re: Quote for office move checklist\nThanks', [], 'en'), 'office move checklist');
    assert.equal(findTitle('件名: 社内研修資料のご相談\nよろしくお願いします', [], 'ja'), '社内研修資料');
  });
  it('ignores a subject in the other language and falls back to the drafted rows', () => {
    assert.equal(findTitle('件名: 社内研修資料のご相談', ['Testing and QA (person-days)'], 'en'), 'Testing and QA estimate');
    assert.equal(findTitle('', [], 'ja'), 'Web制作の見積');
    assert.equal(findTitle('', [], 'en'), 'Web project estimate');
  });
  it('never puts Japanese into an English title, even from a Japanese email', () => {
    for (const sample of SAMPLE_REQUESTS) assert.doesNotMatch(demoDraft(sample.text, 'en').title, JAPANESE);
  });
});

describe('demo drafter points to confirm', () => {
  it('lists the gaps of a payment site: deadline, budget, fees, hosting, content (EN and JA)', () => {
    const en = notes(SAMPLE_REQUESTS[2].text, 'en');
    for (const pattern of [/No deadline/, /No budget/, /payment provider's fees/, /Hosting and the domain/, /text and photos/]) {
      assert.ok(has(en, pattern), `${pattern} in ${JSON.stringify(en)}`);
    }
    const ja = notes(SAMPLE_REQUESTS[2].text, 'ja');
    for (const pattern of [/納期・公開希望日/, /予算が書かれていません/, /決済手数料/, /サーバー・ドメイン/, /素材/]) {
      assert.ok(has(ja, pattern), `${pattern} in ${JSON.stringify(ja)}`);
    }
  });
  it('does not ask what the email already answers', () => {
    const text = 'We need a 6-page website by the end of March. Budget is $5,000. We will supply the photos and text. Hosting is on our existing server.';
    const en = notes(text, 'en');
    assert.ok(has(en, /deadline "by the end of March"/), JSON.stringify(en));
    for (const pattern of [/No deadline/, /budget/i, /page count/, /Hosting/, /text and photos/, /fees/]) {
      assert.ok(!has(en, pattern), `${pattern} should be absent: ${JSON.stringify(en)}`);
    }
  });
  it('asks for an amount when the budget is only mentioned', () => {
    assert.ok(has(notes('Our budget is tight. We want a small website.', 'en'), /no amount/));
    assert.ok(has(notes('予算は少なめです。サイトを作りたいです。', 'ja'), /金額がありません/));
  });
  it('asks about data, users and roles for an internal app (JA sample)', () => {
    const ja = notes(SAMPLE_REQUESTS[1].text, 'ja');
    assert.ok(has(ja, /既存データの件数と形式/));
    assert.ok(has(ja, /利用者の人数と権限/));
    assert.ok(!has(ja, /サーバー・ドメイン/), 'AWS is named, so hosting is answered');
  });
  it('quotes a Japanese deadline only in Japanese notes', () => {
    assert.ok(has(notes(SAMPLE_REQUESTS[0].text, 'ja'), /納期「3月末まで」/));
    const en = notes(SAMPLE_REQUESTS[0].text, 'en');
    assert.ok(has(en, /deadline given in the email/));
    for (const note of en) assert.doesNotMatch(note, JAPANESE);
  });
  it('treats maintenance of an existing site as maintenance: no deadline, page or content questions', () => {
    const ja = notes('現在のWordPressサイト（約20ページ）の保守を来月から12ヶ月お願いしたいです。', 'ja');
    assert.ok(!has(ja, /納期/), JSON.stringify(ja));
    assert.ok(!has(ja, /ページ数/));
    assert.ok(!has(ja, /素材/));
    assert.ok(!has(ja, /保守期間/), 'the period is given');
    assert.ok(has(notes('Please look after our website (maintenance).', 'en'), /maintenance period/));
  });
  it('always ends with the demo notice and stays within 10 notes', () => {
    for (const sample of SAMPLE_REQUESTS) {
      for (const lang of ['en', 'ja'] as const) {
        const list = notes(sample.text, lang);
        assert.match(list.at(-1)!, /Demo-mode draft|デモモードの下書き/);
        assert.ok(list.length >= 2 && list.length <= 10);
      }
    }
  });
});
