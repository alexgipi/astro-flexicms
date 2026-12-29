#!/usr/bin/env node
import { runMigrateCLI } from './index';

/**
 * Entry de proceso del CLI (`pnpm flexicms <comando>`): todo el trabajo vive
 * en `runMigrateCLI` (testeable); aquí solo argv, código de salida y `exit`
 * (corta el event loop de pools/sesiones del adapter).
 */
const code = await runMigrateCLI(process.argv.slice(2));
process.exit(code);
