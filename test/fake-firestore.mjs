// A stand-in for the few Firestore web API calls the game makes. It does not run
// firestore.rules; those can only be checked against the real thing.
export function fakeFirestore() {
  const docs = new Map();
  const root = '/v1/projects/demo/databases/(default)/documents/';
  const value = (doc, field) => Number(doc.fields[field]?.integerValue ?? 0);
  // Returns { status, json }
  function handle(method, url, body) {
    const { pathname, searchParams } = new URL(url, 'http://fake');
    const path = decodeURIComponent(pathname).replace(root, '');
    const name = root.slice(4) + path;
    if (method === 'PATCH') {
      if (searchParams.get('currentDocument.exists') === 'false' && docs.has(path)) return { status: 409, json: {} };
      docs.set(path, { name, fields: JSON.parse(body).fields });
      return { status: 200, json: docs.get(path) };
    }
    if (method !== 'GET') return { status: 501, json: {} };
    if (path.split('/').length % 2 === 0) return docs.has(path) ? { status: 200, json: docs.get(path) } : { status: 404, json: {} };
    const [field, direction] = searchParams.get('orderBy').split(' ');
    const found = [...docs].filter(([k]) => k.startsWith(`${path}/`)).map(([, d]) => d)
      .sort((a, b) => (value(a, field) - value(b, field)) * (direction === 'desc' ? -1 : 1))
      .slice(0, Number(searchParams.get('pageSize')));
    return { status: 200, json: found.length ? { documents: found } : {} };
  }
  return { docs, handle };
}
