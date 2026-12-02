// A small tracker index for tests, built through the real buildIndex.
import { buildIndex } from '../../src/core/match.js';

export const smallSnapshot = {
  version: 1,
  owners: [
    { name: 'Google LLC', displayName: 'Google' },
    { name: 'Facebook, Inc.', displayName: 'Facebook' },
    { name: 'Hotjar Ltd', displayName: 'Hotjar' }
  ],
  trackers: {
    'doubleclick.net': [0, 'advertising', 1],
    'facebook.com': [1, 'social', 2],
    'fonts.googleapis.com': [0, 'other', 0],
    'google-analytics.com': [0, 'analytics', 0],
    'googleapis.com': [0, 'other', 0],
    'hotjar.com': [2, 'replay', 3]
  }
};

export const smallIndex = buildIndex(smallSnapshot);
