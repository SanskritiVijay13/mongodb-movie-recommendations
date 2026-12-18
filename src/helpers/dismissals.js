export const dismissalDurationMs = 30 * 24 * 60 * 60 * 1000;

export function activeDismissedIds(customer, now = Date.now()) {
  return (customer?.movieDismissals ?? [])
    .filter(({ expiresAt }) => expiresAt instanceof Date && expiresAt.getTime() > now)
    .map(({ movieId }) => movieId);
}

export function dismissalUpdate(movieId, dismiss, now = new Date(Date.now())) {
  const active = {
    $filter: {
      input: { $ifNull: ['$movieDismissals', []] },
      as: 'entry',
      cond: dismiss
        ? { $gt: ['$$entry.expiresAt', now] }
        : { $and: [{ $gt: ['$$entry.expiresAt', now] }, { $ne: ['$$entry.movieId', movieId] }] }
    }
  };

  return [
    {
      $set: {
        movieDismissals: dismiss ? {
          $let: {
            vars: { active },
            in: {
              $cond: [
                { $in: [movieId, '$$active.movieId'] },
                '$$active',
                { $concatArrays: ['$$active', [{ movieId, expiresAt: new Date(now.getTime() + dismissalDurationMs) }]] }
              ]
            }
          }
        } : active
      }
    },
    // Legacy IDs have no date from which a 30-day window can be derived.
    { $unset: 'dismissedMovieIds' }
  ];
}
