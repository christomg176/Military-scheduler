import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Pages are lazy chunks: the first visit in a test file transforms the module.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => cleanup());
