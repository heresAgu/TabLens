// UI-specific browser state. Musical data and local APIs stay shared.
export const interfaceName=globalThis.document?.documentElement?.dataset?.interface==='next'?'next':'legacy';
export const uiEdition=interfaceName==='next'?(globalThis.document?.documentElement?.dataset?.edition==='studio'?'studio':'next'):'legacy';
export const isWebEdition=globalThis.document?.documentElement?.dataset?.webEdition==='v4';
const storageEdition=isWebEdition?'v4':uiEdition;
export const uiKey=key=>interfaceName==='next'?key.replace(/^tablens\./,`tablens.${storageEdition}.`):key;
export const draftDatabaseName=interfaceName==='next'?`tablens-${storageEdition}-drafts`:'tablens-drafts';
