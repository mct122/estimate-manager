// Deep-link ids of the sample requests (lib/sample-requests.ts). Kept in a file of their own,
// with no imports, because next.config.ts reads them when the server starts.
export const SAMPLE_SLUGS = ['inquiry-email', 'app-requirements', 'english-request'] as const
export type SampleSlug = (typeof SAMPLE_SLUGS)[number]
