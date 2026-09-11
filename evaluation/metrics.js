function relevantTitles(relevance, minRelevance = 1) {
    return Object.entries(relevance)
      .filter(([, score]) => score >= minRelevance)
      .map(([title]) => title);
  }
  
  
  export function hitAtK(results, relevance, k) {
    const relevant = relevantTitles(relevance);
  
    const topK = results
      .slice(0, k)
      .map(result => result.title);
  
    return relevant.some(title => topK.includes(title))
      ? 1
      : 0;
  }
  
  
  export function recallAtK(results, relevance, k) {
    const relevant = relevantTitles(relevance);
  
    if (relevant.length === 0) {
      return 0;
    }
  
    const topK = results
      .slice(0, k)
      .map(result => result.title);
  
    const retrievedRelevant = relevant.filter(
      title => topK.includes(title)
    );
  
    return retrievedRelevant.length / relevant.length;
  }
  
  
  export function reciprocalRank(
    results,
    relevance,
    minRelevance = 2
  ) {
    const relevant = relevantTitles(
      relevance,
      minRelevance
    );
  
    const index = results.findIndex(
      result => relevant.includes(result.title)
    );
  
    return index === -1
      ? 0
      : 1 / (index + 1);
  }
  
  
  function dcgAtK(results, relevance, k) {
    return results
      .slice(0, k)
      .reduce((total, result, index) => {
        const rel = relevance[result.title] || 0;
  
        if (rel === 0) {
          return total;
        }
  
        const gain =
          (Math.pow(2, rel) - 1) /
          Math.log2(index + 2);
  
        return total + gain;
      }, 0);
  }
  
  
  export function ndcgAtK(results, relevance, k) {
    const actualDCG =
      dcgAtK(results, relevance, k);
  
    const idealResults =
      Object.entries(relevance)
        .sort(([, a], [, b]) => b - a)
        .map(([title]) => ({
          title
        }));
  
    const idealDCG =
      dcgAtK(idealResults, relevance, k);
  
    if (idealDCG === 0) {
      return 0;
    }
  
    return actualDCG / idealDCG;
  }