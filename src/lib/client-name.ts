// ============================================================
// Client name fallback
// When a model leaves client_name empty, look for it in the request's own
// labelled lines, company names, self-introduction and signature. Only text
// that is in the request is returned; nothing is guessed.
// ============================================================

const MAX_NAME = 60

/** Characters of a Japanese name: kanji, katakana, Latin letters and digits (no hiragana or punctuation). */
const NAME = '[\\p{Script=Han}\\p{Script=Katakana}ー・ｰA-Za-z0-9Ａ-Ｚａ-ｚ０-９&＆]'
const JA_CORP = '(?:株式会社|有限会社|合同会社|合資会社|一般社団法人|一般財団法人)'
const EN_CORP = '(?:Inc\\.?|Ltd\\.?|LLC|LLP|PLC|Corp\\.?|Co\\.,? Ltd\\.?|K\\.K\\.|GmbH)'

/** Words that end "...です" but are not names. */
const NOT_A_NAME = /^(?:以上|担当|幸い|必要|不要|十分|可能|不可|未定|大丈夫|結構|予定|希望|急ぎ|大事|重要|問題|同様|本日|今回|現在|一点|一件)$/
const ROLE_END = /(?:担当|担当者|部|課|係|室|長|者|チーム)$/

const clean = (name: string) => name.trim().replace(/[\s,:：、。]+$/, '').slice(0, MAX_NAME)

/** Lines without blanks at either end, keeping empty lines between paragraphs. */
function lines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').trim().split('\n').map((l) => l.trim())
}

/** "Company: ..." / "会社名：..." style lines. */
function labelled(text: string): string {
  const match = text.match(/^(?:company(?: name)?|client|organi[sz]ation|会社名|社名|御社名|貴社名|依頼元|依頼主|お客様名)\s*[:：]\s*(.+)$/im)
  return match ? clean(match[1]) : ''
}

/** Names with a legal form, Japanese (either side) or English (after the name). */
function corporate(text: string): string {
  const ja = text.match(new RegExp(`(${JA_CORP}\\s?${NAME}{1,30}|${NAME}{1,30}\\s?${JA_CORP})`, 'u'))
  if (ja) return clean(ja[1])
  const en = text.match(new RegExp(`((?:[A-Z][\\w&'.-]*\\s){1,5}${EN_CORP})`))
  return en ? clean(en[1]) : ''
}

/** "〇〇様より" / "〇〇様からのご依頼": a client named by whoever forwarded the request. */
function forwarded(text: string): string {
  const match = text.match(new RegExp(`(${NAME}{2,30})様(?:より|から|の(?:ご依頼|案件|お見積))`, 'u'))
  return match ? clean(match[1]) : ''
}

/** "〇〇の総務担当です" or "〇〇です。" near the top of the request. */
function selfIntroduction(text: string): string {
  const head = lines(text).filter(Boolean).slice(0, 3).join('\n')
  const role = head.match(new RegExp(`(${NAME}{2,30})の[^。\\n]{0,20}?(?:担当|担当者|部|課|係|室)(?:の[^。\\n]{0,10})?です`, 'u'))
  if (role) return clean(role[1])
  const plain = new RegExp(`(?<=^|[。、\\s」）)!！]|\\p{Script=Hiragana})(${NAME}{2,30})です`, 'gu')
  for (const match of head.matchAll(plain)) {
    const name = match[1]
    if (!NOT_A_NAME.test(name) && !ROLE_END.test(name)) return clean(name)
  }
  return ''
}

/** "Maple Street Florist here." at the start of an English request. */
function hereIntro(text: string): string {
  const match = text.match(/(?:^|[.!?,\n]\s*)((?:[A-Z][\w&'.-]*\s){0,4}[A-Z][\w&'.-]*) here\b/m)
  return match && !/^(?:Hi|Hello|Hey|Dear|Just|We|I)$/i.test(match[1]) ? clean(match[1]) : ''
}

/**
 * The signature: the last paragraph when it is a short name line on its own,
 * such as "架空雑貨店", "- Example Studio" or "-- sam, example supply co".
 */
function signature(text: string): string {
  const all = lines(text)
  const last = all[all.length - 1] ?? ''
  const blankBefore = all.length >= 2 && all[all.length - 2] === ''
  const dashed = last.match(/^(?:--?|—|–)\s*(.+)$/)
  if (dashed) {
    const parts = dashed[1].split(/\s*[,@]\s*/).filter(Boolean)
    return clean(parts[parts.length - 1] ?? '')
  }
  if (blankBefore && new RegExp(`^${NAME}{2,30}$`, 'u').test(last) && !NOT_A_NAME.test(last)) return clean(last)
  return ''
}

/** The client's name as written in the request, or '' when none is found. */
export function findClientName(text: string): string {
  for (const find of [labelled, corporate, forwarded, selfIntroduction, hereIntro, signature]) {
    const name = find(text)
    if (name) return name
  }
  return ''
}
