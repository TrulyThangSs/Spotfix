import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

class LocalStatement {
  constructor(database, sql, values = []) {
    this.statement = database.prepare(sql);
    this.database = database;
    this.sql = sql;
    this.values = values;
  }
  bind(...values) { return new LocalStatement(this.database, this.sql, values); }
  first(column) {
    const row = this.statement.get(...this.values);
    return column === undefined ? row ?? null : row?.[column] ?? null;
  }
  all() { return { success: true, results: this.statement.all(...this.values) }; }
  run() {
    const result = this.statement.run(...this.values);
    return { success: true, results: [], meta: { changes: result.changes, last_row_id: result.lastInsertRowid } };
  }
}

function runMigrations(database, migrations) {
  database.exec('CREATE TABLE IF NOT EXISTS local_migrations (tag TEXT PRIMARY KEY, digest TEXT NOT NULL)');
  const lookup = database.prepare('SELECT digest FROM local_migrations WHERE tag = ?');
  const record = database.prepare('INSERT INTO local_migrations (tag,digest) VALUES (?,?)');
  for (const {tag, sql} of migrations) {
    const digest = createHash('sha256').update(sql).digest('hex');
    const applied = lookup.get(tag);
    if (applied) {
      if (applied.digest !== digest) throw new Error('An applied migration has changed: ' + tag);
      continue;
    }
    database.exec('BEGIN IMMEDIATE');
    try { database.exec(sql); record.run(tag, digest); database.exec('COMMIT'); }
    catch (error) { database.exec('ROLLBACK'); throw error; }
  }
}

export async function localStorage(directory, migrationsDirectory) {
  await mkdir(directory, {recursive: true, mode: 0o700});
  const database = new DatabaseSync(join(directory, 'forum.sqlite'));
  database.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  const journal = JSON.parse(await readFile(join(migrationsDirectory, 'meta/_journal.json'), 'utf8'));
  const migrations = await Promise.all(journal.entries.map(async ({tag}) => ({
    tag, sql: await readFile(join(migrationsDirectory, tag + '.sql'), 'utf8')
  })));
  runMigrations(database, migrations);
  const DB = {
    prepare: sql => new LocalStatement(database, sql),
    batch(statements) {
      database.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(s => s.statement.columns().length ? s.all() : s.run());
        database.exec('COMMIT');
        return results;
      } catch (error) { database.exec('ROLLBACK'); throw error; }
    }
  };
  // R2 uses opaque object keys. Hash them so even unusual keys map to safe local paths.
  const objectPath = key => join(directory, 'photos', createHash('sha256').update(key).digest('hex'));
  const BUCKET = {
    async head(key) {
      try { return {size: (await stat(objectPath(key))).size}; }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    async get(key) {
      try {
        const bytes = await readFile(objectPath(key));
        const blob = new Blob([bytes], {type: 'image/jpeg'});
        return {size: blob.size, body: blob.stream(), arrayBuffer: () => blob.arrayBuffer(), blob: () => blob,
          httpMetadata: {contentType: blob.type}};
      } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    async put(key, contents) {
      const destination = objectPath(key);
      await mkdir(dirname(destination), {recursive: true, mode: 0o700});
      const temporary = destination + '.' + randomUUID();
      try {
        const bytes = contents instanceof Uint8Array ? contents : new Uint8Array(await new Response(contents).arrayBuffer());
        await writeFile(temporary, bytes, {mode: 0o600});
        await rename(temporary, destination);
      } finally { await rm(temporary, {force: true}); }
    },
    async delete(key) { await rm(objectPath(key), {force: true}); }
  };
  return {database, DB, BUCKET};
}
