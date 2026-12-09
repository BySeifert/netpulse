import fs from 'node:fs';
import path from 'node:path';
import type {
  AuditConfigCategory,
  AuditConfigItem,
  AuditExperiment,
  ExperimentStatus,
  SpeedtestRecord,
  WifiBand,
} from '../../../shared/types';

// Dynamically load Node's built-in node:sqlite (Node 22.13+ / Electron 35+ / Node 26)
interface SqliteStatement {
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

function openSqlite(dbPath: string): SqliteDatabase {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sqlite = require('node:sqlite') as { DatabaseSync: new (file: string) => SqliteDatabase };
  return new sqlite.DatabaseSync(dbPath);
}

export class NetPulseDatabase {
  private db: SqliteDatabase;
  public readonly dbPath: string;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'netpulse.db');
    this.db = openSqlite(this.dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS speedtests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_key TEXT UNIQUE,
        label TEXT NOT NULL,
        download_mbps REAL NOT NULL,
        upload_mbps REAL,
        latency_ms REAL,
        jitter_ms REAL,
        gateway_ping_ms REAL,
        bytes_transferred INTEGER NOT NULL DEFAULT 0,
        upload_bytes_transferred INTEGER,
        duration_seconds REAL,
        server_endpoint TEXT NOT NULL DEFAULT 'speed.cloudflare.com',
        ssid TEXT,
        band TEXT,
        channel INTEGER,
        channel_width_mhz INTEGER,
        signal_percent INTEGER,
        rssi_dbm INTEGER,
        rx_rate_mbps REAL,
        tx_rate_mbps REAL,
        wifi_standard TEXT,
        is_baseline INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'live',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_configs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_key TEXT UNIQUE,
        category TEXT NOT NULL,
        category_label TEXT NOT NULL,
        parameter TEXT NOT NULL,
        router_path TEXT NOT NULL DEFAULT '',
        backup_value TEXT NOT NULL,
        current_value TEXT NOT NULL,
        available_options TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_experiments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_key TEXT UNIQUE,
        title TEXT NOT NULL,
        parameter TEXT NOT NULL,
        router_path TEXT NOT NULL DEFAULT '',
        old_value TEXT NOT NULL,
        new_value TEXT NOT NULL,
        hypothesis TEXT NOT NULL DEFAULT '',
        outcome_summary TEXT NOT NULL DEFAULT '',
        technical_notes TEXT NOT NULL DEFAULT '',
        risk_level TEXT NOT NULL DEFAULT 'low',
        status TEXT NOT NULL DEFAULT 'planned',
        before_mbps REAL,
        after_mbps REAL,
        rollback_steps TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO app_meta (key, value) VALUES ('ui_mode', 'normal');
    `);

    this.ensureSpeedtestColumns();
  }

  private ensureSpeedtestColumns(): void {
    const columns = this.db.prepare('PRAGMA table_info(speedtests)').all();
    const names = new Set(columns.map((c) => String(c.name)));
    if (!names.has('upload_mbps')) {
      this.db.exec('ALTER TABLE speedtests ADD COLUMN upload_mbps REAL');
    }
    if (!names.has('upload_bytes_transferred')) {
      this.db.exec('ALTER TABLE speedtests ADD COLUMN upload_bytes_transferred INTEGER');
    }
  }

  // ---- Meta ----
  public getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
    return row ? String(row.value) : null;
  }

  public setMeta(key: string, value: string): void {
    this.db
      .prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  // ---- Speedtests ----
  private mapSpeedtest(row: Record<string, unknown>): SpeedtestRecord {
    return {
      id: Number(row.id),
      label: String(row.label),
      downloadMbps: Number(row.download_mbps),
      uploadMbps:
        row.upload_mbps === null || row.upload_mbps === undefined ? null : Number(row.upload_mbps),
      latencyMs: row.latency_ms === null ? null : Number(row.latency_ms),
      jitterMs: row.jitter_ms === null ? null : Number(row.jitter_ms),
      gatewayPingMs: row.gateway_ping_ms === null ? null : Number(row.gateway_ping_ms),
      bytesTransferred: Number(row.bytes_transferred),
      uploadBytesTransferred:
        row.upload_bytes_transferred === null || row.upload_bytes_transferred === undefined
          ? null
          : Number(row.upload_bytes_transferred),
      durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
      serverEndpoint: String(row.server_endpoint),
      ssid: row.ssid === null ? null : String(row.ssid),
      band: row.band === null ? null : String(row.band),
      channel: row.channel === null ? null : Number(row.channel),
      channelWidthMhz: row.channel_width_mhz === null ? null : Number(row.channel_width_mhz),
      signalPercent: row.signal_percent === null ? null : Number(row.signal_percent),
      rssiDbm: row.rssi_dbm === null ? null : Number(row.rssi_dbm),
      rxRateMbps: row.rx_rate_mbps === null ? null : Number(row.rx_rate_mbps),
      txRateMbps: row.tx_rate_mbps === null ? null : Number(row.tx_rate_mbps),
      wifiStandard: row.wifi_standard === null ? null : String(row.wifi_standard),
      isBaseline: Number(row.is_baseline) === 1,
      source: row.source === 'imported-csv' ? 'imported-csv' : 'live',
      notes: String(row.notes ?? ''),
      createdAt: String(row.created_at),
    };
  }

  public listSpeedtests(): SpeedtestRecord[] {
    const rows = this.db.prepare('SELECT * FROM speedtests ORDER BY id ASC').all();
    return rows.map((r) => this.mapSpeedtest(r));
  }

  public getSpeedtest(id: number): SpeedtestRecord | null {
    const row = this.db.prepare('SELECT * FROM speedtests WHERE id = ?').get(id);
    return row ? this.mapSpeedtest(row) : null;
  }

  public insertSpeedtest(
    input: Omit<SpeedtestRecord, 'id'> & { sourceKey?: string | null },
  ): SpeedtestRecord {
    if (input.isBaseline) {
      this.db.prepare('UPDATE speedtests SET is_baseline = 0').run();
    }
    const stmt = this.db.prepare(`
      INSERT INTO speedtests (
        source_key, label, download_mbps, upload_mbps, latency_ms, jitter_ms, gateway_ping_ms,
        bytes_transferred, upload_bytes_transferred, duration_seconds, server_endpoint, ssid, band, channel,
        channel_width_mhz, signal_percent, rssi_dbm, rx_rate_mbps, tx_rate_mbps,
        wifi_standard, is_baseline, source, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const info = stmt.run(
      input.sourceKey ?? null,
      input.label,
      input.downloadMbps,
      input.uploadMbps ?? null,
      input.latencyMs,
      input.jitterMs,
      input.gatewayPingMs,
      input.bytesTransferred,
      input.uploadBytesTransferred ?? null,
      input.durationSeconds,
      input.serverEndpoint,
      input.ssid,
      input.band,
      input.channel,
      input.channelWidthMhz,
      input.signalPercent,
      input.rssiDbm,
      input.rxRateMbps,
      input.txRateMbps,
      input.wifiStandard,
      input.isBaseline ? 1 : 0,
      input.source,
      input.notes,
      input.createdAt,
    );
    return this.getSpeedtest(Number(info.lastInsertRowid))!;
  }

  public upsertImportedSpeedtest(
    sourceKey: string,
    input: Omit<SpeedtestRecord, 'id'>,
  ): boolean {
    const existing = this.db.prepare('SELECT id FROM speedtests WHERE source_key = ?').get(sourceKey);
    if (existing) return false;
    // Only auto-set baseline if no baseline exists yet
    const hasBaseline = this.db.prepare('SELECT id FROM speedtests WHERE is_baseline = 1 LIMIT 1').get();
    this.insertSpeedtest({
      ...input,
      isBaseline: !hasBaseline && input.isBaseline,
      sourceKey,
    });
    return true;
  }

  public updateSpeedtest(
    id: number,
    patch: { label?: string; notes?: string; isBaseline?: boolean },
  ): SpeedtestRecord | null {
    const existing = this.getSpeedtest(id);
    if (!existing) return null;

    if (patch.isBaseline) {
      this.db.prepare('UPDATE speedtests SET is_baseline = 0').run();
    }

    this.db
      .prepare('UPDATE speedtests SET label = ?, notes = ?, is_baseline = ? WHERE id = ?')
      .run(
        patch.label !== undefined ? patch.label : existing.label,
        patch.notes !== undefined ? patch.notes : existing.notes,
        patch.isBaseline !== undefined ? (patch.isBaseline ? 1 : 0) : existing.isBaseline ? 1 : 0,
        id,
      );

    return this.getSpeedtest(id);
  }

  public deleteSpeedtest(id: number): boolean {
    const info = this.db.prepare('DELETE FROM speedtests WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  // ---- Audit Configs ----
  private mapAuditConfig(row: Record<string, unknown>): AuditConfigItem {
    return {
      id: Number(row.id),
      category: String(row.category) as AuditConfigCategory,
      categoryLabel: String(row.category_label),
      parameter: String(row.parameter),
      routerPath: String(row.router_path),
      backupValue: String(row.backup_value),
      currentValue: String(row.current_value),
      availableOptions: String(row.available_options),
      notes: String(row.notes),
      updatedAt: String(row.updated_at),
    };
  }

  public listAuditConfigs(): AuditConfigItem[] {
    const rows = this.db.prepare('SELECT * FROM audit_configs ORDER BY id ASC').all();
    return rows.map((r) => this.mapAuditConfig(r));
  }

  public getKnownAuditChannelWidths(): Partial<Record<WifiBand, number>> {
    const configs = this.listAuditConfigs().filter((c) => c.category === 'channel-width');
    const result: Partial<Record<WifiBand, number>> = {};
    for (const c of configs) {
      const mhzMatch = c.currentValue.match(/(\d+)\s*MHz/i);
      const mhz = mhzMatch ? Number.parseInt(mhzMatch[1], 10) : null;
      if (!mhz) continue;
      if (/5\s*GHz/i.test(c.parameter)) result['5 GHz'] = mhz;
      else if (/2[,.]4\s*GHz/i.test(c.parameter)) result['2.4 GHz'] = mhz;
      else if (/6\s*GHz/i.test(c.parameter)) result['6 GHz'] = mhz;
    }
    return result;
  }

  public upsertImportedAuditConfig(
    sourceKey: string,
    item: Omit<AuditConfigItem, 'id'>,
  ): boolean {
    const existing = this.db.prepare('SELECT id FROM audit_configs WHERE source_key = ?').get(sourceKey);
    if (existing) return false;
    this.db
      .prepare(`
        INSERT INTO audit_configs (
          source_key, category, category_label, parameter, router_path,
          backup_value, current_value, available_options, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        sourceKey,
        item.category,
        item.categoryLabel,
        item.parameter,
        item.routerPath,
        item.backupValue,
        item.currentValue,
        item.availableOptions,
        item.notes,
        item.updatedAt,
      );
    return true;
  }

  public createAuditConfig(item: Omit<AuditConfigItem, 'id' | 'updatedAt'>): AuditConfigItem {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(`
        INSERT INTO audit_configs (
          category, category_label, parameter, router_path,
          backup_value, current_value, available_options, notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        item.category,
        item.categoryLabel,
        item.parameter,
        item.routerPath,
        item.backupValue,
        item.currentValue,
        item.availableOptions,
        item.notes,
        now,
      );
    const row = this.db.prepare('SELECT * FROM audit_configs WHERE id = ?').get(Number(info.lastInsertRowid))!;
    return this.mapAuditConfig(row);
  }

  public updateAuditConfig(
    id: number,
    patch: Partial<Pick<AuditConfigItem, 'currentValue' | 'backupValue' | 'routerPath' | 'notes'>>,
  ): AuditConfigItem | null {
    const row = this.db.prepare('SELECT * FROM audit_configs WHERE id = ?').get(id);
    if (!row) return null;
    const existing = this.mapAuditConfig(row);
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE audit_configs
        SET current_value = ?, backup_value = ?, router_path = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        patch.currentValue ?? existing.currentValue,
        patch.backupValue ?? existing.backupValue,
        patch.routerPath ?? existing.routerPath,
        patch.notes ?? existing.notes,
        now,
        id,
      );
    const updated = this.db.prepare('SELECT * FROM audit_configs WHERE id = ?').get(id)!;
    return this.mapAuditConfig(updated);
  }

  // ---- Audit Experiments ----
  private mapExperiment(row: Record<string, unknown>): AuditExperiment {
    return {
      id: Number(row.id),
      title: String(row.title),
      parameter: String(row.parameter),
      routerPath: String(row.router_path),
      oldValue: String(row.old_value),
      newValue: String(row.new_value),
      hypothesis: String(row.hypothesis),
      outcomeSummary: String(row.outcome_summary),
      technicalNotes: String(row.technical_notes),
      riskLevel: (row.risk_level as AuditExperiment['riskLevel']) || 'low',
      status: (row.status as ExperimentStatus) || 'planned',
      beforeMbps: row.before_mbps === null ? null : Number(row.before_mbps),
      afterMbps: row.after_mbps === null ? null : Number(row.after_mbps),
      rollbackSteps: String(row.rollback_steps),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  public listExperiments(): AuditExperiment[] {
    const rows = this.db.prepare('SELECT * FROM audit_experiments ORDER BY id DESC').all();
    return rows.map((r) => this.mapExperiment(r));
  }

  public upsertImportedExperiment(
    sourceKey: string,
    exp: Omit<AuditExperiment, 'id'>,
  ): boolean {
    const existing = this.db.prepare('SELECT id FROM audit_experiments WHERE source_key = ?').get(sourceKey);
    if (existing) return false;
    this.db
      .prepare(`
        INSERT INTO audit_experiments (
          source_key, title, parameter, router_path, old_value, new_value,
          hypothesis, outcome_summary, technical_notes, risk_level, status,
          before_mbps, after_mbps, rollback_steps, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        sourceKey,
        exp.title,
        exp.parameter,
        exp.routerPath,
        exp.oldValue,
        exp.newValue,
        exp.hypothesis,
        exp.outcomeSummary,
        exp.technicalNotes,
        exp.riskLevel,
        exp.status,
        exp.beforeMbps,
        exp.afterMbps,
        exp.rollbackSteps,
        exp.createdAt,
        exp.updatedAt,
      );
    return true;
  }

  public createExperiment(
    exp: Omit<AuditExperiment, 'id' | 'createdAt' | 'updatedAt'>,
  ): AuditExperiment {
    const now = new Date().toISOString();
    const info = this.db
      .prepare(`
        INSERT INTO audit_experiments (
          title, parameter, router_path, old_value, new_value,
          hypothesis, outcome_summary, technical_notes, risk_level, status,
          before_mbps, after_mbps, rollback_steps, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        exp.title,
        exp.parameter,
        exp.routerPath,
        exp.oldValue,
        exp.newValue,
        exp.hypothesis,
        exp.outcomeSummary,
        exp.technicalNotes,
        exp.riskLevel,
        exp.status,
        exp.beforeMbps,
        exp.afterMbps,
        exp.rollbackSteps,
        now,
        now,
      );
    const row = this.db.prepare('SELECT * FROM audit_experiments WHERE id = ?').get(Number(info.lastInsertRowid))!;
    return this.mapExperiment(row);
  }

  public updateExperiment(
    id: number,
    patch: Partial<Omit<AuditExperiment, 'id' | 'createdAt'>>,
  ): AuditExperiment | null {
    const row = this.db.prepare('SELECT * FROM audit_experiments WHERE id = ?').get(id);
    if (!row) return null;
    const existing = this.mapExperiment(row);
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE audit_experiments
        SET title = ?, parameter = ?, router_path = ?, old_value = ?, new_value = ?,
            hypothesis = ?, outcome_summary = ?, technical_notes = ?, risk_level = ?,
            status = ?, before_mbps = ?, after_mbps = ?, rollback_steps = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        patch.title ?? existing.title,
        patch.parameter ?? existing.parameter,
        patch.routerPath ?? existing.routerPath,
        patch.oldValue ?? existing.oldValue,
        patch.newValue ?? existing.newValue,
        patch.hypothesis ?? existing.hypothesis,
        patch.outcomeSummary ?? existing.outcomeSummary,
        patch.technicalNotes ?? existing.technicalNotes,
        patch.riskLevel ?? existing.riskLevel,
        patch.status ?? existing.status,
        patch.beforeMbps !== undefined ? patch.beforeMbps : existing.beforeMbps,
        patch.afterMbps !== undefined ? patch.afterMbps : existing.afterMbps,
        patch.rollbackSteps ?? existing.rollbackSteps,
        now,
        id,
      );
    const updated = this.db.prepare('SELECT * FROM audit_experiments WHERE id = ?').get(id)!;
    return this.mapExperiment(updated);
  }

  public deleteExperiment(id: number): boolean {
    const info = this.db.prepare('DELETE FROM audit_experiments WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  public close(): void {
    this.db.close();
  }
}
