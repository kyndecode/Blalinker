import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// findBy* / waitFor : 1 s par défaut, trop court quand toute la suite tourne sur une machine
// chargée (échecs aléatoires de Categories.test.tsx). Même réglage que frontend-web.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});
