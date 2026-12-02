// The patterns that must never appear in src/ or in the shipped build (R9.6). Shared by
// test/unit/privacy.test.js and test/unit/build-audit.test.js.
export const FORBIDDEN = [
  { name: 'fetch(', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
  { name: 'WebSocket', re: /WebSocket/ },
  { name: 'sendBeacon', re: /sendBeacon/ },
  { name: 'eval(', re: /\beval\s*\(/ },
  { name: 'new Function', re: /new\s+Function\b/ },
  { name: 'innerHTML', re: /innerHTML/ },
  { name: 'outerHTML', re: /outerHTML/ },
  { name: 'insertAdjacentHTML', re: /insertAdjacentHTML/ },
  { name: 'http(s) URL', re: /https?:\/\//i }
];
