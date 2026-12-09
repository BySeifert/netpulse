import { contextBridge, ipcRenderer } from 'electron';

export interface NetPulseDesktopBridge {
  isDesktop: boolean;
  platform: string;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
  setTitleBarTheme: (theme: 'dark' | 'light') => void;
  onTrayAction: (callback: (action: string) => void) => () => void;
}

const bridge: NetPulseDesktopBridge = {
  isDesktop: true,
  platform: process.platform,
  openExternal: (url: string) => ipcRenderer.invoke('netpulse:open-external', url),
  setTitleBarTheme: (theme: 'dark' | 'light') => {
    ipcRenderer.send('netpulse:set-titlebar-theme', theme);
  },
  onTrayAction: (callback: (action: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string) => {
      callback(action);
    };
    ipcRenderer.on('netpulse:tray-action', listener);
    return () => {
      ipcRenderer.removeListener('netpulse:tray-action', listener);
    };
  },
};

contextBridge.exposeInMainWorld('netpulseDesktop', bridge);
