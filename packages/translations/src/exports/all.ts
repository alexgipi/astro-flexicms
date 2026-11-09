import { ca } from '../languages/ca.js';
import { en } from '../languages/en.js';
import { es } from '../languages/es.js';
import { fr } from '../languages/fr.js';
import type { SupportedLanguages } from '../types.js';

/** All bundled locale dictionaries. Import this subpath only when every locale is needed. */
export const translations = { en, es, ca, fr } satisfies SupportedLanguages;
