// Turns a summary into the list of eyes to draw.

/** Largest number of single-tracker eyes; the rest are folded into one "others" eye. */
export const MAX_EYES = 60;
/** Id of the eye that stands for the trackers beyond the cap. */
export const OTHERS_ID = 'others';

/**
 * Builds the scene.
 *
 * With 60 trackers or fewer there is one eye per tracker. With more, the 60 with
 * the most requests keep their own eye and the rest become one "others" eye with
 * the summed request count. The counter numbers still describe all trackers.
 * @param {{site: string, trackers: object[], eyeCount: number, openCount: number, companyCount: number}} summary
 *   Result of `summarize`. `trackers` must be sorted by count descending.
 * @param {number} [maxEyes] The cap on single-tracker eyes.
 * @returns {{site: string, eyes: object[], eyeCount: number, openCount: number, companyCount: number}}
 *   Each eye has id, owner, displayName, category, count, closed, domains (what "Close this eye"
 *   blocks), siblings (other domains of the same company on this page), isOthers and, for the
 *   others eye, members and companies.
 */
export function buildScene(summary, maxEyes = MAX_EYES) {
  const trackers = summary.trackers;
  const domainsByOwner = new Map();
  for (const t of trackers) {
    if (!domainsByOwner.has(t.owner)) domainsByOwner.set(t.owner, []);
    domainsByOwner.get(t.owner).push(t.domain);
  }

  const shown = trackers.slice(0, maxEyes);
  const eyes = shown.map((t) => ({
    id: t.domain,
    owner: t.owner,
    displayName: t.displayName,
    category: t.category,
    count: t.count,
    closed: t.closed,
    domains: [t.domain],
    siblings: domainsByOwner.get(t.owner).filter((d) => d !== t.domain),
    isOthers: false
  }));

  const rest = trackers.slice(maxEyes);
  if (rest.length > 0) {
    const byOwner = new Map();
    for (const t of rest) {
      if (!byOwner.has(t.owner)) byOwner.set(t.owner, { owner: t.owner, displayName: t.displayName, domains: [], count: 0 });
      const c = byOwner.get(t.owner);
      c.domains.push(t.domain);
      c.count += t.count;
    }
    eyes.push({
      id: OTHERS_ID,
      owner: null,
      displayName: 'Other trackers',
      category: 'other',
      count: rest.reduce((n, t) => n + t.count, 0),
      closed: rest.every((t) => t.closed),
      domains: rest.map((t) => t.domain),
      siblings: [],
      isOthers: true,
      members: rest.map((t) => ({ domain: t.domain, owner: t.owner, displayName: t.displayName, count: t.count, closed: t.closed })),
      companies: [...byOwner.values()].sort((a, b) => b.count - a.count || (a.owner < b.owner ? -1 : 1))
    });
  }

  return {
    site: summary.site,
    eyes,
    eyeCount: summary.eyeCount,
    openCount: summary.openCount,
    companyCount: summary.companyCount
  };
}
