const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');

const assets = ['index.html', 'app.js', 'colors.js', 'stations.js'];
let baseUrl, server, db, dir;

before(async () => {
  // Run an isolated copy so both database locations exist without touching user data.
  process.env.NODE_ENV = 'test';
  dir = fs.mkdtempSync(path.join(__dirname, 'fixture-'));
  for (const file of ['server.js', 'lib', ...assets]) {
    fs.cpSync(path.join(__dirname, '..', file), path.join(dir, file), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'data'));
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    fs.writeFileSync(path.join(dir, 'data', 'subway-tracker.db' + suffix), 'private');
  }

  db = require(path.join(dir, 'lib/db'));
  const app = require(path.join(dir, 'server'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('database, SQLite sidecars and backend files are private', async () => {
  for (const file of [
    'subway-tracker.db', 'data/subway-tracker.db', 'data/subway-tracker.db-wal',
    'data/subway-tracker.db-shm', 'data/subway-tracker.db-journal', 'server.js', 'lib/db.js'
  ]) {
    assert.ok(fs.existsSync(path.join(dir, file)), file);
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(`${baseUrl}/${file}`, { method });
      assert.equal(response.status, 404, `${method} /${file}`);
    }
  }
});

test('the home page and scripts still serve their original contents', async () => {
  for (const file of ['', ...assets]) {
    const response = await fetch(`${baseUrl}/${file}`);
    assert.equal(response.status, 200, file);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(await response.text(), fs.readFileSync(path.join(dir, file || 'index.html'), 'utf8'));
  }
});

test('the visited stations API still requires authentication', async () => {
  const response = await fetch(baseUrl + '/api/visited');
  assert.equal(response.status, 401);
});
