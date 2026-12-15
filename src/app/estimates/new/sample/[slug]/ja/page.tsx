import SampleEstimatePage, { generateStaticParams } from '../page'

// The Japanese variant of the sample page (?sample=<slug>&lang=ja is rewritten here). The root
// layout reads the route and renders the whole page in Japanese on the server (routeLang in
// components/LanguageProvider.tsx), so nothing switches language after load.
export const dynamicParams = false
export { generateStaticParams }
export default SampleEstimatePage
