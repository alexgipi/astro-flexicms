import type { APIRoute } from 'astro';

export const GET: APIRoute = () => {
  return new Response(JSON.stringify({ ok: true, flexicms: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
