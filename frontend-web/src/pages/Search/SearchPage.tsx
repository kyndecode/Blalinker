import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import TextSearch from './TextSearch';

// Carte et sa feuille de style chargées seulement en mode carte (PERF-07).
const MapSearch = lazy(() => import('./MapSearch'));

function MapLoading() {
  return <div className="min-h-screen bg-gray-50 dark:bg-gray-950" aria-busy="true" />;
}

/**
 * /search : recherche par mot-clé, ville et catégorie (tolérante aux fautes) par défaut ;
 * la carte des prestataires vérifiés autour de soi reste disponible (?mode=map).
 */
export default function SearchPage() {
  const [params] = useSearchParams();
  if (params.get('mode') !== 'map') return <TextSearch />;
  return (
    <Suspense fallback={<MapLoading />}>
      <MapSearch />
    </Suspense>
  );
}
