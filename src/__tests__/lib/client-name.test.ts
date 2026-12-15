/** Client name fallback: names found in the request's own lines, never guessed. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findClientName } from '../../lib/client-name';

describe('findClientName', () => {
  it('reads labelled lines', () => {
    assert.equal(findClientName('Company: Pine Hollow Ceramics\nWe need a shop.'), 'Pine Hollow Ceramics');
    assert.equal(findClientName('会社名：架空印刷\nサイト制作のご相談です。'), '架空印刷');
  });

  it('finds Japanese legal forms on either side and English legal suffixes', () => {
    assert.equal(findClientName('お世話になります。株式会社架空ラボの者です。'), '株式会社架空ラボ');
    assert.equal(findClientName('いつもありがとうございます。架空運輸有限会社です。'), '架空運輸有限会社');
    assert.equal(findClientName('Thanks,\nRiver Bend Widgets Inc.'), 'River Bend Widgets Inc.');
    assert.equal(findClientName('Regards, Kai @ Imaginary Systems K.K.'), 'Imaginary Systems K.K.');
  });

  it('finds a client named by whoever forwarded the request', () => {
    assert.equal(findClientName('架空酒店様よりご依頼です。LPを1ページ。'), '架空酒店');
  });

  it('reads a self-introduction near the top, skipping roles and ordinary words', () => {
    assert.equal(findClientName('架空工房の営業担当です。\n名刺のデザインをお願いします。'), '架空工房');
    assert.equal(findClientName('札幌で花屋を営んでいる架空フラワーです。\nサイトを作りたいです。'), '架空フラワー');
    assert.equal(findClientName('急ぎです！\nバナーを2枚お願いします。'), '');
    assert.equal(findClientName('サイトは不要です。\nロゴだけお願いします。'), '');
    assert.equal(findClientName('Hello, Copper Kettle Cafe here. We need a menu page.'), 'Copper Kettle Cafe');
  });

  it('reads a signature that stands alone at the end', () => {
    assert.equal(findClientName('バナーを3枚お願いします。\n\n架空文具店'), '架空文具店');
    assert.equal(findClientName('need a quick fix asap\n\n-- lee, hilltop garden supply'), 'hilltop garden supply');
    assert.equal(findClientName('One landing page please.\n- Northwind Labs'), 'Northwind Labs');
  });

  it('returns an empty string when the request names nobody', () => {
    assert.equal(findClientName('新しいサービスのアイデアがあり、アプリかWebか迷っています。'), '');
    assert.equal(findClientName('We need a 5-page website with a contact form.'), '');
    assert.equal(findClientName('画面は8画面くらいです。\nCSV出力'), '', 'a last line right after the text is not a signature');
  });
});
