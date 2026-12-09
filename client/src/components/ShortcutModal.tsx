import { X } from 'lucide-react';
import type { UiMode } from '../../../shared/types';

interface ShortcutModalProps {
  open: boolean;
  uiMode: UiMode;
  onClose: () => void;
}

export function ShortcutModal({ open, uiMode, onClose }: ShortcutModalProps) {
  if (!open) return null;

  const shortcuts = [
    { key: 'Ctrl+M', desc: 'Zwischen Normal- und Profi-Modus wechseln' },
    { key: '1', desc: uiMode === 'pro' ? 'Übersicht (Live-Telemetrie & Router)' : 'WLAN-Status (Startseite)' },
    { key: '2', desc: uiMode === 'pro' ? 'Speed & Verlauf (Speedtest-Bench)' : 'Speedtest & Messverlauf' },
    ...(uiMode === 'pro'
      ? [
          { key: '3', desc: 'Spektrum & Kanäle (BSSID-Scanner)' },
          { key: '4', desc: 'Audit & Rollback (Konfiguration & Experimente)' },
        ]
      : []),
    { key: 'S', desc: 'Zum Speedtest wechseln' },
    { key: 'O', desc: 'Router-Oberfläche im Standardbrowser öffnen' },
    { key: 'R', desc: 'Alle Systemdaten aktualisieren' },
    { key: 'T', desc: 'Zwischen Dark- und Light-Theme wechseln' },
    { key: '?', desc: 'Diese Tastaturübersicht ein-/ausblenden' },
    { key: 'Esc', desc: 'Dialog schließen' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-md p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between pb-3 mb-3 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Tastatur-Shortcuts
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Aktiver Modus: {uiMode === 'pro' ? 'Profi-Modus' : 'Normal-Modus'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-2">
          {shortcuts.map((s) => (
            <div key={s.key} className="flex items-center justify-between text-[12px] py-1">
              <span style={{ color: 'var(--text-secondary)' }}>{s.desc}</span>
              <span className="kbd text-[11px] px-2 py-0.5">{s.key}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
