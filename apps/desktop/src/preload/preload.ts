import { contextBridge, ipcRenderer, webUtils } from "electron";
import {
  SYSTEM_LANGUAGES,
  UPDATE_STATE,
  CHECK_UPDATE,
  SET_UPDATE_TRACK,
  RESTART_UPDATE,
  LIST_WSL,
  SWITCH_ENGINE,
  BOOTSTRAP,
  REVEAL_FOLDER,
  CHOOSE_FOLDER,
  CHOOSE_ATTACHED_FOLDERS,
  ACCEPT_PUBLICATION,
  ACCEPT_ASSET_UPLOAD,
  ASSET_CREATOR,
  API_KEY_SETTINGS,
  CONNECT_GAME,
  CONNECT_ELEVENLABS,
  SET_BADGE,
  SET_CAPTION_COLOR,
} from "../shared/channels.ts";

contextBridge.exposeInMainWorld("rofoundry", {
  systemLanguages: () => ipcRenderer.sendSync(SYSTEM_LANGUAGES),
  onUpdate: (receive: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => receive(state);
    ipcRenderer.on(UPDATE_STATE, listener);
    void ipcRenderer.invoke(UPDATE_STATE);
    return () => {
      ipcRenderer.off(UPDATE_STATE, listener);
    };
  },
  setUpdateTrack: (track: unknown) => ipcRenderer.invoke(SET_UPDATE_TRACK, track),
  checkUpdate: () => ipcRenderer.invoke(CHECK_UPDATE),
  restartUpdate: () => ipcRenderer.invoke(RESTART_UPDATE),
  setBadge: (input: unknown) => ipcRenderer.invoke(SET_BADGE, input),
  setCaptionColor: (color: string) => ipcRenderer.invoke(SET_CAPTION_COLOR, color),
  acceptPublication: (input: unknown): Promise<unknown> =>
    ipcRenderer.invoke(ACCEPT_PUBLICATION, input),
  acceptAssetUpload: (input: unknown): Promise<unknown> =>
    ipcRenderer.invoke(ACCEPT_ASSET_UPLOAD, input),
  assetCreator: (projectId: string): Promise<unknown> =>
    ipcRenderer.invoke(ASSET_CREATOR, projectId),
  apiKeySettings: (input: unknown): Promise<unknown> => ipcRenderer.invoke(API_KEY_SETTINGS, input),
  connectGame: (input: unknown): Promise<unknown> => ipcRenderer.invoke(CONNECT_GAME, input),
  connectElevenLabs: (input: unknown): Promise<unknown> =>
    ipcRenderer.invoke(CONNECT_ELEVENLABS, input),
  revealFolder: (path: string): Promise<boolean> => ipcRenderer.invoke(REVEAL_FOLDER, path),
  chooseFolder: (): Promise<string | undefined> => ipcRenderer.invoke(CHOOSE_FOLDER),
  chooseAttachedFolders: (): Promise<string[]> => ipcRenderer.invoke(CHOOSE_ATTACHED_FOLDERS),
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  listWsl: () => ipcRenderer.invoke(LIST_WSL),
  switchEngine: (distro: string | null) => ipcRenderer.invoke(SWITCH_ENGINE, distro),
  bootstrap: () => ipcRenderer.invoke(BOOTSTRAP),
});
