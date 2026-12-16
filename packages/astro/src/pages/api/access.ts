import type { APIRoute } from 'astro';
import { accessOperation } from '@flexicms/core/api/access';

export const prerender = false;

/** Access Operation (docs/authentication/operations.md): reflexión de permisos. */
export const GET: APIRoute = (context) => accessOperation(context);
export const POST: APIRoute = (context) => accessOperation(context);
