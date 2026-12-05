db.getSiblingDB('sample_mflix').movies.createSearchIndex(
  'movie-recommendation',
  'vectorSearch',
  {
    fields: [
      {
        type: 'autoEmbed',
        path: 'fullplot',
        model: 'voyage-4-lite',
        modality: 'text'
      },
      { type: 'filter', path: 'type' },
      { type: 'filter', path: '_id' }
    ]
  }
);
