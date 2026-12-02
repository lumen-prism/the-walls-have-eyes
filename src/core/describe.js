// Words and visual keys for each tracker category, and the counter text.

/**
 * Category table. `plain` completes the sentence "This tracker ...".
 * `iris`, `pupil` and `striation` drive the eye drawing (see the visual steering).
 * Color is never the only signal: the pupil shape and striation differ too, and
 * the category is always also stated in words.
 */
export const CATEGORIES = Object.freeze({
  advertising: Object.freeze({
    label: 'advertising',
    plain: 'builds an advertising profile of you',
    iris: '#b3402f',
    pupil: 'round',
    striation: 'spokes'
  }),
  analytics: Object.freeze({
    label: 'analytics',
    plain: 'counts and studies visitors to this site',
    iris: '#c9a14a',
    pupil: 'round',
    striation: 'rings'
  }),
  replay: Object.freeze({
    label: 'session recording',
    plain: 'records where you move, click and type, like a replay of your visit',
    iris: '#7a5cc2',
    pupil: 'slit',
    striation: 'hatch'
  }),
  social: Object.freeze({
    label: 'social',
    plain: 'connects this page to a social network',
    iris: '#3f8f8a',
    pupil: 'oval',
    striation: 'spokes-sparse'
  }),
  other: Object.freeze({
    label: 'other',
    plain: 'its purpose is not listed',
    iris: '#8b8577',
    pupil: 'small',
    striation: 'none'
  })
});

/**
 * Looks up a category entry. Unknown names fall back to "other".
 * @param {string} category One of the five category names.
 * @returns {{label: string, plain: string, iris: string, pupil: string, striation: string}}
 */
export function categoryInfo(category) {
  return CATEGORIES[category] || CATEGORIES.other;
}

/**
 * The plain-words sentence for a category.
 * @param {string} category One of the five category names.
 * @returns {string} For example "records where you move, click and type, like a replay of your visit".
 */
export function plainWords(category) {
  return categoryInfo(category).plain;
}

/**
 * The category name as shown to people.
 * @param {string} category One of the five category names.
 * @returns {string} For example "advertising".
 */
export function categoryLabel(category) {
  return categoryInfo(category).label;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Formats the counter bar text.
 * @param {{eyeCount: number, openCount: number, companyCount: number}} summary Numbers from `summarize`.
 * @returns {string} One of: nothing found, all closed, some closed, or eyes open.
 */
export function formatCounter(summary) {
  const { eyeCount, openCount, companyCount } = summary;
  if (eyeCount === 0) return 'No known trackers contacted this page.';
  if (openCount === 0) {
    return eyeCount === 1 ? '1 eye is closed.' : `All ${eyeCount} eyes are closed.`;
  }
  const companies = plural(companyCount, 'company', 'companies');
  if (openCount < eyeCount) return `${openCount} of ${eyeCount} eyes open \u00b7 ${companies}`;
  return `${plural(eyeCount, 'eye', 'eyes')} on this page \u00b7 ${companies}`;
}

/**
 * Which of the four counter states applies.
 * @param {{eyeCount: number, openCount: number}} summary Numbers from `summarize`.
 * @returns {'none'|'open'|'some-closed'|'all-closed'}
 */
export function counterState(summary) {
  if (summary.eyeCount === 0) return 'none';
  if (summary.openCount === 0) return 'all-closed';
  return summary.openCount < summary.eyeCount ? 'some-closed' : 'open';
}

/**
 * The accessible name of an eye.
 * @param {{displayName: string, category: string, count: number, closed?: boolean}} eye Eye data.
 * @returns {string} For example "Google, advertising, 23 requests. Press Enter for details."
 */
export function eyeAriaLabel(eye) {
  const closed = eye.closed ? ', closed' : '';
  return `${eye.displayName}, ${categoryLabel(eye.category)}, ${plural(eye.count, 'request', 'requests')}${closed}. Press Enter for details.`;
}
