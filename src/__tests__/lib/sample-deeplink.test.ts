/** Deep-link query parsing: ?sample=<slug> picks a sample request, ?lang=en|ja the language. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_REQUESTS, sampleBySlug, sampleFromQuery } from '../../lib/sample-requests';
import { SAMPLE_SLUGS } from '../../lib/sample-slugs';
import { langFromQuery } from '../../lib/i18n';
import { LANG_REWRITES_JA, SAMPLE_REWRITE, SAMPLE_REWRITE_JA } from '../../next.config';
import config from '../../next.config';
import { routeLang } from '../../components/LanguageProvider';
import * as jaPage from '../../app/estimates/new/sample/[slug]/ja/page';
import { generateStaticParams } from '../../app/estimates/new/sample/[slug]/page';

describe('sampleFromQuery', () => {
  it('gives every sample a unique, URL-safe slug', () => {
    const slugs = SAMPLE_REQUESTS.map((s) => s.slug);
    assert.deepEqual(slugs, ['inquiry-email', 'app-requirements', 'english-request']);
    for (const slug of slugs) assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.equal(new Set(slugs).size, slugs.length);
  });

  it('finds a known sample from a query string or URLSearchParams', () => {
    assert.equal(sampleFromQuery('?sample=english-request')?.key, 'ai.sample.english');
    assert.equal(sampleFromQuery('sample=app-requirements')?.key, 'ai.sample.app');
    assert.equal(sampleFromQuery(new URLSearchParams({ sample: 'inquiry-email' }))?.key, 'ai.sample.email');
  });

  it('ignores letter case and surrounding spaces', () => {
    assert.equal(sampleFromQuery('?sample=%20Inquiry-EMAIL%20')?.slug, 'inquiry-email');
  });

  it('returns null for an unknown, empty or missing sample (normal empty form)', () => {
    for (const q of ['?sample=nope', '?sample=', '?sample=%20', '', '?', '?lang=ja', '?sample=ai.sample.email', '?sample=__proto__']) {
      assert.equal(sampleFromQuery(q), null, q);
    }
  });

  it('works next to a Japanese language parameter, and the Japanese samples keep their text', () => {
    const q = '?sample=inquiry-email&lang=ja';
    const sample = sampleFromQuery(q);
    assert.equal(sample?.slug, 'inquiry-email');
    assert.match(sample!.text, /コーポレートサイトリニューアル/);
    assert.equal(langFromQuery(q), 'ja');
  });
});

describe('prerendered sample pages and the rewrite', () => {
  it('has one static page per sample slug', () => {
    assert.deepEqual([...SAMPLE_SLUGS], SAMPLE_REQUESTS.map((s) => s.slug));
    assert.deepEqual(generateStaticParams(), SAMPLE_SLUGS.map((slug) => ({ slug })));
    for (const slug of SAMPLE_SLUGS) assert.equal(sampleBySlug(slug)?.slug, slug);
    assert.equal(sampleBySlug('nope'), null);
  });
  it('rewrites only exact known slugs on /estimates/new to the sample page', () => {
    assert.equal(SAMPLE_REWRITE.source, '/estimates/new');
    assert.equal(SAMPLE_REWRITE.destination, '/estimates/new/sample/:slug');
    // Next.js anchors the value pattern; the same anchored check here.
    const pattern = new RegExp('^' + SAMPLE_REWRITE.has[0].value + '$');
    for (const slug of SAMPLE_SLUGS) assert.equal(pattern.exec(slug)?.groups?.slug, slug);
    for (const other of ['', 'nope', 'english-request-x', 'x-english-request', 'English-Request']) assert.equal(pattern.test(other), false, other);
  });
});

describe('Japanese sample pages (?sample=<slug>&lang=ja)', () => {
  it('rewrites to the prerendered Japanese page first, only for lang=ja exactly', async () => {
    const rewrites = await config.rewrites!();
    assert.ok(!Array.isArray(rewrites));
    assert.deepEqual(rewrites.beforeFiles, [SAMPLE_REWRITE_JA, SAMPLE_REWRITE, ...LANG_REWRITES_JA], 'the Japanese sample rule is checked first');
    assert.equal(SAMPLE_REWRITE_JA.destination, '/estimates/new/sample/:slug/ja');
    assert.deepEqual(SAMPLE_REWRITE_JA.has[0], SAMPLE_REWRITE.has[0]);
    assert.deepEqual(SAMPLE_REWRITE_JA.has[1], { type: 'query', key: 'lang', value: 'ja' });
    assert.equal(jaPage.dynamicParams, false);
    assert.deepEqual(jaPage.generateStaticParams(), SAMPLE_SLUGS.map((slug) => ({ slug })));
  });
  it('routeLang is Japanese only on the Japanese variants', () => {
    for (const segments of [
      ['estimates', 'new', 'sample', 'inquiry-email', 'ja'],
      ['ja'],
      ['estimates', 'new', 'ja'],
      ['estimates', '12', 'ja'],
      ['estimates', '12', 'edit', 'ja'],
      ['estimates', '12', 'preview', 'ja'],
    ]) {
      assert.equal(routeLang(segments), 'ja', JSON.stringify(segments));
    }
    for (const segments of [
      null, [], ['estimates', 'new'], ['estimates', '12'], ['estimates', '12', 'edit'], ['en'], ['estimates', 'ja'],
      ['estimates', 'new', 'sample', 'inquiry-email'], ['estimates', 'new', 'sample', 'inquiry-email', 'en'],
      ['estimates', 'new', 'sample', 'inquiry-email', 'ja', 'x'], ['estimates', '1', 'sample', 'x', 'ja'],
      ['estimates', 'new', 'edit', 'ja'], ['estimates', '12', 'delete', 'ja'], ['other', 'x', 'ja'], ['estimates', 'ja', 'ja'],
    ]) {
      assert.equal(routeLang(segments), null, JSON.stringify(segments));
    }
  });
});

describe('?lang=ja on the other pages', () => {
  it('rewrites the list, the form and an estimate\'s pages to their Japanese variants, only for lang=ja exactly', () => {
    assert.deepEqual(
      LANG_REWRITES_JA.map((r) => [r.source, r.destination]),
      [
        ['/', '/ja'],
        ['/estimates/:id', '/estimates/:id/ja'],
        ['/estimates/:id/edit', '/estimates/:id/edit/ja'],
        ['/estimates/:id/preview', '/estimates/:id/preview/ja'],
      ],
    );
    for (const r of LANG_REWRITES_JA) assert.deepEqual(r.has, [{ type: 'query', key: 'lang', value: 'ja' }]);
  });
  it('each Japanese variant is the same page component', async () => {
    const pairs: [string, string][] = [
      ['../../app/ja/page', '../../app/page'],
      ['../../app/estimates/new/ja/page', '../../app/estimates/new/page'],
      ['../../app/estimates/[id]/ja/page', '../../app/estimates/[id]/page'],
      ['../../app/estimates/[id]/edit/ja/page', '../../app/estimates/[id]/edit/page'],
      ['../../app/estimates/[id]/preview/ja/page', '../../app/estimates/[id]/page'],
    ];
    for (const [variant, original] of pairs) {
      assert.equal((await import(variant)).default, (await import(original)).default, variant);
    }
  });
});

describe('langFromQuery', () => {
  it('reads en and ja, ignoring case and spaces', () => {
    assert.equal(langFromQuery('?lang=ja'), 'ja');
    assert.equal(langFromQuery('?lang=EN'), 'en');
    assert.equal(langFromQuery(new URLSearchParams({ lang: ' ja ' })), 'ja');
  });
  it('returns null for an unknown, empty or missing language', () => {
    for (const q of ['?lang=fr', '?lang=', '', '?sample=english-request', '?lang=japanese']) assert.equal(langFromQuery(q), null, q);
  });
});
