import { loadConfig } from "../server/config.js";
import { Store, STORAGE_MIGRATION_VERSION } from "../server/storage/store.js";
const config = loadConfig();
const store = await Store.open(config.runtimeDir, config.database);
store.close();
console.log(`SQLite migration ${STORAGE_MIGRATION_VERSION} is ready.`);
