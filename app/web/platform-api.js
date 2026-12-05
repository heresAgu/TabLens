import {isWebEdition} from './ui-context.js';

// Keep the three desktop editions on their existing server API. Only V4 uses
// browser storage; never replace global fetch (images and samples still use it).
export async function platformFetch(input, options) {
  if (!isWebEdition) return globalThis.fetch(input, options);
  const {localApiFetch} = await import('./v4/local-api.js');
  return localApiFetch(input, options);
}
