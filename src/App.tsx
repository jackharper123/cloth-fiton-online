import { Suspense, lazy } from 'react';
import { assetUrl } from './assets';

const Editor = lazy(() => import('./Editor'));

// Keep previously shared fitting-room links working without keeping other pages.
const editorRoot = assetUrl('');
if (window.location.pathname !== editorRoot || window.location.hash) {
  window.history.replaceState(null, '', editorRoot + window.location.search);
}

export default function App() {
  return (
    <main>
      <Suspense
        fallback={
          <div className="loading" role="status">
            Opening garment editor…
          </div>
        }
      >
        <Editor />
      </Suspense>
    </main>
  );
}
