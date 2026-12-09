import {
  Check,
  Copy,
  ExternalLink,
  FolderSync,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AuditConfigItem,
  AuditOverview,
  ExperimentStatus,
} from '../../../shared/types';
import { api } from '../api/client';

interface AuditViewProps {
  audit: AuditOverview | null;
  onReload: () => Promise<void>;
  onOpenRouter: () => void;
}

const STATUS_META: Record<ExperimentStatus, { label: string; color: string; bg: string }> = {
  planned: { label: 'Geplant', color: 'var(--text-secondary)', bg: 'var(--bg-elevated)' },
  active: { label: 'Im Test', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  adopted: { label: 'Übernommen', color: 'var(--emerald)', bg: 'var(--emerald-soft)' },
  rolled_back: { label: 'Zurückgerollt', color: 'var(--coral)', bg: 'var(--coral-soft)' },
};

export function AuditView({ audit, onReload, onOpenRouter }: AuditViewProps) {
  const [editingConfigId, setEditingConfigId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const [showNewExp, setShowNewExp] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [copiedParam, setCopiedParam] = useState<string | null>(null);

  const [newExp, setNewExp] = useState({
    title: '',
    parameter: '',
    routerPath: '',
    oldValue: '',
    newValue: '',
    hypothesis: '',
    riskLevel: 'low' as 'low' | 'medium' | 'high',
    rollbackSteps: '',
  });

  const handleSaveConfig = async (item: AuditConfigItem) => {
    await api.updateAuditConfig(item.id, { currentValue: editValue.trim() });
    setEditingConfigId(null);
    await onReload();
  };

  const handleRestoreConfig = async (item: AuditConfigItem) => {
    await api.updateAuditConfig(item.id, { currentValue: item.backupValue });
    await onReload();
  };

  const handleReimport = async () => {
    setSyncMessage('Prüfe ../wifi-fix...');
    try {
      const res = await api.reimportAuditData();
      if (!res.foundDir) {
        setSyncMessage('Ordner ../wifi-fix nicht gefunden.');
      } else {
        setSyncMessage(
          `Synchronisiert (${res.foundDir}): +${res.importedSpeedtests} Messungen, +${res.importedConfigs} Parameter, +${res.importedExperiments} Experimente`,
        );
      }
      await onReload();
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Import fehlgeschlagen.');
    }
  };

  const handleCreateExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExp.title || !newExp.parameter || !newExp.oldValue || !newExp.newValue) return;
    await api.createExperiment({
      ...newExp,
      outcomeSummary: '',
      technicalNotes: '',
      status: 'active',
      beforeMbps: null,
      afterMbps: null,
    });
    setNewExp({
      title: '',
      parameter: '',
      routerPath: '',
      oldValue: '',
      newValue: '',
      hypothesis: '',
      riskLevel: 'low',
      rollbackSteps: '',
    });
    setShowNewExp(false);
    await onReload();
  };

  const handleStatusChange = async (id: number, status: ExperimentStatus) => {
    await api.updateExperiment(id, { status });
    await onReload();
  };

  const handleDeleteExp = async (id: number) => {
    await api.deleteExperiment(id);
    await onReload();
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedParam(key);
    setTimeout(() => setCopiedParam(null), 1500);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Audit & Rollback-Manager
          </h1>
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Lückenlose Vorher-/Nachher-Dokumentation der Router-Parameter und Experimente für schnellen manuellen Rollback
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void handleReimport()} className="btn-secondary">
            <FolderSync size={13} />
            wifi-fix sync
          </button>
          <button type="button" onClick={() => setShowNewExp((v) => !v)} className="btn-primary">
            <Plus size={13} />
            Neues Experiment
          </button>
        </div>
      </div>

      {syncMessage && (
        <div
          className="px-3 py-2 rounded border text-[12px] flex items-center justify-between"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>{syncMessage}</span>
          <button type="button" onClick={() => setSyncMessage(null)} className="cursor-pointer">
            <X size={13} />
          </button>
        </div>
      )}

      {/* Router Audit Metadata Banner */}
      {audit && (
        <div className="panel p-3.5 grid grid-cols-2 lg:grid-cols-4 gap-3 text-[11.5px]">
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Auditiertes Modell</div>
            <div className="font-medium mt-0.5 truncate" style={{ color: 'var(--text-primary)' }}>
              {audit.routerSummary.model}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Firmware-Stand</div>
            <div
              className="font-mono-num mt-0.5 truncate"
              style={{ color: 'var(--text-primary)' }}
              title={audit.routerSummary.firmware}
            >
              {audit.routerSummary.firmware}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Audit-Zeitpunkt</div>
            <div className="font-mono-num mt-0.5" style={{ color: 'var(--text-primary)' }}>
              {audit.routerSummary.auditTimestamp}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Abweichungen vom Backup</div>
            <div className="font-mono-num mt-0.5" style={{ color: audit.modifiedCount > 0 ? 'var(--amber)' : 'var(--emerald)' }}>
              {audit.modifiedCount} Parameter geändert
            </div>
          </div>
        </div>
      )}

      {/* New Experiment Form */}
      {showNewExp && (
        <form onSubmit={handleCreateExperiment} className="panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Neues WLAN-Experiment dokumentieren
            </h2>
            <button type="button" onClick={() => setShowNewExp(false)} className="cursor-pointer" style={{ color: 'var(--text-muted)' }}>
              <X size={15} />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              placeholder="Titel (z. B. 5 GHz festen Kanal 100 setzen)"
              value={newExp.title}
              onChange={(e) => setNewExp({ ...newExp, title: e.target.value })}
              className="input-field"
            />
            <input
              required
              placeholder="Parameter (z. B. 5 GHz Funkkanal)"
              value={newExp.parameter}
              onChange={(e) => setNewExp({ ...newExp, parameter: e.target.value })}
              className="input-field"
            />
            <input
              placeholder="Menüpfad im Router (z. B. WLAN -> Einstellungen -> 5 GHz)"
              value={newExp.routerPath}
              onChange={(e) => setNewExp({ ...newExp, routerPath: e.target.value })}
              className="input-field font-mono-num"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Alter Wert (Backup)"
                value={newExp.oldValue}
                onChange={(e) => setNewExp({ ...newExp, oldValue: e.target.value })}
                className="input-field font-mono-num"
              />
              <input
                required
                placeholder="Neuer Wert (Ziel)"
                value={newExp.newValue}
                onChange={(e) => setNewExp({ ...newExp, newValue: e.target.value })}
                className="input-field font-mono-num"
              />
            </div>
            <input
              placeholder="Hypothese / Erwarteter Effekt"
              value={newExp.hypothesis}
              onChange={(e) => setNewExp({ ...newExp, hypothesis: e.target.value })}
              className="input-field md:col-span-2"
            />
            <input
              placeholder="Rollback-Schritte (optional — wird sonst automatisch aus Backup-Wert generiert)"
              value={newExp.rollbackSteps}
              onChange={(e) => setNewExp({ ...newExp, rollbackSteps: e.target.value })}
              className="input-field md:col-span-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewExp(false)} className="btn-secondary">
              Abbrechen
            </button>
            <button type="submit" className="btn-primary">
              Experiment anlegen
            </button>
          </div>
        </form>
      )}

      {/* Rollback Quick-Recovery Panel (only shown if modified parameters exist) */}
      {audit && audit.rollbackChecklist.length > 0 && (
        <div
          className="panel p-4 space-y-3"
          style={{ borderColor: 'rgba(245, 158, 11, 0.35)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--amber)' }}>
                Manueller Rollback-Leitfaden (&lt; 60 Sekunden)
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Falls ein Client nach Änderungen Probleme zeigt, stelle diese Werte im Router-Menü wieder her:
              </p>
            </div>
            <button type="button" onClick={onOpenRouter} className="btn-secondary">
              <ExternalLink size={12} />
              Router im Browser öffnen
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {audit.rollbackChecklist.map((item) => (
              <div
                key={item.parameter}
                className="panel-elevated p-3 flex items-center justify-between gap-2 text-[12px]"
              >
                <div className="min-w-0">
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {item.parameter}
                  </div>
                  <div className="font-mono-num text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                    {item.routerPath}
                  </div>
                  <div className="font-mono-num text-[11px] mt-1">
                    <span style={{ color: 'var(--text-muted)' }}>Aktiv: {item.currentValue}</span>
                    <span className="mx-1.5">→</span>
                    <strong style={{ color: 'var(--amber)' }}>Zurück auf: {item.restoreValue}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(item.parameter, item.restoreValue)}
                  className="p-1.5 rounded border cursor-pointer shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                  title="Backup-Wert kopieren"
                >
                  {copiedParam === item.parameter ? <Check size={13} style={{ color: 'var(--emerald)' }} /> : <Copy size={13} />}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Before/After Configuration Diff Matrix */}
      <div className="panel overflow-hidden">
        <div className="px-4 py-2.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Router-Konfigurationsmatrix (Backup vs. Aktiver Stand)
          </h2>
          <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {audit?.configs.length ?? 0} Parameter
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr
                className="border-b text-[10px] uppercase tracking-[0.06em]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-muted)',
                }}
              >
                <th className="py-2 px-3 font-semibold">Kategorie / Parameter</th>
                <th className="py-2 px-3 font-semibold">Backup (Vorher)</th>
                <th className="py-2 px-3 font-semibold">Aktiver Wert (Nachher)</th>
                <th className="py-2 px-3 font-semibold">Menüpfad</th>
                <th className="py-2 px-3 font-semibold text-right">Aktion</th>
              </tr>
            </thead>
            <tbody>
              {(audit?.configs ?? []).map((c) => {
                const changed = c.backupValue.trim() !== c.currentValue.trim();
                const isEditing = editingConfigId === c.id;
                return (
                  <tr
                    key={c.id}
                    className="border-b"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: changed ? 'rgba(245, 158, 11, 0.04)' : 'transparent',
                    }}
                  >
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                          {c.parameter}
                        </span>
                        {changed && (
                          <span
                            className="font-mono-num text-[9.5px] px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: 'var(--amber-soft)', color: 'var(--amber)' }}
                          >
                            GEÄNDERT
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                        {c.categoryLabel}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 font-mono-num text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {c.backupValue}
                    </td>

                    <td className="py-2.5 px-3 font-mono-num text-[11.5px]">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="input-field py-1 px-2 text-[11.5px] w-44 font-mono-num"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveConfig(c)}
                            className="p-1 rounded cursor-pointer"
                            style={{ backgroundColor: 'var(--emerald-soft)', color: 'var(--emerald)' }}
                          >
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingConfigId(null)}
                            className="p-1 rounded cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingConfigId(c.id);
                            setEditValue(c.currentValue);
                          }}
                          className="text-left cursor-pointer hover:underline"
                          style={{ color: changed ? 'var(--emerald)' : 'var(--text-primary)' }}
                          title="Klicken zum Bearbeiten"
                        >
                          {c.currentValue}
                        </button>
                      )}
                    </td>

                    <td className="py-2.5 px-3 font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {c.routerPath}
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {changed && (
                        <button
                          type="button"
                          onClick={() => void handleRestoreConfig(c)}
                          className="btn-secondary py-1 px-2 text-[11px]"
                          title="Im Protokoll als auf Backup zurückgesetzt markieren"
                        >
                          <RotateCcw size={11} />
                          Rollback
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Experiments Log */}
      <div className="space-y-3">
        <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          Experimente & Technische Auswertung ({audit?.experiments.length ?? 0})
        </h2>

        <div className="grid grid-cols-1 gap-3">
          {(audit?.experiments ?? []).map((exp) => {
            const st = STATUS_META[exp.status];
            const deltaPct =
              exp.beforeMbps && exp.afterMbps
                ? ((exp.afterMbps - exp.beforeMbps) / exp.beforeMbps) * 100
                : null;

            return (
              <div key={exp.id} className="panel p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="font-mono-num text-[10px] font-medium px-2 py-0.5 rounded"
                        style={{ backgroundColor: st.bg, color: st.color }}
                      >
                        {st.label}
                      </span>
                      <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {exp.title}
                      </h3>
                    </div>
                    <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {exp.routerPath || exp.parameter} ·{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>{exp.oldValue}</span>
                      {' → '}
                      <strong style={{ color: 'var(--text-primary)' }}>{exp.newValue}</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={exp.status}
                      onChange={(e) => void handleStatusChange(exp.id, e.target.value as ExperimentStatus)}
                      className="input-field py-1 px-2 text-[11px]"
                    >
                      <option value="planned">Geplant</option>
                      <option value="active">Im Test</option>
                      <option value="adopted">Übernommen</option>
                      <option value="rolled_back">Zurückgerollt</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleDeleteExp(exp.id)}
                      className="p-1.5 rounded border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                      title="Experiment löschen"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {(exp.beforeMbps !== null || exp.afterMbps !== null) && (
                  <div className="font-mono-num text-[11.5px] flex items-center gap-3">
                    <span style={{ color: 'var(--text-muted)' }}>
                      Vorher: <strong style={{ color: 'var(--text-primary)' }}>{exp.beforeMbps?.toFixed(2) ?? '—'} Mbit/s</strong>
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>→</span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Nachher: <strong style={{ color: 'var(--text-primary)' }}>{exp.afterMbps?.toFixed(2) ?? '—'} Mbit/s</strong>
                    </span>
                    {deltaPct !== null && (
                      <span
                        style={{
                          color: deltaPct >= -10 ? 'var(--emerald)' : deltaPct >= -30 ? 'var(--amber)' : 'var(--coral)',
                        }}
                      >
                        ({deltaPct >= 0 ? '+' : ''}
                        {deltaPct.toFixed(1)}%)
                      </span>
                    )}
                  </div>
                )}

                {exp.outcomeSummary && (
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                    {exp.outcomeSummary}
                  </p>
                )}

                {exp.technicalNotes && (
                  <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {exp.technicalNotes}
                  </p>
                )}

                {exp.rollbackSteps && (
                  <div
                    className="panel-elevated px-3 py-2 text-[11px] font-mono-num whitespace-pre-line"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <strong style={{ color: 'var(--text-muted)' }}>Rollback: </strong>
                    {exp.rollbackSteps}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
