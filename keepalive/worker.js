/**
 * Supabase keep-alive.
 *
 * Supabase pauses free projects after 7 days without activity. This worker
 * runs every three days from Cloudflare's own scheduler (no repo, no PC, no
 * GitHub Actions 60-day rule) and makes one tiny read per project, which is
 * activity enough to keep them awake.
 *
 * The keys below are publishable (anon) keys - they are already public in the
 * storefront and the admin. Never put a secret/service key here.
 *
 * Add a vendor by adding one entry to PROJECTS and redeploying.
 */

const PROJECTS = [
  {
    name: 'alex-store',
    url: 'https://eyiyoluyrkgtquvqipxk.supabase.co',
    key: 'sb_publishable_QoHLNFBW95FsdB9Zr7Ddgg_UXvW9BBb',
    table: 'catalog_files',
  },
  {
    name: 'mughal-pakwan',
    url: 'https://ozlsuvmkbxrikmlkkoqb.supabase.co',
    key: 'sb_publishable_5oskUToWr-A20ZmaRSPlrg_8WbAHC6m',
    table: 'products',
  },
];

async function ping(project) {
  const url = `${project.url}/rest/v1/${project.table}?select=*&limit=1`;
  const res = await fetch(url, {
    headers: {
      apikey: project.key,
      Authorization: `Bearer ${project.key}`,
    },
  });
  return { name: project.name, status: res.status };
}

async function pingAll() {
  const results = [];
  for (const project of PROJECTS) {
    try {
      results.push(await ping(project));
    } catch (err) {
      // One unreachable project must not stop the others.
      results.push({ name: project.name, status: `error: ${err.message}` });
    }
  }
  return results;
}

export default {
  /** The daily cron. */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(pingAll().then((results) => console.log(JSON.stringify(results))));
  },

  /** Hitting the worker's URL by hand runs the same ping and reports it. */
  async fetch(request) {
    const results = await pingAll();
    return new Response(JSON.stringify(results, null, 2), {
      headers: { 'Content-Type': 'application/json' },
    });
  },
};
