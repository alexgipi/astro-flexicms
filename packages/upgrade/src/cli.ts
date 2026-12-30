#!/usr/bin/env node
import { runUpgradeCLI } from './index';

/**
 * Entry de proceso del bin `flexicms-upgrade` (P3): todo el trabajo vive en
 * `runUpgradeCLI` (testeable, con IO y runner inyectables); aquí solo argv,
 * código de salida y `exit` para cortar el event loop.
 */
const code = await runUpgradeCLI(process.argv.slice(2));
process.exit(code);
