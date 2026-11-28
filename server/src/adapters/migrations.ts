export function applyMigrations(sql: SqlStorage, migrations: readonly string[]): void {
  sql.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)");
  const applied = sql.exec<{ version: number }>("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations").one();
  if (applied.version > migrations.length) throw new Error("Database schema is newer than this implementation");
  for (let index = applied.version; index < migrations.length; index++) {
    sql.exec(migrations[index]);
    sql.exec("INSERT INTO schema_migrations (version) VALUES (?)", index + 1);
  }
}

export function migrate(storage: DurableObjectStorage, migrations: readonly string[]): void {
  storage.transactionSync(() => {
    applyMigrations(storage.sql, migrations);
  });
}
