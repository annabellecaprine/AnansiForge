/**
 * db.js - IndexedDB wrapper for Anansi Forge.
 * 
 * Database: "anansi-forge" v16
 * Stores:
 *   - "vault_components" (keyPath: "id")
 *   - "projects" (keyPath: "id")
 *   - "chat_history" (keyPath: "projectId")
 */

(() => {
  const DB_NAME = 'anansi-forge';
  const DB_VERSION = 19;

  // --- Overhaul go-live baseline (1.8) ---
  // Bradley sets OVERHAUL_GO_LIVE_ISO to the ISO timestamp of the moment
  // the overhaul branch goes live in his Vault. Until it is set (null),
  // the migration-audit marker is dormant: no icon, no filter.
  // A record shows the "not yet updated" icon until it has been
  // individually saved AFTER this timestamp. Nothing batch-stamps it:
  // only an individual save (saveComponent) moves modifiedAt. Tracker-only
  // updates (pin, pipeline ticks, priority/role/universe assignment) do
  // NOT move modifiedAt — see updateVaultTracker's default below.
  const OVERHAUL_GO_LIVE_ISO = '2026-11-16T15:13:02Z';

  // True when this record has been individually saved since the overhaul
  // went live. Dormant (no cutoff set) counts as audited: nothing shows.
  function isOverhaulAudited(comp) {
    if (!OVERHAUL_GO_LIVE_ISO) return true;
    const m = comp?.modifiedAt ? new Date(comp.modifiedAt).getTime() : NaN;
    const cut = new Date(OVERHAUL_GO_LIVE_ISO).getTime();
    return !isNaN(m) && !isNaN(cut) && m >= cut;
  }

  let dbInstance = null;

  // UUID generator
  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  let vaultDirtySinceBackup = false;

  function markVaultDirty() {
    vaultDirtySinceBackup = true;
  }

  function isVaultDirty() {
    return vaultDirtySinceBackup;
  }

  function clearVaultDirty() {
    vaultDirtySinceBackup = false;
  }

  function promisify(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function defaultTrackerPipeline(category) {
    if (category === 'story') {
      return { concept: false, notesReady: false, initialMessage: false, bio: false, otherMessages: false, testing: false, complete: false, published: false };
    }
    if (category === 'release') {
      return { staged: false, bio: false, scenario: false, initialMessage: false, personalityLocked: false, thumbnail: false, banner: false, tagsDone: false, initialTest: false, regressionTest: false, finalPolish: false, ready: false, released: false, hotfixNeeded: false };
    }
    // companion: same pipeline as character — a companion is a Vault
    // component with category 'companion', not a new record type.
    if (category === 'companion') {
      return { generated: false, goldenTemplate: false, test1: false, trimmed: false, test2: false, complete: false, published: false };
    }

    // character, scenario, bio, initial_message, organization, concept_stub
    return { generated: false, goldenTemplate: false, test1: false, trimmed: false, test2: false, complete: false, published: false };
  }

  function defaultTracker() {
    return {
      universe: '',
      project: '',
      role: '',         // 'Hero' | 'Villain' | 'AntiHero' | 'Support' | 'Other'
      faction: '',      // e.g. 'X-Men', 'Avengers', 'Sinister Six'
      priority: null,
      pipeline: defaultTrackerPipeline('character'),
      publishedDate: null,
      trackerTags: []
    };
  }

  async function runSchemaMigration(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction('vault_components', 'readwrite');
      const store = tx.objectStore('vault_components');

      store.openCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) {
          resolve();
          return;
        }

        const rec = cursor.value;
        let changed = false;

        // Migrate cluster → scenarios array
        if (rec.cluster !== undefined) {
          if (!rec.scenarios) {
            rec.scenarios = rec.cluster ? [rec.cluster] : [];
          }
          delete rec.cluster;
          changed = true;
        }
        if (rec.lineage === undefined) {
          rec.lineage = '';
          changed = true;
        }
        if (rec.isTemplate === undefined) {
          rec.isTemplate = false;
          changed = true;
        }
        // Migrate legacy setting/rules/lore categories to scenario
        if (rec.category === 'setting' || rec.category === 'rules' || rec.category === 'lore') {
          rec.category = 'scenario';
          changed = true;
        }
        // v6: inject tracker metadata field
        if (rec.tracker === undefined) {
          rec.tracker = defaultTracker();
          rec.tracker.pipeline = defaultTrackerPipeline(rec.category || 'character');
          changed = true;
        }

        if (changed) {
          cursor.update(rec);
        }
        cursor.continue();
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function initDB() {
    if (dbInstance) return dbInstance;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onblocked = (event) => {
        console.warn('Database upgrade is blocked by another tab or connection. Please close all other tabs of this application.');
        if (window.showAlertModal) {
          window.showAlertModal({
            title: '⚠️ Database Upgrade Blocked',
            message: 'Database upgrade is blocked by another tab of Anansi Forge.<br><br>Please close all other tabs of the app to allow the upgrade, then refresh this page.'
          });
        } else {
          alert('Database upgrade is blocked by another tab of Anansi Forge. Please close all other tabs of the app to allow the upgrade, then refresh this page.');
        }
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        const oldVersion = event.oldVersion;

        // 1. Vault Components Store
        if (!db.objectStoreNames.contains('vault_components')) {
          const store = db.createObjectStore('vault_components', { keyPath: 'id' });
          store.createIndex('name', 'name', { unique: false });
          store.createIndex('category', 'category', { unique: false });
          store.createIndex('lineage', 'lineage', { unique: false });
          store.createIndex('modifiedAt', 'modifiedAt', { unique: false });
        } else {
          const store = event.target.transaction.objectStore('vault_components');
          if (!store.indexNames.contains('lineage')) {
            store.createIndex('lineage', 'lineage', { unique: false });
          }
          if (store.indexNames.contains('cluster')) {
            store.deleteIndex('cluster');
          }
        }

        // 2. Projects Store
        if (!db.objectStoreNames.contains('projects')) {
          const store = db.createObjectStore('projects', { keyPath: 'id' });
          store.createIndex('name', 'name', { unique: false });
          store.createIndex('modifiedAt', 'modifiedAt', { unique: false });
        }

        // 3. Chat History Store
        if (!db.objectStoreNames.contains('chat_history')) {
          db.createObjectStore('chat_history', { keyPath: 'projectId' });
        }

        // 4. Cover Images Store
        if (!db.objectStoreNames.contains('covers')) {
          db.createObjectStore('covers', { keyPath: 'id' });
        }

        // 5. User Personas Store
        if (!db.objectStoreNames.contains('personas')) {
          db.createObjectStore('personas', { keyPath: 'id' });
        }

        // 6. Tracker Records Store (Stories, Releases, Concept Stubs)
        if (!db.objectStoreNames.contains('tracker_records')) {
          const trStore = db.createObjectStore('tracker_records', { keyPath: 'id' });
          trStore.createIndex('assetType', 'assetType', { unique: false });
          trStore.createIndex('name', 'name', { unique: false });
          trStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 7. Component Versions
        if (!db.objectStoreNames.contains('component_versions')) {
          const cvStore = db.createObjectStore('component_versions', { keyPath: 'id' });
          cvStore.createIndex('componentId', 'componentId', { unique: false });
          cvStore.createIndex('timestamp', 'timestamp', { unique: false });
        }

        // 8. Activity Log
        if (!db.objectStoreNames.contains('activity_log')) {
          const alStore = db.createObjectStore('activity_log', { keyPath: 'id' });
          alStore.createIndex('timestamp', 'timestamp', { unique: false });
          alStore.createIndex('targetType', 'targetType', { unique: false });
          alStore.createIndex('targetId', 'targetId', { unique: false });
        } else {
          // v11: add targetId index if missing
          const alStore = event.target.transaction.objectStore('activity_log');
          if (!alStore.indexNames.contains('targetId')) {
            alStore.createIndex('targetId', 'targetId', { unique: false });
          }
        }

        // 9. Snapshots
        if (!db.objectStoreNames.contains('snapshots')) {
          const snapStore = db.createObjectStore('snapshots', { keyPath: 'id' });
          snapStore.createIndex('date', 'date', { unique: true });
        }

        // 10. Auto Backups
        if (!db.objectStoreNames.contains('auto_backups')) {
          const backupStore = db.createObjectStore('auto_backups', { keyPath: 'id' });
          backupStore.createIndex('createdAt', 'createdAt', { unique: false });
        }

        // 12. Ensemble Runs Store (D3, Ensemble Hub rebuild)
        // Lightweight run records for Ensemble QA only. Never written onto
        // comp.delphi (single-component audit history stays untouched).
        if (!db.objectStoreNames.contains('ensemble_runs')) {
          const erStore = db.createObjectStore('ensemble_runs', { keyPath: 'id' });
          erStore.createIndex('timestamp', 'timestamp', { unique: false });
          erStore.createIndex('mode', 'mode', { unique: false });
          erStore.createIndex('baseProjectId', 'baseProjectId', { unique: false });
        }

        // 13. Bio Builder Records (v13) — editable draft state per project.
        // Text only: blocks, URLs, alt text, hex colors. No image data.
        if (!db.objectStoreNames.contains('bio_builder_records')) {
          const bbStore = db.createObjectStore('bio_builder_records', { keyPath: 'projectId' });
          bbStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 14. Bio Assistant Sessions (v14) — per-bot chat sessions.
        // Deliberately NOT in backups (spec v1.2 §2): the bio is the
        // durable artifact; the conversation is scaffolding.
        if (!db.objectStoreNames.contains('bio_assistant_sessions')) {
          const baStore = db.createObjectStore('bio_assistant_sessions', { keyPath: 'id' });
          baStore.createIndex('projectId', 'projectId', { unique: false });
          baStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 15. Bio Themes (v15) — creatable team/series identities for
        // Bio Builder: palette + signature block defaults. Small text
        // records; included in backups (unlike Assistant sessions).
        if (!db.objectStoreNames.contains('bio_themes')) {
          const btStore = db.createObjectStore('bio_themes', { keyPath: 'id' });
          btStore.createIndex('name', 'name', { unique: false });
          btStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 16. Cover References (v16) — Gallery cover references imported
        // from references.json, keyed by Forge coverId. Deliberately a
        // separate store from "covers": references are tiny text records,
        // embedded covers are base64 images, and purge deletes from
        // "covers" only after a reference here hash-verifies.
        if (!db.objectStoreNames.contains('cover_refs')) {
          db.createObjectStore('cover_refs', { keyPath: 'coverId' });
        }

        // 17. Identity Registry (v17) — Forge owns the registry, everyone
        // else borrows it. Canonical identity records keyed by slug;
        // representations/memberships link component IDs. Additive only:
        // duplicates untouched, no auto-merge ever.
        // v18: identities keyed by UUID (slug human-readable, may repeat
        // across exact-name duplicates until reviewed).
        if (!db.objectStoreNames.contains('identities')) {
          db.createObjectStore('identities', { keyPath: 'uuid' });
        }

        // 19. Project Receipts — proof of exports/freezes/tests without
        // duplicating exported bodies (lorebook payloads, later Bot cards
        // use their own snapshot rules). Receipts are evidence/canon.
        if (!db.objectStoreNames.contains('project_receipts')) {
          const receiptStore = db.createObjectStore('project_receipts', { keyPath: 'id' });
          receiptStore.createIndex('projectId', 'projectId', { unique: false });
          receiptStore.createIndex('kind', 'kind', { unique: false });
          receiptStore.createIndex('exportedAt', 'exportedAt', { unique: false });
        }

        // 11. Universes & Genres Store
        if (!db.objectStoreNames.contains('universes')) {
          const uniStore = db.createObjectStore('universes', { keyPath: 'id' });
          uniStore.createIndex('name', 'name', { unique: true });
          uniStore.createIndex('genre', 'genre', { unique: false });
          DEFAULT_UNIVERSES.forEach(u => uniStore.put(u));
        } else {
          // Seed any missing default universes WITHOUT overwriting
          // user-edited defaults: only put() when no record with that id
          // exists yet. The versionchange transaction stays alive while
          // these get requests are pending, so the follow-up put()s land
          // in the same upgrade.
          try {
            const uniTx = event.target.transaction.objectStore('universes');
            DEFAULT_UNIVERSES.forEach(u => {
              const getReq = uniTx.get(u.id);
              getReq.onsuccess = () => {
                if (getReq.result === undefined) uniTx.put(u);
              };
            });
          } catch (e) { }
        }
      };

      request.onsuccess = async (event) => {
        dbInstance = event.target.result;
        try {
          await runSchemaMigration(dbInstance);
          resolve(dbInstance);
        } catch (err) {
          console.error('Schema migration failed:', err);
          reject(err);
        }
      };

      request.onerror = () => reject(request.error);
    });
  }

  // --- Vault Component CRUD ---

  async function getAllComponents() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('vault_components', 'readonly');
    const store = tx.objectStore('vault_components');
    const index = store.index('modifiedAt');

    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev'); // Most recent first
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function getComponent(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('vault_components', 'readonly');
    const store = tx.objectStore('vault_components');
    return promisify(store.get(id));
  }

  async function saveComponent(comp) {
    const db = dbInstance || await initDB();
    const existing = comp.id ? await getComponent(comp.id) : null;
    const tx = db.transaction('vault_components', 'readwrite');
    const store = tx.objectStore('vault_components');

    const now = new Date().toISOString();
    const cat = comp.category || existing?.category || 'character';
    const tracker = { ...(existing?.tracker || { universe: '', project: '', priority: null, pipeline: defaultTrackerPipeline(cat), publishedDate: null, trackerTags: [] }), ...(comp.tracker || {}) };

    const record = {
      ...(existing || {}),
      ...comp,
      id: comp.id || generateId(),
      name: (comp.name || existing?.name || 'Unnamed Item').trim(),
      category: cat,
      lineage: (comp.lineage !== undefined ? comp.lineage : existing?.lineage || '').trim(),
      scenarios: Array.isArray(comp.scenarios) ? comp.scenarios : (existing?.scenarios || []),
      isTemplate: comp.isTemplate !== undefined ? (comp.isTemplate === true) : (existing?.isTemplate === true),
      content: comp.content !== undefined ? comp.content : (existing?.content || ''),
      tags: Array.isArray(comp.tags) ? comp.tags : (existing?.tags || []),
      tracker: tracker,
      createdAt: comp.createdAt || existing?.createdAt || now,
      modifiedAt: now
    };
    // Ensure old cluster key is not persisted
    delete record.cluster;

    await promisify(store.put(record));

    // Activity Log
    logActivity({
      action: existing ? 'edited' : 'created',
      targetType: 'component',
      targetId: record.id,
      targetName: record.name,
      details: record.category
    });

    // Version History — preserve prior state before edit AND record new state when content/name changes
    try {
      const priorVersions = await getComponentVersions(record.id);
      const latestVer = priorVersions[0] || null;
      if (existing) {
        const existingDiffersFromLatestVer = !latestVer || latestVer.content !== existing.content || latestVer.name !== existing.name;
        if (existingDiffersFromLatestVer && (existing.content || existing.name)) {
          await saveComponentVersion(record.id, {
            name: existing.name,
            content: existing.content,
            category: existing.category,
            tags: existing.tags,
            lorebookKeys: existing.lorebookKeys || [],
            tracker: existing.tracker,
            timestamp: existing.modifiedAt || existing.createdAt || new Date(Date.now() - 1000).toISOString()
          });
        }
      }
      const recordDiffers = !existing
        ? Boolean(record.content || record.name)
        : (existing.content !== record.content || existing.name !== record.name);
      if (recordDiffers) {
        await saveComponentVersion(record.id, {
          name: record.name,
          content: record.content,
          category: record.category,
          tags: record.tags,
            lorebookKeys: record.lorebookKeys || [],
          tracker: record.tracker,
          timestamp: now
        });
      }
    } catch (verErr) {
      console.warn('[ForgeDB] Version history save warning:', verErr);
    }

    return record;
  }

  async function deleteComponent(id) {
    const db = dbInstance || await initDB();
    const comp = await getComponent(id);
    const name = comp ? comp.name : 'Unknown';
    const tx = db.transaction('vault_components', 'readwrite');
    const store = tx.objectStore('vault_components');
    await promisify(store.delete(id));
    logActivity({ action: 'deleted', targetType: 'component', targetId: id, targetName: name });
  }

  // --- Project CRUD ---

  async function getAllProjects() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('projects', 'readonly');
    const store = tx.objectStore('projects');
    const index = store.index('modifiedAt');

    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev');
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function getProject(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('projects', 'readonly');
    const store = tx.objectStore('projects');
    return promisify(store.get(id));
  }

  async function saveProject(project) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const tx = db.transaction('projects', 'readwrite');
    const store = tx.objectStore('projects');
    const incoming = project || {};
    const id = incoming.id || generateId();
    const existing = incoming.id ? await promisify(store.get(id)) : null;
    const merge = window.AnansiProjectRecord?.mergeProjectRecord;
    if (!merge) throw new Error('Project record preservation helper is not loaded.');
    const record = merge(existing, incoming, { id });

    await promisify(store.put(record));
    return record;
  }

  // Patch only named fields on an existing Project. This is the safe path
  // for narrow updates (notes, rename, Delphi, Bio link) where a caller
  // holding an older full copy could otherwise overwrite newer work.
  async function updateProject(id, patch) {
    if (!id) throw new Error('updateProject requires a Project id.');
    markVaultDirty();
    const db = dbInstance || await initDB();
    const tx = db.transaction('projects', 'readwrite');
    const store = tx.objectStore('projects');
    const existing = await promisify(store.get(id));
    if (!existing) throw new Error(`Project not found: ${id}`);
    const merge = window.AnansiProjectRecord?.mergeProjectRecord;
    if (!merge) throw new Error('Project record preservation helper is not loaded.');
    const record = merge(existing, { ...(patch || {}), id }, { id });
    await promisify(store.put(record));
    return record;
  }

  async function deleteProject(id) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const storeNames = ['projects'];
    if (db.objectStoreNames.contains('bio_builder_records')) storeNames.push('bio_builder_records');
    if (db.objectStoreNames.contains('bio_assistant_sessions')) storeNames.push('bio_assistant_sessions');
    if (db.objectStoreNames.contains('project_receipts')) storeNames.push('project_receipts');
    const tx = db.transaction(storeNames, 'readwrite');
    tx.objectStore('projects').delete(id);
    if (storeNames.includes('bio_builder_records')) tx.objectStore('bio_builder_records').delete(id);
    if (storeNames.includes('bio_assistant_sessions')) {
      const idx = tx.objectStore('bio_assistant_sessions').index('projectId');
      const cursorReq = idx.openCursor(IDBKeyRange.only(id));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) { cursor.delete(); cursor.continue(); }
      };
    }
    if (storeNames.includes('project_receipts')) {
      const idx = tx.objectStore('project_receipts').index('projectId');
      const cursorReq = idx.openCursor(IDBKeyRange.only(id));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) { cursor.delete(); cursor.continue(); }
      };
    }
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // --- Project Receipts ---
  async function saveProjectReceipt(receipt) {
    if (!receipt || !receipt.projectId || !receipt.kind) throw new Error('Project receipt needs projectId and kind.');
    markVaultDirty();
    const db = dbInstance || await initDB();
    const now = new Date().toISOString();
    const toSave = { ...receipt, id: receipt.id || generateId(), createdAt: receipt.createdAt || now, updatedAt: now };
    const tx = db.transaction('project_receipts', 'readwrite');
    await promisify(tx.objectStore('project_receipts').put(toSave));
    return toSave;
  }

  async function getProjectReceipts(projectId, kind = null) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('project_receipts')) return [];
    const tx = db.transaction('project_receipts', 'readonly');
    const rows = projectId
      ? await promisify(tx.objectStore('project_receipts').index('projectId').getAll(projectId))
      : await promisify(tx.objectStore('project_receipts').getAll());
    return (rows || [])
      .filter(r => !kind || r.kind === kind)
      .sort((a, b) => String(b.exportedAt || b.createdAt || '').localeCompare(String(a.exportedAt || a.createdAt || '')));
  }

  async function getAllProjectReceipts() { return getProjectReceipts(null); }

  async function updateProjectReceipt(id, patch) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('project_receipts', 'readwrite');
    const store = tx.objectStore('project_receipts');
    const existing = await promisify(store.get(id));
    if (!existing) throw new Error(`Project receipt not found: ${id}`);
    const toSave = { ...existing, ...(patch || {}), id, updatedAt: new Date().toISOString() };
    await promisify(store.put(toSave));
    markVaultDirty();
    return toSave;
  }

  // --- Bio Builder Records ---
  // One record per project: { projectId, bioComponentId, recordVersion,
  // palette, blocks, lastExport, lastCopied, replacedSnapshot,
  // createdAt, updatedAt }. See js/bio_builder/bio_core.js.

  async function getBioBuilderRecord(projectId) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_builder_records')) return null;
    const tx = db.transaction('bio_builder_records', 'readonly');
    return (await promisify(tx.objectStore('bio_builder_records').get(projectId))) || null;
  }

  async function getAllBioBuilderRecords() {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_builder_records')) return [];
    const tx = db.transaction('bio_builder_records', 'readonly');
    return promisify(tx.objectStore('bio_builder_records').getAll());
  }

  async function saveBioBuilderRecord(record) {
    if (!record || !record.projectId) throw new Error('Bio builder record needs a projectId.');
    markVaultDirty();
    const db = dbInstance || await initDB();
    const existing = await getBioBuilderRecord(record.projectId);
    const now = new Date().toISOString();
    const toSave = {
      ...record,
      createdAt: record.createdAt || existing?.createdAt || now,
      updatedAt: now
    };
    const tx = db.transaction('bio_builder_records', 'readwrite');
    await promisify(tx.objectStore('bio_builder_records').put(toSave));
    return toSave;
  }

  async function deleteBioBuilderRecord(projectId) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_builder_records')) return;
    const tx = db.transaction('bio_builder_records', 'readwrite');
    return promisify(tx.objectStore('bio_builder_records').delete(projectId));
  }

  // --- Bio Themes ---
  // { id, name, version, builtin:false, palette, defaults,
  //   createdAt, updatedAt }. Built-in themes live in bio_core.js and
  // are never stored; only Bradley's saved themes land here.

  async function getAllBioThemes() {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_themes')) return [];
    const tx = db.transaction('bio_themes', 'readonly');
    const rows = await promisify(tx.objectStore('bio_themes').getAll());
    return (rows || []).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }

  async function saveBioTheme(theme) {
    if (!theme || !theme.name) throw new Error('Bio Theme needs a name.');
    markVaultDirty();
    const db = dbInstance || await initDB();
    const existing = theme.id ? await promisify(
      db.transaction('bio_themes', 'readonly').objectStore('bio_themes').get(theme.id)) : null;
    const now = new Date().toISOString();
    const toSave = {
      ...theme,
      id: theme.id || generateId(),
      builtin: false,
      createdAt: theme.createdAt || existing?.createdAt || now,
      updatedAt: now
    };
    const tx = db.transaction('bio_themes', 'readwrite');
    await promisify(tx.objectStore('bio_themes').put(toSave));
    return toSave;
  }

  async function deleteBioTheme(id) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_themes')) return;
    const tx = db.transaction('bio_themes', 'readwrite');
    return promisify(tx.objectStore('bio_themes').delete(id));
  }

  // --- Bio Assistant Sessions ---
  // { id, projectId, title, modelProfileId, messages, context, notes,
  //   createdAt, updatedAt }. Never exported in backups; saving a session
  // does not mark the vault dirty.

  async function getBioAssistantSessions(projectId) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_assistant_sessions')) return [];
    const tx = db.transaction('bio_assistant_sessions', 'readonly');
    const rows = await promisify(tx.objectStore('bio_assistant_sessions').index('projectId').getAll(projectId));
    return (rows || []).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  async function getBioAssistantSession(id) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_assistant_sessions')) return null;
    const tx = db.transaction('bio_assistant_sessions', 'readonly');
    return (await promisify(tx.objectStore('bio_assistant_sessions').get(id))) || null;
  }

  async function saveBioAssistantSession(session) {
    if (!session || !session.projectId) throw new Error('Bio assistant session needs a projectId.');
    const db = dbInstance || await initDB();
    const now = new Date().toISOString();
    const toSave = {
      ...session,
      id: session.id || generateId(),
      createdAt: session.createdAt || now,
      updatedAt: now
    };
    const tx = db.transaction('bio_assistant_sessions', 'readwrite');
    await promisify(tx.objectStore('bio_assistant_sessions').put(toSave));
    return toSave;
  }

  async function deleteBioAssistantSession(id) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('bio_assistant_sessions')) return;
    const tx = db.transaction('bio_assistant_sessions', 'readwrite');
    return promisify(tx.objectStore('bio_assistant_sessions').delete(id));
  }

  // --- Ensemble Run Records (D3, Ensemble Hub rebuild) ---
  // Lightweight, separate from single-component audits: an Ensemble run
  // record is never written onto comp.delphi, and reading/writing runs
  // never touches Batch or individual Delphi storage.

  async function saveEnsembleRun(run) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('ensemble_runs', 'readwrite');
    const store = tx.objectStore('ensemble_runs');

    const now = new Date().toISOString();
    const flags = Array.isArray(run.flags) ? run.flags : [];
    const byLens = {};
    flags.forEach(f => {
      const lens = String(f.lens || 'ensemble');
      byLens[lens] = (byLens[lens] || 0) + 1;
    });

    const record = {
      id: run.id || generateId(),
      runId: run.runId || null,
      ensembleName: run.ensembleName || 'Ensemble',
      mode: run.mode || 'assembled',
      setSource: run.setSource || 'piecemeal',
      baseProjectId: run.baseProjectId || null,
      storyId: run.storyId || null,
      componentIds: Array.isArray(run.componentIds) ? run.componentIds : [],
      extraIds: Array.isArray(run.extraIds) ? run.extraIds : [],
      timestamp: run.timestamp || now,
      model: run.model || 'unknown',
      provider: run.provider || 'unknown',
      coverage: run.coverage || null,
      gateChoice: run.gateChoice || null,
      flagCounts: {
        total: flags.length,
        critical: flags.filter(f => f.severity === 'critical').length,
        warning: flags.filter(f => f.severity !== 'critical').length,
        byLens
      },
      convergenceRiskCount: Array.isArray(run.convergenceRisks) ? run.convergenceRisks.length : 0,
      resolvedByContextCount: Array.isArray(run.resolvedByContext) ? run.resolvedByContext.length : 0,
      report: typeof run.report === 'string' ? run.report : ''
    };

    await promisify(store.put(record));
    return record;
  }

  async function getAllEnsembleRuns() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('ensemble_runs', 'readonly');
    const store = tx.objectStore('ensemble_runs');
    const index = store.index('timestamp');

    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev');
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function getEnsembleRun(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('ensemble_runs', 'readonly');
    const store = tx.objectStore('ensemble_runs');
    return promisify(store.get(id));
  }

  // --- Chat History Operations ---

  async function getChatHistory(projectId) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('chat_history', 'readonly');
    const store = tx.objectStore('chat_history');
    const record = await promisify(store.get(projectId));
    return record ? record.messages : [];
  }

  async function saveChatHistory(projectId, messages) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('chat_history', 'readwrite');
    const store = tx.objectStore('chat_history');
    return promisify(store.put({ projectId, messages }));
  }

  async function clearChatHistory(projectId) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('chat_history', 'readwrite');
    const store = tx.objectStore('chat_history');
    return promisify(store.delete(projectId));
  }

  // --- Cover Images ---

  async function getCover(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('covers', 'readonly');
    const store = tx.objectStore('covers');
    const record = await promisify(store.get(id));
    return record ? record.dataUrl : null;
  }

  async function saveCover(id, dataUrl) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('covers', 'readwrite');
    const store = tx.objectStore('covers');
    return promisify(store.put({ id, dataUrl }));
  }

  async function deleteCover(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('covers', 'readwrite');
    const store = tx.objectStore('covers');
    return promisify(store.delete(id));
  }

  async function getAllCovers() {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('covers')) return [];
    const tx = db.transaction('covers', 'readonly');
    return promisify(tx.objectStore('covers').getAll());
  }

  // --- Cover References (Gallery) ---
  // Stored apart from embedded covers; see js/cover_references.js for the
  // validation/matching/purge rules. Records are canonical reference
  // objects keyed by coverId.

  async function getCoverReference(coverId) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('cover_refs')) return null;
    const tx = db.transaction('cover_refs', 'readonly');
    return (await promisify(tx.objectStore('cover_refs').get(coverId))) || null;
  }

  async function getAllCoverReferences() {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('cover_refs')) return [];
    const tx = db.transaction('cover_refs', 'readonly');
    return promisify(tx.objectStore('cover_refs').getAll());
  }

  async function saveCoverReferences(references) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('cover_refs')) {
      throw new Error('cover_refs store is missing — close other Forge tabs and reload to finish the database upgrade.');
    }
    const records = (references || []).filter(r => r && typeof r.coverId === 'string' && r.coverId);
    await new Promise((resolve, reject) => {
      const tx = db.transaction('cover_refs', 'readwrite');
      const store = tx.objectStore('cover_refs');
      records.forEach(rec => store.put(rec));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    markVaultDirty();
    return records.length;
  }

  // Delete embedded covers for the given coverIds ONLY where a stored
  // reference with a Gallery target exists. Hash verification happens in
  // the caller immediately before (app.js via CoverReferences); this
  // re-check is defence in depth so no caller can purge an unreferenced
  // cover through this path. Returns { deleted, skipped }.
  async function purgeEmbeddedCovers(coverIds) {
    const db = dbInstance || await initDB();
    const refs = await getAllCoverReferences();
    const refById = new Map(refs.map(r => [r.coverId, r]));
    const deletable = [];
    const skipped = [];
    for (const id of coverIds || []) {
      const ref = refById.get(id);
      if (ref && (ref.galleryAssetId || ref.path) && ref.sha256) deletable.push(id);
      else skipped.push(id);
    }
    if (deletable.length) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('covers', 'readwrite');
        const store = tx.objectStore('covers');
        deletable.forEach(id => store.delete(id));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      markVaultDirty();
    }
    return { deleted: deletable, skipped };
  }

  // TRASH purge — deliberately separate from purgeEmbeddedCovers above.
  // No reference or hash requirement: these are covers Bradley judged
  // trash. Deletes the embedded cover AND any stored reference for the
  // same coverId in one transaction, so no dangling reference survives
  // pointing at a deleted cover. The typed PURGE TRASH confirm and the
  // full-backup gate live in the UI (app.js); this is the storage half.
  // Returns { deleted, referencesRemoved }.
  async function trashPurgeEmbeddedCovers(coverIds) {
    const db = dbInstance || await initDB();
    const ids = [...new Set((coverIds || []).filter(id => typeof id === 'string' && id))];
    if (!ids.length) return { deleted: [], referencesRemoved: [] };
    const refs = await getAllCoverReferences();
    const refIds = new Set(refs.map(r => r.coverId));
    const referencesRemoved = ids.filter(id => refIds.has(id));
    const stores = db.objectStoreNames.contains('cover_refs') ? ['covers', 'cover_refs'] : ['covers'];
    await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      const coverStore = tx.objectStore('covers');
      ids.forEach(id => coverStore.delete(id));
      if (stores.includes('cover_refs')) {
        const refStore = tx.objectStore('cover_refs');
        referencesRemoved.forEach(id => refStore.delete(id));
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    markVaultDirty();
    return { deleted: ids, referencesRemoved };
  }

  // Gallery reference -> legacy embedded cover -> none.
  // Returns the CoverReferences.resolveCover shape; falls back to the
  // embedded cover alone if the pure module failed to load.
  async function resolveCover(coverId) {
    const [reference, embedded] = await Promise.all([
      getCoverReference(coverId).catch(() => null),
      getCover(coverId).catch(() => null),
    ]);
    if (window.CoverReferences) return window.CoverReferences.resolveCover(reference, embedded);
    return embedded
      ? { kind: 'embedded', src: embedded, displaySrc: embedded, placeholder: false, reference, label: 'Embedded cover' }
      : { kind: 'none', src: null, displaySrc: null, placeholder: true, reference, label: 'No cover' };
  }

  // --- User Personas ---

  async function getAllPersonas() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('personas', 'readonly');
    const store = tx.objectStore('personas');
    return promisify(store.getAll());
  }

  async function getPersona(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('personas', 'readonly');
    const store = tx.objectStore('personas');
    return promisify(store.get(id));
  }

  async function savePersona(persona) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const tx = db.transaction('personas', 'readwrite');
    const store = tx.objectStore('personas');

    const record = {
      ...persona,
      id: persona.id || generateId(),
      name: (persona.name || 'Unnamed Persona').trim(),
      description: persona.description || ''
    };

    await promisify(store.put(record));
    return record;
  }

  async function deletePersona(id) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const tx = db.transaction('personas', 'readwrite');
    const store = tx.objectStore('personas');
    return promisify(store.delete(id));
  }

  // --- Tracker Records CRUD ---

  const VALID_STORY_STATUSES = new Set(['Active', 'Promoted', 'Archived']);
  const VALID_RELEASE_SOURCES = new Set(['story', 'existing_bot', 'legacy_import', 'manual', 'experiment']);
  const VALID_SERIES = new Set(['standard', 'workshop', 'experimental', 'event_bot']);

  /**
   * Normalizes a tracker record on read so legacy/uninitialized records never break UI state
   */
  function normalizeTrackerRecord(rec) {
    if (!rec) return rec;
    const aType = rec.assetType || 'concept_stub';

    // Normalize Story specific fields
    if (aType === 'story') {
      if (!rec.status || !VALID_STORY_STATUSES.has(rec.status)) {
        rec.status = 'Active';
      }
      if (!Array.isArray(rec.releaseIds)) {
        rec.releaseIds = rec.promotedToReleaseId ? [rec.promotedToReleaseId] : [];
      }
      if (!Array.isArray(rec.linkedVaultIds)) {
        rec.linkedVaultIds = [];
      }
    }

    // Normalize Release specific fields
    if (aType === 'release') {
      if (!rec.releaseSource || !VALID_RELEASE_SOURCES.has(rec.releaseSource)) {
        rec.releaseSource = rec.sourceStoryId ? 'story' : 'manual';
      }
      if (rec.sourceStoryId === undefined) {
        rec.sourceStoryId = null;
      }
      if (!rec.status || (rec.status !== 'Active' && rec.status !== 'Archived')) {
        rec.status = 'Active';
      }
      if (!rec.series || !VALID_SERIES.has(rec.series)) {
        rec.series = 'standard';
      }
    }

    // Common defaults
    if (!Array.isArray(rec.tags)) rec.tags = [];
    if (!Array.isArray(rec.linkedVaultIds)) rec.linkedVaultIds = [];
    if (!rec.notes) rec.notes = '';
    if (!rec.pipeline) rec.pipeline = defaultTrackerPipeline(aType);
    if (!Array.isArray(rec.lifecycleEvents)) rec.lifecycleEvents = [];

    // Concept stubs: Task is the current name for the old Project/Group
    // field. Keep both in sync for older records and exports. Origin is
    // deliberately coarse: Forge, Story, or Story: <title> today, with
    // room for Writer/Gallery/Composer when those stub pools arrive.
    if (aType === 'concept_stub') {
      rec.task = String(rec.task || rec.project || '').trim();
      rec.project = rec.task;
      const validOrigins = new Set(['forge', 'story', 'writer', 'gallery', 'composer']);
      rec.originKind = validOrigins.has(rec.originKind) ? rec.originKind : 'forge';
      rec.originLabel = String(rec.originLabel || '').trim() ||
        (rec.originKind === 'story' ? 'Story' : rec.originKind[0].toUpperCase() + rec.originKind.slice(1));
      rec.originStoryId = rec.originStoryId || null;
      rec.promotedAt = rec.promotedAt || null;
    }

    return rec;
  }

  async function getAllTrackerRecords() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('tracker_records', 'readonly');
    const store = tx.objectStore('tracker_records');
    const records = await promisify(store.getAll());
    return (records || []).map(normalizeTrackerRecord);
  }

  async function getTrackerRecord(id) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('tracker_records', 'readonly');
    const store = tx.objectStore('tracker_records');
    const record = await promisify(store.get(id));
    return normalizeTrackerRecord(record);
  }

  async function saveTrackerRecord(rec) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const now = new Date().toISOString();
    const aType = rec.assetType || 'concept_stub';

    // Save-time validation & default enforcement
    let status = rec.status;
    if (aType === 'story') {
      status = VALID_STORY_STATUSES.has(status) ? status : 'Active';
    } else if (aType === 'release') {
      status = (status === 'Active' || status === 'Archived') ? status : 'Active';
    }

    let releaseSource = rec.releaseSource;
    if (aType === 'release') {
      releaseSource = VALID_RELEASE_SOURCES.has(releaseSource) ? releaseSource : (rec.sourceStoryId ? 'story' : 'manual');
    }

    // Metrics history & delta tracking
    let previousMetrics = rec.previousMetrics || null;
    let metricsHistory = Array.isArray(rec.metricsHistory) ? [...rec.metricsHistory] : [];

    // Lifecycle event detection
    let lifecycleEvents = Array.isArray(rec.lifecycleEvents) ? [...rec.lifecycleEvents] : [];

    if (rec.id) {
      try {
        const existing = await getTrackerRecord(rec.id);
        if (existing && existing.metrics && rec.metrics) {
          const oldM = existing.metrics.messages || 0;
          const oldC = existing.metrics.uniqueChats || 0;
          const oldF = existing.metrics.favorites || 0;
          const newM = rec.metrics.messages || 0;
          const newC = rec.metrics.uniqueChats || 0;
          const newF = rec.metrics.favorites || 0;
          if (oldM !== newM || oldC !== newC || oldF !== newF) {
            // #24: record real history, not just one rolling step — push the
            // outgoing snapshot onto metricsHistory before overwriting.
            metricsHistory.push({
              messages: oldM,
              uniqueChats: oldC,
              favorites: oldF,
              updatedAt: existing.updatedAt || now
            });
            previousMetrics = {
              messages: oldM,
              uniqueChats: oldC,
              favorites: oldF,
              updatedAt: existing.updatedAt || now
            };
          }
        }

        // Auto-record lifecycle events on key transitions
        if (existing && aType === 'release') {
          const oldVis = existing.visibility || null;
          const newVis = rec.visibility || null;
          const oldStatus = existing.status || 'Active';
          const newStatus = status || 'Active';

          // Visibility transitions
          if (oldVis !== 'Private' && newVis === 'Private') {
            lifecycleEvents.push({ type: 'private_testing', label: 'Private Testing Started', icon: '🧪', timestamp: now });
          }
          if (oldVis === 'Private' && newVis && newVis !== 'Private') {
            lifecycleEvents.push({ type: 'private_testing_ended', label: 'Private Testing Ended', icon: '🔬', timestamp: now });
          }
          if (oldVis !== 'Pre-Release' && newVis === 'Pre-Release') {
            lifecycleEvents.push({ type: 'pre_release', label: 'Scheduled Pre-Release', icon: '⏰', timestamp: now });
          }
          if (oldVis !== 'Public' && newVis === 'Public') {
            lifecycleEvents.push({ type: 'public_release', label: 'Public Release', icon: '🚀', timestamp: now });
          }

          // Scheduled date set for the first time
          if (!existing.scheduledDate && rec.scheduledDate) {
            lifecycleEvents.push({ type: 'scheduled_release', label: 'Scheduled Release', icon: '📅', timestamp: now });
          }

          // Status transitions
          if (oldStatus !== 'Archived' && newStatus === 'Archived') {
            lifecycleEvents.push({ type: 'archived', label: 'Archived', icon: '📦', timestamp: now });
          }
          if (oldStatus === 'Archived' && newStatus === 'Active') {
            lifecycleEvents.push({ type: 'unarchived', label: 'Unarchived', icon: '📤', timestamp: now });
          }
        }
      } catch (e) {
        console.warn('Could not fetch existing record for metrics history:', e);
      }
    }

    // Open readwrite transaction synchronously right before put()
    const tx = db.transaction('tracker_records', 'readwrite');
    const store = tx.objectStore('tracker_records');

    const record = {
      ...rec,
      id: rec.id || generateId(),
      assetType: aType,
      name: (rec.name || 'Unnamed').trim(),
      universe: rec.universe || '',
      project: aType === 'concept_stub' ? String(rec.task || rec.project || '').trim() : (rec.project || ''),
      priority: rec.priority || null,
      tags: Array.isArray(rec.tags) ? rec.tags : [],
      notes: rec.notes || '',
      linkedVaultIds: Array.isArray(rec.linkedVaultIds) ? rec.linkedVaultIds : [],
      pipeline: rec.pipeline || defaultTrackerPipeline(aType),
      // story-specific
      status: status || 'Active',
      releaseIds: Array.isArray(rec.releaseIds) ? rec.releaseIds : (rec.promotedToReleaseId ? [rec.promotedToReleaseId] : []),
      // release-specific
      releaseSource: releaseSource || 'manual',
      series: (aType === 'release' && VALID_SERIES.has(rec.series)) ? rec.series : (aType === 'release' ? 'standard' : undefined),
      sourceStoryId: rec.sourceStoryId || null,
      iterationLabel: rec.iterationLabel || '',
      previousMetrics: previousMetrics,
      metricsHistory: metricsHistory,
      lifecycleEvents: lifecycleEvents,
      projectId: rec.projectId || null,
      visibility: rec.visibility || null,
      scheduledDate: rec.scheduledDate || null,
      metrics: rec.metrics || { messages: 0, uniqueChats: 0, favorites: 0 },
      // stub-specific
      intendedCategory: rec.intendedCategory || 'character',
      promotedToVaultId: rec.promotedToVaultId || null,
      promotedAt: rec.promotedAt || null,
      task: aType === 'concept_stub' ? String(rec.task || rec.project || '').trim() : (rec.task || ''),
      originKind: aType === 'concept_stub' ? (rec.originKind || 'forge') : (rec.originKind || null),
      originLabel: aType === 'concept_stub' ? (rec.originLabel || '') : (rec.originLabel || ''),
      originStoryId: aType === 'concept_stub' ? (rec.originStoryId || null) : (rec.originStoryId || null),
      createdAt: rec.createdAt || now,
      updatedAt: now
    };
    await promisify(store.put(record));
    return normalizeTrackerRecord(record);
  }

  async function deleteTrackerRecord(id) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const tx = db.transaction('tracker_records', 'readwrite');
    const store = tx.objectStore('tracker_records');
    return promisify(store.delete(id));
  }

  // NOTE: updateModifiedAt defaults to FALSE. This function only ever
  // patches tracker metadata (pin, pipeline, priority, role, universe) —
  // never content — so it must not move modifiedAt. modifiedAt is the
  // content-save date, and the migration-audit icon (1.8) reads it: a
  // tracker-only update clearing the "not yet updated" icon would defeat
  // the whole point. Only saveComponent (an individual save) moves it.
  async function updateVaultTracker(id, trackerPatch, updateModifiedAt = false) {
    const db = dbInstance || await initDB();
    const comp = await getComponent(id);
    if (!comp) throw new Error('Component not found: ' + id);
    comp.tracker = { ...(comp.tracker || defaultTracker()), ...trackerPatch };
    if (updateModifiedAt) {
      comp.modifiedAt = new Date().toISOString();
    }
    const tx = db.transaction('vault_components', 'readwrite');
    const store = tx.objectStore('vault_components');
    await promisify(store.put(comp));

    logActivity({
      action: 'tracker_updated',
      targetType: 'component',
      targetId: id,
      targetName: comp.name,
      details: Object.keys(trackerPatch).join(', ')
    });

    return comp;
  }

  // --- Universes & Genres Registry CRUD ---

  const DEFAULT_UNIVERSES = [
    // Comics
    { id: 'dc', name: 'DC', genre: 'Comics', color: '#2563eb', content: '' },
    { id: 'marvel', name: 'Marvel', genre: 'Comics', color: '#dc2626', content: '' },
    { id: 'hellboy', name: 'Hellboy', genre: 'Comics', color: '#b91c1c', content: '' },
    { id: 'invincible', name: 'Invincible', genre: 'Comics', color: '#f59e0b', content: '' },
    { id: 'oc', name: 'OC', genre: 'Comics', color: '#7c3aed', content: '' },
    { id: 'mixed', name: 'Mixed', genre: 'Comics', color: '#d97706', content: '' },
    // Sci-Fi & Space Opera
    { id: 'star_wars', name: 'Star Wars', genre: 'Sci-Fi & Space Opera', color: '#0284c7', content: '' },
    { id: 'star_trek', name: 'Star Trek', genre: 'Sci-Fi & Space Opera', color: '#0369a1', content: '' },
    { id: 'firefly', name: 'Firefly', genre: 'Sci-Fi & Space Opera', color: '#ea580c', content: '' },
    { id: 'stargate', name: 'Stargate', genre: 'Sci-Fi & Space Opera', color: '#0891b2', content: '' },
    { id: 'mass_effect', name: 'Mass Effect', genre: 'Sci-Fi & Space Opera', color: '#2563eb', content: '' },
    { id: 'babylon_5', name: 'Babylon 5', genre: 'Sci-Fi & Space Opera', color: '#4f46e5', content: '' },
    // Urban Fantasy
    { id: 'supernatural', name: 'Supernatural', genre: 'Urban Fantasy', color: '#78350f', content: '' },
    { id: 'buffy', name: 'Buffy', genre: 'Urban Fantasy', color: '#9333ea', content: '' },
    { id: 'angel', name: 'Angel', genre: 'Urban Fantasy', color: '#6b21a8', content: '' },
    { id: 'dresden_files', name: 'Dresden Files', genre: 'Urban Fantasy', color: '#1e293b', content: '' },
    { id: 'grimm', name: 'Grimm', genre: 'Urban Fantasy', color: '#15803d', content: '' },
    { id: 'constantine', name: 'Constantine', genre: 'Urban Fantasy', color: '#ca8a04', content: '' },
    { id: 'daniel_faust', name: 'Daniel Faust', genre: 'Urban Fantasy', color: '#881337', content: '' },
    // Fantasy
    { id: 'lotr', name: 'LotR', genre: 'Fantasy', color: '#15803d', content: '' },
    { id: 'dragon_age', name: 'Dragon Age', genre: 'Fantasy', color: '#991b1b', content: '' },
    { id: 'elder_scrolls', name: 'Elder Scrolls', genre: 'Fantasy', color: '#854d0e', content: '' },
    { id: 'dnd', name: 'D&D', genre: 'Fantasy', color: '#dc2626', content: '' },
    { id: 'witcher', name: 'Witcher', genre: 'Fantasy', color: '#374151', content: '' },
    // Adventure / Pulp
    { id: 'indiana_jones', name: 'Indiana Jones', genre: 'Adventure / Pulp', color: '#d97706', content: '' },
    { id: 'the_shadow', name: 'The Shadow', genre: 'Adventure / Pulp', color: '#111827', content: '' },
    { id: 'the_phantom', name: 'The Phantom', genre: 'Adventure / Pulp', color: '#7c3aed', content: '' },
    { id: 'doc_savage', name: 'Doc Savage', genre: 'Adventure / Pulp', color: '#ca8a04', content: '' },
    { id: 'zorro', name: 'Zorro', genre: 'Adventure / Pulp', color: '#991b1b', content: '' },
    { id: 'dick_tracy', name: 'Dick Tracy', genre: 'Adventure / Pulp', color: '#f59e0b', content: '' },
    { id: 'the_rocketeer', name: 'The Rocketeer', genre: 'Adventure / Pulp', color: '#b91c1c', content: '' },
    // Detective
    { id: 'sherlock', name: 'Sherlock', genre: 'Detective', color: '#475569', content: '' },
    { id: 'lupin', name: 'Lupin', genre: 'Detective', color: '#c026d3', content: '' },
    { id: 'columbo', name: 'Columbo', genre: 'Detective', color: '#854d0e', content: '' },
    // General
    { id: 'other', name: 'Other', genre: 'General', color: '#6b7280', content: '' }
  ];

  async function getAllUniverses() {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('universes')) {
      return DEFAULT_UNIVERSES;
    }
    const tx = db.transaction('universes', 'readonly');
    const store = tx.objectStore('universes');
    return new Promise((resolve) => {
      const req = store.getAll();
      req.onsuccess = () => {
        let list = req.result || [];
        if (list.length === 0) {
          resolve(DEFAULT_UNIVERSES);
        } else {
          resolve(list);
        }
      };
      req.onerror = () => resolve(DEFAULT_UNIVERSES);
    });
  }

  async function getUniverse(id) {
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('universes')) return null;
    const tx = db.transaction('universes', 'readonly');
    const store = tx.objectStore('universes');
    return promisify(store.get(id));
  }

  async function saveUniverse(uni) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('universes')) return null;
    const name = (uni.name || 'Universe').trim();
    const id = uni.id || name.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const record = {
      id,
      name,
      genre: (uni.genre || 'General').trim(),
      color: uni.color || '#6b7280',
      content: (uni.content !== undefined ? uni.content : '').trim(),
      isCustom: uni.isCustom !== undefined ? uni.isCustom : true,
      updatedAt: new Date().toISOString()
    };
    const tx = db.transaction('universes', 'readwrite');
    const store = tx.objectStore('universes');
    await promisify(store.put(record));
    return record;
  }

  async function deleteUniverse(id) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('universes')) return;
    const tx = db.transaction('universes', 'readwrite');
    const store = tx.objectStore('universes');
    return promisify(store.delete(id));
  }

  async function getUniverseColorMap() {
    const list = await getAllUniverses();
    const map = {};
    list.forEach(u => {
      if (u.name) map[u.name] = u.color || '#6b7280';
      if (u.id) map[u.id] = u.color || '#6b7280';
    });
    return map;
  }

  // --- Version History ---
  async function saveComponentVersion(componentId, snapshot) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('component_versions', 'readwrite');
    const store = tx.objectStore('component_versions');
    const record = { id: generateId(), componentId, ...snapshot, timestamp: snapshot.timestamp || new Date().toISOString() };
    await promisify(store.put(record));
    deleteOldVersions(componentId, 10);
  }

  async function getComponentVersions(componentId) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('component_versions', 'readonly');
    const store = tx.objectStore('component_versions');
    const index = store.index('componentId');
    const results = await new Promise((resolve, reject) => {
      const req = index.getAll(componentId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return results.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  async function deleteOldVersions(componentId, keepCount) {
    const versions = await getComponentVersions(componentId);
    if (versions.length <= keepCount) return;
    const db = dbInstance || await initDB();
    const toDelete = versions.slice(keepCount);
    const tx = db.transaction('component_versions', 'readwrite');
    const store = tx.objectStore('component_versions');
    for (const v of toDelete) {
      store.delete(v.id);
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  // --- Activity Logging ---
  async function logActivity(entry) {
    markVaultDirty();
    const db = dbInstance || await initDB();
    const tx = db.transaction('activity_log', 'readwrite');
    const store = tx.objectStore('activity_log');
    const record = { id: generateId(), ...entry, timestamp: new Date().toISOString() };
    await promisify(store.put(record));
    pruneActivityLog(500); // fire and forget
  }

  async function getRecentActivity(limit = 50) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('activity_log', 'readonly');
    const store = tx.objectStore('activity_log');
    const index = store.index('timestamp');
    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev');
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor && results.length < limit) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function getTargetActivity(targetId) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('activity_log', 'readonly');
    const store = tx.objectStore('activity_log');
    // Use the targetId index for an O(log n) lookup instead of a full table scan
    const index = store.index('targetId');
    return new Promise((resolve) => {
      const req = index.getAll(targetId);
      req.onsuccess = () => {
        const results = (req.result || []).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        resolve(results);
      };
      req.onerror = () => resolve([]);
    });
  }

  let lastPruneTime = 0;
  async function pruneActivityLog(keepCount = 500) {
    const now = Date.now();
    if (now - lastPruneTime < 30000) return; // Throttle to run at most once per 30 seconds
    lastPruneTime = now;

    try {
      const db = dbInstance || await initDB();
      const count = await new Promise((resolve, reject) => {
        const tx = db.transaction('activity_log', 'readonly');
        const req = tx.objectStore('activity_log').count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (count <= keepCount) return;

      const entries = await new Promise((resolve, reject) => {
        const tx = db.transaction('activity_log', 'readonly');
        const req = tx.objectStore('activity_log').index('timestamp').getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      entries.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      if (entries.length <= keepCount) return;

      const toDelete = entries.slice(keepCount);
      const txDelete = db.transaction('activity_log', 'readwrite');
      const storeDelete = txDelete.objectStore('activity_log');
      for (const entry of toDelete) {
        storeDelete.delete(entry.id);
      }
    } catch (e) {
      console.warn('Prune activity log skipped:', e);
    }
  }

  // --- Snapshots ---
  async function captureSnapshot() {
    const components = await getAllComponents();
    const records = await getAllTrackerRecords();

    let publishedVault = 0;
    const byCategory = {};
    const universes = {};

    components.forEach(c => {
      if (c.tracker && c.tracker.pipeline && c.tracker.pipeline.published) {
        publishedVault++;
      }
      const cat = c.category || 'character';
      if (!byCategory[cat]) byCategory[cat] = { total: 0, published: 0 };
      byCategory[cat].total++;
      if (c.tracker && c.tracker.pipeline && c.tracker.pipeline.published) {
        byCategory[cat].published++;
      }
      if (c.tracker && c.tracker.universe) {
        const u = c.tracker.universe;
        universes[u] = (universes[u] || 0) + 1;
      }
    });

    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;

    const releases = records.filter(r => r.assetType === 'release');
    const isReleased = (r) => {
      if (r.pipeline?.released || r.pipeline?.published) return true;
      if (r.scheduledDate && r.scheduledDate <= dateStr) return true;
      return false;
    };
    const publishedReleases = releases.filter(isReleased).length;

    const totalItems = components.length + releases.length;
    const publishedCount = publishedVault + publishedReleases;

    const db = dbInstance || await initDB();

    // Check if snapshot for today exists
    const txCheck = db.transaction('snapshots', 'readonly');
    const storeCheck = txCheck.objectStore('snapshots');
    const index = storeCheck.index('date');
    const existing = await new Promise((resolve, reject) => {
      const req = index.get(dateStr);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    const snapshot = {
      id: existing ? existing.id : generateId(),
      date: dateStr,
      totalItems,
      publishedCount,
      publishedVault,
      publishedReleases,
      totalVault: components.length,
      totalReleases: releases.length,
      byCategory,
      universes,
      timestamp: new Date().toISOString()
    };

    await saveSnapshot(snapshot);
    return snapshot;
  }

  async function getSnapshots(limit = 12) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('snapshots', 'readonly');
    const store = tx.objectStore('snapshots');
    const index = store.index('date');
    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev');
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor && results.length < limit) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function saveSnapshot(snapshot) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('snapshots', 'readwrite');
    const store = tx.objectStore('snapshots');
    return promisify(store.put(snapshot));
  }

  // --- Auto-Backup ---
  async function saveAutoBackup(bundleJSON) {
    const db = dbInstance || await initDB();
    const tx = db.transaction('auto_backups', 'readwrite');
    const store = tx.objectStore('auto_backups');
    const record = { id: generateId(), bundle: bundleJSON, createdAt: new Date().toISOString() };
    await promisify(store.put(record));

    await pruneAutoBackups(3);
    clearVaultDirty();
  }

  async function pruneAutoBackups(keepCount = 3) {
    try {
      const db = dbInstance || await initDB();
      const summaries = await getAutoBackupSummaries();
      if (summaries.length <= keepCount) return;

      const toDelete = summaries.slice(keepCount);
      const txDelete = db.transaction('auto_backups', 'readwrite');
      const storeDelete = txDelete.objectStore('auto_backups');
      for (const b of toDelete) {
        storeDelete.delete(b.id);
      }
      await new Promise((resolve, reject) => {
        txDelete.oncomplete = resolve;
        txDelete.onerror = () => reject(txDelete.error);
        txDelete.onabort = () => reject(new Error('Prune auto-backups transaction aborted'));
      });
      console.log(`[Auto-Backup] Pruned ${toDelete.length} old backups, kept latest ${keepCount}.`);
    } catch (e) {
      console.warn('[Auto-Backup] Prune error:', e);
    }
  }

  async function getAutoBackupSummaries() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('auto_backups', 'readonly');
    const store = tx.objectStore('auto_backups');
    const index = store.index('createdAt');
    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev'); // newest first
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          // A null-valued record (seen Dec 2026, likely from a restore)
          // must not kill the walk: throwing here leaves the promise
          // unsettled and pruning hangs silently.
          if (cursor.value) {
            // Read only ID and timestamp — avoids loading multi-megabyte bundle strings into RAM
            results.push({ id: cursor.value.id, createdAt: cursor.value.createdAt });
          }
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function getLatestAutoBackup() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('auto_backups', 'readonly');
    const store = tx.objectStore('auto_backups');
    const index = store.index('createdAt');
    return new Promise((resolve, reject) => {
      const cursorReq = index.openCursor(null, 'prev'); // newest first
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        resolve(cursor ? cursor.value : null);
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  async function getAllAutoBackups() {
    const db = dbInstance || await initDB();
    const tx = db.transaction('auto_backups', 'readonly');
    const store = tx.objectStore('auto_backups');
    const index = store.index('createdAt');
    return new Promise((resolve, reject) => {
      const results = [];
      const cursorReq = index.openCursor(null, 'prev');
      cursorReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  }

  // --- Duplicate Detection ---
  function normalizeForComparison(str) {
    if (!str) return '';
    return str.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  }

  function levenshteinDistance(a, b) {
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    const matrix = [];
    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1));
        }
      }
    }
    return matrix[b.length][a.length];
  }

  function findSimilarComponents(name, components, threshold = 0.8) {
    const normName = normalizeForComparison(name);
    if (!normName) return [];

    return components.filter(c => {
      const normC = normalizeForComparison(c.name);
      if (!normC) return false;
      const dist = levenshteinDistance(normName, normC);
      const maxLen = Math.max(normName.length, normC.length);
      const sim = 1 - (dist / maxLen);
      return sim >= threshold;
    });
  }

  // --- Vault Backup / Restore ---

  // options (slim by default, Bradley 2026-12-28):
  //   { includeCovers = false, includeActivityLog = true, versionCap = 3,
  //     includeHistorySidecar = true, slimCompiledCards = true,
  //     includeCompiledCardsSidecar = true }
  //   includeCovers: embedded covers (base64 images, presentation-only)
  //     are excluded unless the caller explicitly opts into a full export
  //     with includeCovers: true. Cover references always ride along.
  //   versionCap: max component_versions kept per component in the slim
  //     bundle (default 3; 0 = no cap / full). Versions beyond the cap
  //     and all orphan versions (deleted components) move to the history
  //     sidecar — moved, never deleted. The DB itself prunes to 10.
  //   slimCompiledCards: compiledCard bodies (derived) leave the bundle,
  //     replaced by {hash, assembledAt?, bytes, storage:'physical'}
  //     references; bodies export to the compiled-cards physical-storage
  //     sidecar, like cover images. Full export (slimCompiledCards:
  //     false) explicitly retains the bodies in the bundle.
  //   Non-exported stores are named disposable in the manifest/dialog:
  //     chat_history, snapshots, auto_backups, ensemble_runs,
  //     bio_assistant_sessions. Tracker metricSnapshots are classified
  //     evidence (rollup later; no tracker change in this slice).
  // exportVault() returns just the bundle (back-compat);
  // exportVaultPackage() also returns the sidecars for separate
  // downloads. Bundle keys are unchanged, so importVault() accepts slim
  // exports with no format bump.
  async function exportVaultPackage(options = {}) {
    const SE = (typeof window !== 'undefined' && window.SlimExport) || null;
    const normalized = SE ? SE.normalizeExportOptions(options) : {
      includeCovers: options.includeCovers === true,
      includeActivityLog: options.includeActivityLog !== false,
      versionCap: options.versionCap === undefined ? 3 : Math.max(0, parseInt(options.versionCap, 10) || 0),
      includeHistorySidecar: options.includeHistorySidecar !== false,
      slimCompiledCards: options.slimCompiledCards !== false,
      includeCompiledCardsSidecar: options.includeCompiledCardsSidecar !== false,
    };
    const {
      includeCovers = false,
      includeActivityLog,
      versionCap,
      includeHistorySidecar,
      slimCompiledCards,
      includeCompiledCardsSidecar,
    } = normalized;
    const exportedAt = new Date().toISOString();

    const components = await getAllComponents();
    let projects = await getAllProjects();
    const personas = await getAllPersonas();
    const trackerRecords = await getAllTrackerRecords();
    const bioBuilderRecords = await getAllBioBuilderRecords();
    const bioThemes = await getAllBioThemes();
    const coverReferences = await getAllCoverReferences();
    const projectReceipts = await getAllProjectReceipts();

    let component_versions = [];
    let activity_log = [];
    let covers = [];
    let universes = [];
    try {
      const db = dbInstance || await initDB();
      const wanted = ['component_versions', 'universes'];
      if (includeCovers) wanted.push('covers');
      if (includeActivityLog) wanted.push('activity_log');
      const storeNames = wanted.filter(s => db.objectStoreNames.contains(s));
      if (storeNames.length > 0) {
        const tx = db.transaction(storeNames, 'readonly');
        if (storeNames.includes('component_versions')) component_versions = await promisify(tx.objectStore('component_versions').getAll());
        if (storeNames.includes('activity_log')) activity_log = await promisify(tx.objectStore('activity_log').getAll());
        if (storeNames.includes('covers')) covers = await promisify(tx.objectStore('covers').getAll());
        if (storeNames.includes('universes')) universes = await promisify(tx.objectStore('universes').getAll());
      }
    } catch (e) {
      console.warn('Could not export versions/activity/covers/universes', e);
    }

    // Cap + orphan split: kept rides in the bundle, the rest is history
    // sidecar material. Without the pure module, fall back to the old
    // inline cap (sidecars then unavailable, bundle still slim).
    let historySidecar = null;
    let versionCounts = null;
    if (SE) {
      const split = SE.splitComponentVersions(
        component_versions, versionCap, components.map(c => c && c.id).filter(Boolean));
      component_versions = split.kept;
      versionCounts = split.counts;
      if (includeHistorySidecar && split.sidecar.length > 0) {
        historySidecar = await SE.buildHistorySidecar({
          versions: split.sidecar, counts: split.counts, versionCap, exportedAt,
        });
      }
    } else if (versionCap > 0 && component_versions.length > 0) {
      const byComp = new Map();
      for (const v of component_versions) {
        const cid = v.componentId || 'unknown';
        if (!byComp.has(cid)) byComp.set(cid, []);
        byComp.get(cid).push(v);
      }
      component_versions = [];
      for (const list of byComp.values()) {
        list.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
        component_versions.push(...list.slice(0, versionCap));
      }
    }

    // compiledCard bodies -> physical-storage sidecar; reference stays.
    let compiledCardsSidecar = null;
    let compiledCounts = null;
    if (SE && slimCompiledCards) {
      const stripped = await SE.stripCompiledCards(projects);
      projects = stripped.projects;
      compiledCounts = stripped.counts;
      if (includeCompiledCardsSidecar && stripped.entries.length > 0) {
        compiledCardsSidecar = await SE.buildCompiledCardsSidecar({
          entries: stripped.entries, exportedAt,
        });
      }
    } else if (SE) {
      compiledCounts = SE.summarizeCompiledCards(projects);
    }

    // Template shapes live in localStorage (Dashboard Builder saved shape
    // + builder draft), not IndexedDB. They are production state: travel
    // with every backup, slim and full. Invalid current shapes are
    // reported in the envelope warnings, never exported half-valid.
    let templateShapes = null;
    try {
      const TC = (typeof window !== 'undefined' && window.AnansiTemplateConversion) || null;
      if (TC && typeof localStorage !== 'undefined') {
        templateShapes = TC.buildTemplateShapesEnvelope({
          saved: localStorage.getItem(TC.SAVED_SHAPE_KEY),
          draft: localStorage.getItem(TC.DRAFT_SHAPE_KEY),
          exportedAt,
        });
      }
    } catch (e) { console.warn('Could not export template shapes', e); }

    const bundle = {
      _version: 3,
      _exportedAt: exportedAt,
      _exportOptions: normalized,
      _manifest: {
        product: 'AnansiForge',
        slim: SE ? SE.isSlimExport(normalized) : !includeCovers,
        sections: {
          components: components.length,
          projects: projects.length,
          personas: personas.length,
          trackerRecords: trackerRecords.length,
          bioBuilderRecords: bioBuilderRecords.length,
          bioThemes: bioThemes.length,
          component_versions: component_versions.length,
          activity_log: activity_log.length,
          covers: covers.length,
          coverReferences: coverReferences.length,
          projectReceipts: projectReceipts.length,
          universes: universes.length,
          templateShapes: templateShapes && templateShapes.saved ? 1 : 0,
        },
        versionHistory: versionCounts,
        compiledCards: compiledCounts,
        sidecars: {
          history: historySidecar ? { records: historySidecar.manifest.records, hash: historySidecar.manifest.hash } : null,
          compiledCards: compiledCardsSidecar ? { records: compiledCardsSidecar.manifest.records, hash: compiledCardsSidecar.manifest.hash } : null,
        },
        disposableStores: SE ? SE.DISPOSABLE_STORES.map(s => s.store)
          : ['chat_history', 'snapshots', 'auto_backups', 'ensemble_runs', 'bio_assistant_sessions'],
        classification: SE ? SE.STORE_CLASSIFICATION : undefined,
      },
      components,
      projects,
      personas,
      trackerRecords,
      bioBuilderRecords,
      bioThemes,
      component_versions,
      activity_log,
      covers,
      coverReferences,
      projectReceipts,
      universes,
      templateShapes
    };
    return { bundle, historySidecar, compiledCardsSidecar, options: normalized };
  }

  async function exportVault(options = {}) {
    const { bundle } = await exportVaultPackage(options);
    return bundle;
  }

  // Import a history sidecar (tolerant parse): upserts its
  // component_versions back into the store. Orphan versions restore as
  // orphans — archiving them was the point; nothing is dropped here.
  async function importHistorySidecar(input) {
    const SE = (typeof window !== 'undefined' && window.SlimExport) || null;
    if (!SE) throw new Error('Slim export module failed to load — reload Forge and try again.');
    const parsed = SE.parseHistorySidecar(input);
    if (!parsed.ok) throw new Error(parsed.errors.join(' ') || 'Unrecognised history sidecar.');
    const db = dbInstance || await initDB();
    if (!db.objectStoreNames.contains('component_versions')) {
      return { imported: 0, skipped: parsed.skipped + parsed.versions.length };
    }
    if (parsed.versions.length) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('component_versions', 'readwrite');
        const store = tx.objectStore('component_versions');
        parsed.versions.forEach(rec => store.put(rec));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    }
    markVaultDirty();
    return { imported: parsed.versions.length, skipped: parsed.skipped, manifest: parsed.manifest };
  }

  // Preview a compiled-cards sidecar against current projects: what the
  // stored card was vs what is on the project now. No writes.
  async function previewCompiledCardsSidecar(input) {
    const SE = (typeof window !== 'undefined' && window.SlimExport) || null;
    if (!SE) throw new Error('Slim export module failed to load — reload Forge and try again.');
    const parsed = SE.parseCompiledCardsSidecar(input);
    if (!parsed.ok) throw new Error(parsed.errors.join(' ') || 'Unrecognised compiled-cards sidecar.');
    const rows = [];
    for (const entry of parsed.entries) {
      const project = await getProject(entry.projectId);
      if (!project) {
        rows.push({ ...entry, compiledCard: undefined, status: 'missing-project', diff: null, diffText: 'Project not in this vault.' });
        continue;
      }
      const decision = SE.decideRepopulate({ storedCard: project.compiledCard, sidecarCard: entry.compiledCard });
      rows.push({
        projectId: entry.projectId,
        projectName: project.name || entry.projectName,
        hash: entry.hash,
        status: decision.action,
        reason: decision.reason,
        diff: decision.diff,
        diffText: decision.diff ? SE.diffSummaryText(decision.diff) : decision.reason,
      });
    }
    return { rows, skipped: parsed.skipped, manifest: parsed.manifest, entries: parsed.entries };
  }

  // Apply a compiled-cards sidecar. Reference-only / card-less projects
  // repopulate from physical storage. Projects whose current body
  // differs are only overwritten when decisions[projectId] === 'update'
  // (or decisions === 'update-all'); the default is keep.
  async function importCompiledCardsSidecar(input, decisions = {}) {
    const SE = (typeof window !== 'undefined' && window.SlimExport) || null;
    if (!SE) throw new Error('Slim export module failed to load — reload Forge and try again.');
    const parsed = SE.parseCompiledCardsSidecar(input);
    if (!parsed.ok) throw new Error(parsed.errors.join(' ') || 'Unrecognised compiled-cards sidecar.');
    let repopulated = 0;
    let updated = 0;
    let kept = 0;
    let identical = 0;
    let missingProject = 0;
    for (const entry of parsed.entries) {
      const project = await getProject(entry.projectId);
      if (!project) { missingProject++; continue; }
      const decision = SE.decideRepopulate({ storedCard: project.compiledCard, sidecarCard: entry.compiledCard });
      if (decision.action === 'identical') { identical++; continue; }
      if (decision.action === 'repopulate') {
        await saveProject(SE.applyCompiledCardDecision(project, entry.compiledCard, 'repopulate'));
        repopulated++;
        continue;
      }
      if (decision.action === 'offer-update') {
        const choice = decisions === 'update-all' ? 'update' : decisions[entry.projectId];
        if (choice === 'update') {
          await saveProject(SE.applyCompiledCardDecision(project, entry.compiledCard, 'update'));
          updated++;
        } else {
          kept++;
        }
        continue;
      }
      kept++;
    }
    if (repopulated || updated) markVaultDirty();
    return { repopulated, updated, kept, identical, missingProject, skipped: parsed.skipped };
  }

  // Estimated serialized size per export section, for the export options dialog.
  // Returns [{ key, label, items, bytes }]. Reads the stores but does not build
  // a bundle.
  async function getExportSectionSizes() {
    const enc = new TextEncoder();
    const sizeOf = (v) => enc.encode(JSON.stringify(v)).length;
    const out = [];
    const push = (key, label, value) => {
      out.push({
        key,
        label,
        items: Array.isArray(value) ? value.length : (value ? 1 : 0),
        bytes: sizeOf(value),
      });
    };
    push('components', 'Components', await getAllComponents());
    const allProjects = await getAllProjects();
    push('projects', 'Projects', allProjects);
    // Derived bodies inside projects, sized separately so the dialog can
    // show what slimming them to physical storage saves.
    const SE = (typeof window !== 'undefined' && window.SlimExport) || null;
    const cardBodies = allProjects
      .map(p => p && p.compiledCard)
      .filter(c => c && typeof c === 'object' && !(SE && SE.isCompiledCardReference(c)) && (c.data !== undefined || c.spec !== undefined));
    push('compiled_cards', 'Compiled cards (derived bodies)', cardBodies);
    push('personas', 'Personas', await getAllPersonas());
    push('trackerRecords', 'Tracker records', await getAllTrackerRecords());
    push('bioBuilderRecords', 'Bio builder records', await getAllBioBuilderRecords());
    push('bioThemes', 'Bio Themes', await getAllBioThemes());
    push('coverReferences', 'Cover references', await getAllCoverReferences());
    push('projectReceipts', 'Project receipts', await getAllProjectReceipts());
    push('universes', 'Universes', await getAllUniverses());
    try {
      const db = dbInstance || await initDB();
      const readStore = async (store) => {
        if (!db.objectStoreNames.contains(store)) return [];
        const tx = db.transaction(store, 'readonly');
        return await promisify(tx.objectStore(store).getAll());
      };
      push('component_versions', 'Component versions', await readStore('component_versions'));
      push('activity_log', 'Activity log', await readStore('activity_log'));
      push('covers', 'Covers', await readStore('covers'));
    } catch (e) {
      console.warn('Could not size versions/activity/covers', e);
    }
    return out;
  }

  // Max import payload: 50 MB of serialized JSON. Enforced here (covers all
  // callers) and again up front in app.js via File.size, so an oversized file
  // is rejected before JSON.parse.
  const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

  async function importVault(bundle) {
    if (!bundle || (bundle._version !== 1 && bundle._version !== 2 && bundle._version !== 3)) throw new Error('Unrecognised backup format.');
    // Size cap on the parsed payload (serialized-size approximation: UTF-16
    // length, close to byte size for typical ASCII-heavy backups).
    let payloadSize = 0;
    try {
      payloadSize = JSON.stringify(bundle).length;
    } catch (e) {
      throw new Error('Import payload could not be measured — refusing import.');
    }
    if (payloadSize > MAX_IMPORT_BYTES) {
      throw new Error(`Import payload exceeds the 50 MB limit (${(payloadSize / (1024 * 1024)).toFixed(1)} MB).`);
    }
    const db = dbInstance || await initDB();

    const stores = ['vault_components', 'projects', 'personas', 'tracker_records', 'component_versions', 'activity_log', 'covers', 'universes', 'bio_themes', 'project_receipts'];
    const keys = ['components', 'projects', 'personas', 'trackerRecords', 'component_versions', 'activity_log', 'covers', 'universes', 'bioThemes', 'projectReceipts'];

    let imported = 0;
    let skipped = 0;
    const skippedSections = [];

    for (let i = 0; i < stores.length; i++) {
      const storeName = stores[i];
      const section = bundle[keys[i]];
      // Non-array sections are skipped, not trusted: a string/object here
      // used to reach .filter() and throw a bare TypeError.
      if (section !== undefined && section !== null && !Array.isArray(section)) {
        console.warn('[importVault] Skipping non-array section:', keys[i]);
        skippedSections.push(keys[i]);
        continue;
      }
      const records = section || [];
      if (!records.length) continue;

      if (!db.objectStoreNames.contains(storeName)) continue;

      // Shape-check: id must be a non-empty string of reasonable shape
      // (all target stores use keyPath 'id', so a missing/bad id would
      // throw a DataError on put()); name/title, when present, must be
      // strings and must not contain angle brackets (basic HTML injection
      // guard — strengthened from the old /<[^>]+>/ tag test to any '<'
      // or '>', and extended to id).
      const safeRecords = records.filter(rec => {
        if (!rec || typeof rec !== 'object') return false;
        if (typeof rec.id !== 'string' || rec.id.trim().length === 0 || rec.id.length > 200) return false;
        if (/[<>"']/.test(rec.id) || /[\u0000-\u001F]/.test(rec.id)) return false;
        for (const field of ['name', 'title']) {
          const val = rec[field];
          if (val !== undefined && val !== null) {
            if (typeof val !== 'string') return false;
            if (/[<>]/.test(val)) {
              console.warn('[importVault] Skipping record with angle brackets in ' + field + ':', val);
              return false;
            }
          }
        }
        return true;
      });
      skipped += records.length - safeRecords.length;

      await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        safeRecords.forEach(rec => store.put(rec));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      imported += safeRecords.length;
    }
    // Bio builder records: keyed by projectId, upserted. A pre-feature
    // backup has no bioBuilderRecords section and must leave existing
    // records untouched. Records whose project does not exist (in the
    // bundle or already in the DB) are orphans: dropped and reported.
    let droppedOrphanBioRecords = 0;
    if (Array.isArray(bundle.bioBuilderRecords) && db.objectStoreNames.contains('bio_builder_records')) {
      const knownProjectIds = new Set((await getAllProjects()).map(p => p.id));
      const safe = [];
      for (const rec of bundle.bioBuilderRecords) {
        if (!rec || typeof rec !== 'object' || typeof rec.projectId !== 'string' || !rec.projectId) { skipped++; continue; }
        if (!knownProjectIds.has(rec.projectId)) { droppedOrphanBioRecords++; continue; }
        safe.push(rec);
      }
      if (safe.length) {
        await new Promise((resolve, reject) => {
          const tx = db.transaction('bio_builder_records', 'readwrite');
          const store = tx.objectStore('bio_builder_records');
          safe.forEach(rec => store.put(rec));
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        imported += safe.length;
      }
    }

    // Cover references: keyed by coverId, upserted. Validated through the
    // same normalizer as the references.json import when available, so a
    // hand-edited backup cannot smuggle in an unsafe path or bad hash.
    let importedCoverReferences = 0;
    if (Array.isArray(bundle.coverReferences) && db.objectStoreNames.contains('cover_refs')) {
      const safe = [];
      for (const rec of bundle.coverReferences) {
        if (window.CoverReferences) {
          const { reference, error } = window.CoverReferences.normalizeReference(rec);
          if (error || window.CoverReferences.isDanglingReference(reference)) { skipped++; continue; }
          safe.push(reference);
        } else if (rec && typeof rec.coverId === 'string' && rec.coverId && !/[<>"']/.test(rec.coverId)) {
          safe.push(rec);
        } else {
          skipped++;
        }
      }
      if (safe.length) {
        await new Promise((resolve, reject) => {
          const tx = db.transaction('cover_refs', 'readwrite');
          const store = tx.objectStore('cover_refs');
          safe.forEach(rec => store.put(rec));
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        imported += safe.length;
        importedCoverReferences = safe.length;
      }
    }

    // Tolerant embedded sidecars: a bundle that carries its history /
    // compiled-cards sidecars inline (hand-assembled package) imports
    // them too. Compiled cards only repopulate reference-only projects
    // here — overwriting a differing body stays a user decision in the
    // sidecar import dialog.
    let importedHistoryVersions = 0;
    let repopulatedCompiledCards = 0;
    const SE = (typeof window !== 'undefined' && window.SlimExport) || null;
    if (SE && (bundle.historySidecar || bundle.compiledCardsSidecar)) {
      try {
        if (bundle.historySidecar) {
          importedHistoryVersions = (await importHistorySidecar(bundle.historySidecar)).imported;
        }
        if (bundle.compiledCardsSidecar) {
          repopulatedCompiledCards = (await importCompiledCardsSidecar(bundle.compiledCardsSidecar)).repopulated;
        }
      } catch (e) {
        console.warn('[importVault] Embedded sidecar import failed', e);
      }
    }
    const compiledCardReferences = SE && Array.isArray(bundle.projects)
      ? SE.summarizeCompiledCards(bundle.projects).references : 0;

    // Template shapes: legacy backups have no envelope — leave current
    // shapes untouched and say so. Present shapes restore only after
    // strict validation; invalid halves are refused, current kept.
    let templateShapesResult = { present: false, saved: 'absent', draft: 'absent', errors: [] };
    try {
      const TC = (typeof window !== 'undefined' && window.AnansiTemplateConversion) || null;
      if (TC && typeof localStorage !== 'undefined') {
        const plan = TC.planTemplateShapesRestore(bundle.templateShapes);
        templateShapesResult = {
          present: plan.present, saved: plan.saved.action, draft: plan.draft.action,
          errors: [...plan.saved.errors, ...plan.draft.errors],
        };
        if (plan.saved.action === 'restore') {
          localStorage.setItem(TC.SAVED_SHAPE_KEY, JSON.stringify(plan.saved.state));
        }
        if (plan.draft.action === 'restore') {
          localStorage.setItem(TC.DRAFT_SHAPE_KEY, JSON.stringify(plan.draft.state));
        }
        if (plan.saved.action === 'invalid' || plan.draft.action === 'invalid') skipped++;
      } else if (bundle.templateShapes !== undefined && bundle.templateShapes !== null) {
        templateShapesResult = { present: true, saved: 'invalid', draft: 'invalid',
          errors: ['Template conversion module unavailable; shapes not restored.'] };
        skipped++;
      }
    } catch (e) {
      console.warn('[importVault] Template shapes restore failed', e);
      templateShapesResult = { present: true, saved: 'invalid', draft: 'invalid', errors: [e.message] };
      skipped++;
    }

    markVaultDirty();
    // NOTE: no atomic rollback across stores — a failure part-way leaves
    // earlier stores imported. Deliberately out of scope for this fix.
    return { imported, skipped, skippedSections, droppedOrphanBioRecords, importedCoverReferences, importedHistoryVersions, repopulatedCompiledCards, compiledCardReferences, templateShapes: templateShapesResult };
  }


  // --- Relationship Integrity Helpers ---

  async function linkReleaseToStory(storyId, releaseId) {
    if (!storyId || !releaseId) return;
    const story = await getTrackerRecord(storyId);
    const release = await getTrackerRecord(releaseId);
    if (!story || !release) return;

    const updatedReleaseIds = Array.from(new Set([...(story.releaseIds || []), releaseId]));
    await saveTrackerRecord({ ...story, status: 'Promoted', releaseIds: updatedReleaseIds });
    await saveTrackerRecord({ ...release, sourceStoryId: storyId, releaseSource: 'story' });
  }

  async function unlinkReleaseFromStory(storyId, releaseId) {
    if (!storyId || !releaseId) return;
    const story = await getTrackerRecord(storyId);
    const release = await getTrackerRecord(releaseId);

    if (story) {
      const updatedReleaseIds = (story.releaseIds || []).filter(id => id !== releaseId);
      await saveTrackerRecord({ ...story, releaseIds: updatedReleaseIds });
    }

    if (release && release.sourceStoryId === storyId) {
      await saveTrackerRecord({ ...release, sourceStoryId: null });
    }
  }

  async function reconcileStoryReleaseLinks(storyId) {
    const story = await getTrackerRecord(storyId);
    if (!story) return;
    const allRecords = await getAllTrackerRecords();
    const actualReleases = allRecords.filter(r => r.assetType === 'release' && r.sourceStoryId === storyId);
    const actualIds = actualReleases.map(r => r.id);
    await saveTrackerRecord({ ...story, releaseIds: actualIds });
  }

  // Expose APIs globally
  async function getAllIdentities() {
    const db = await initDB();
    if (!db.objectStoreNames.contains('identities')) return [];
    const tx = db.transaction('identities', 'readonly');
    return (await promisify(tx.objectStore('identities').getAll())) || [];
  }
  async function deleteIdentity(uuid) {
    const db = await initDB();
    const tx = db.transaction('identities', 'readwrite');
    await promisify(tx.objectStore('identities').delete(uuid));
  }
  async function saveIdentity(identity) {
    const db = await initDB();
    const tx = db.transaction('identities', 'readwrite');
    await promisify(tx.objectStore('identities').put(identity));
    return identity;
  }

  window.ForgeDB = {
    getAllIdentities,
    saveIdentity,
    deleteIdentity,
    generateId,
    initDB,
    getAllComponents,
    getComponent,
    saveComponent,
    deleteComponent,
    getAllProjects,
    getProject,
    saveProject,
    updateProject,
    deleteProject,
    saveProjectReceipt,
    getProjectReceipts,
    getAllProjectReceipts,
    updateProjectReceipt,
    getBioBuilderRecord,
    getAllBioBuilderRecords,
    saveBioBuilderRecord,
    deleteBioBuilderRecord,
    getAllBioThemes,
    saveBioTheme,
    deleteBioTheme,
    getBioAssistantSessions,
    getBioAssistantSession,
    saveBioAssistantSession,
    deleteBioAssistantSession,
    saveEnsembleRun,
    getAllEnsembleRuns,
    getEnsembleRun,
    getChatHistory,
    saveChatHistory,
    clearChatHistory,
    getCover,
    saveCover,
    deleteCover,
    getAllCovers,
    getCoverReference,
    getAllCoverReferences,
    saveCoverReferences,
    purgeEmbeddedCovers,
    trashPurgeEmbeddedCovers,
    resolveCover,
    getAllPersonas,
    getPersona,
    savePersona,
    deletePersona,
    getAllTrackerRecords,
    getTrackerRecord,
    saveTrackerRecord,
    deleteTrackerRecord,
    linkReleaseToStory,
    unlinkReleaseFromStory,
    reconcileStoryReleaseLinks,
    getAllUniverses,
    getUniverse,
    saveUniverse,
    deleteUniverse,
    getUniverseColorMap,
    DEFAULT_UNIVERSES,
    getOverhaulGoLive: () => OVERHAUL_GO_LIVE_ISO,
    isOverhaulAudited,
    updateVaultTracker,
    defaultTrackerPipeline,
    exportVault,
    exportVaultPackage,
    importHistorySidecar,
    previewCompiledCardsSidecar,
    importCompiledCardsSidecar,
    getExportSectionSizes,
    importVault,
    saveComponentVersion,
    getComponentVersions,
    deleteOldVersions,
    logActivity,
    getRecentActivity,
    getTargetActivity,
    pruneActivityLog,
    captureSnapshot,
    getSnapshots,
    saveSnapshot,
    saveAutoBackup,
    pruneAutoBackups,
    getAutoBackupSummaries,
    getLatestAutoBackup,
    getAllAutoBackups,
    isVaultDirty,
    markVaultDirty,
    clearVaultDirty,
    findSimilarComponents,
    levenshteinDistance
  };
})();
