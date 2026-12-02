import { DurableObject } from 'cloudflare:workers';

function getCity(location) {
  const name = location?.city?.trim();
  const region = location?.region?.trim() || '';
  const longitude = Number.parseFloat(location?.longitude);
  const latitude = Number.parseFloat(location?.latitude);
  if (!name || Math.abs(longitude) > 180 || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return null;
  }

  return {
    name, region,
    longitude: Math.round(longitude * 10) / 10,
    latitude: Math.round(latitude * 10) / 10
  };
}

export class VisitorCounter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS visits (
      country TEXT PRIMARY KEY,
      views INTEGER NOT NULL
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS visit_cities (
      id INTEGER PRIMARY KEY,
      country TEXT NOT NULL,
      region TEXT NOT NULL COLLATE NOCASE,
      name TEXT NOT NULL COLLATE NOCASE,
      longitude REAL NOT NULL,
      latitude REAL NOT NULL,
      UNIQUE (country, region, name)
    )`);
  }

  record(country, city) {
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec(`INSERT INTO visits (country, views) VALUES (?, 1)
        ON CONFLICT (country) DO UPDATE SET views = views + 1`, country);
      if (city) {
        this.sql.exec(`INSERT INTO visit_cities (country, region, name, longitude, latitude)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT (country, region, name) DO NOTHING`,
          country, city.region, city.name, city.longitude, city.latitude);
      }

      let total = 0;
      const countries = {};
      for (const row of this.sql.exec('SELECT country, views FROM visits')) {
        total += row.views;
        if (row.country !== 'XX') countries[row.country] = row.views;
      }
      const cities = Array.from(this.sql.exec(`SELECT name, region, longitude, latitude
        FROM visit_cities ORDER BY id DESC LIMIT 300`));
      return { total, countries, cities };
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
    const city = country === 'XX' ? null : getCity(request.cf);
    const stats = await env.VISITOR_COUNTER.getByName('homepage').record(country, city);
    return Response.json(stats, { headers });
  }
};
