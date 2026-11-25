/** A small valid Marker Kit v: 1 recipe made for tests. */
export function testIcon(change: (recipe: Record<string, any>) => void = () => undefined): string {
  const recipe: Record<string, any> = {
    v: 1,
    name: 'test-marker',
    kind: 'omp',
    symbol: '★',
    layers: [
      { id: 'palette', type: 'palette', attrs: { mark: '#3d6fff' } },
      { id: 'motion', type: 'motion', attrs: { preset: 'r4', idlePeriod: 2, idleStep: 1.2, idleSteps: 2 } },
      { id: 'surface', type: 'surface', attrs: { method: 'bayer8' } },
      { id: 'ring-1', type: 'ring', attrs: { form: 'rosewindow', fold: 4, reach: 0.42 } },
      { id: 'face', type: 'face', attrs: { shape: 'squircle', bevel: 0.5, flare: 0.8 } },
      { id: 'symbol', type: 'symbol', attrs: { render: 'vector', fit: 0.66 } },
    ],
  };
  change(recipe);
  return JSON.stringify(recipe);
}
