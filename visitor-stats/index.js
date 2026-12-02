import { DurableObject } from 'cloudflare:workers';

export class VisitorCounter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS visits (
      country TEXT PRIMARY KEY,
      views INTEGER NOT NULL
    )`);
  }

  record(country) {
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec(`INSERT INTO visits (country, views) VALUES (?, 1)
        ON CONFLICT (country) DO UPDATE SET views = views + 1`, country);

      let total = 0;
      const countries = {};
      for (const row of this.sql.exec('SELECT country, views FROM visits')) {
        total += row.views;
        if (row.country !== 'XX') countries[row.country] = row.views;
      }
      return { total, countries };
    });
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/visits') {
      return new Response('Not found', { status: 404 });
    }
    if (request.headers.get('Origin') !== env.SITE_ORIGIN) {
      return new Response('Forbidden', { status: 403 });
    }

    const headers = {
      'Access-Control-Allow-Origin': env.SITE_ORIGIN,
      'Cache-Control': 'no-store',
      'Vary': 'Origin'
    };
    if (request.method !== 'POST') {
      return new Response('Method not allowed', {
        status: 405,
        headers: { ...headers, 'Allow': 'POST' }
      });
    }

    const country = /^[A-Z]{2}$/.test(request.cf?.country ?? '') ? request.cf.country : 'XX';
    const stats = await env.VISITOR_COUNTER.getByName('homepage').record(country);
    return Response.json(stats, { headers });
  }
};
