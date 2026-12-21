// Schéma SQL versionné de la base locale. Chaque migration est explicite et ne s'exécute qu'une fois ;
// l'ordre et le contenu des migrations déjà publiées ne changent jamais (on en ajoute de nouvelles).
// Aucune colonne ne contient de donnée de l'enfant en clair : tout contenu est une enveloppe chiffrée (base64).

export interface Migration {
  version: number;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS meta (
         key TEXT PRIMARY KEY NOT NULL,
         value TEXT NOT NULL
       )`,
      `CREATE TABLE IF NOT EXISTS children (
         id TEXT PRIMARY KEY NOT NULL,
         wrapped_carnet_key TEXT NOT NULL,
         wrapped_health_key TEXT NOT NULL,
         wrapped_memories_key TEXT NOT NULL,
         profile TEXT NOT NULL,
         updated_at TEXT NOT NULL
       )`,
      // data et wrapped_key passent à NULL à la destruction d'une entrée (crypto-shredding).
      `CREATE TABLE IF NOT EXISTS events (
         seq INTEGER PRIMARY KEY AUTOINCREMENT,
         id TEXT NOT NULL UNIQUE,
         child_id TEXT NOT NULL,
         section TEXT NOT NULL,
         data TEXT,
         wrapped_key TEXT
       )`,
      `CREATE INDEX IF NOT EXISTS idx_events_child ON events (child_id, seq)`,
      `CREATE TABLE IF NOT EXISTS media (
         id TEXT PRIMARY KEY NOT NULL,
         child_id TEXT NOT NULL,
         section TEXT NOT NULL,
         meta TEXT,
         wrapped_key TEXT
       )`,
    ],
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/** Migrations à appliquer à une base de version `current` (0 = base vide). Refuse une base plus récente. */
export function migrationsToRun(current: number, all: Migration[] = MIGRATIONS): Migration[] {
  const latest = all[all.length - 1].version;
  if (current > latest) {
    throw new Error(`La base est en version ${current}, plus récente que l'app (${latest}). Mettez l'app à jour.`);
  }
  return all.filter((m) => m.version > current).sort((a, b) => a.version - b.version);
}
