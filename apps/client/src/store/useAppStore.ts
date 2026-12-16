import { create } from 'zustand';
import type { DashboardStats, SyncStatus, UserProfile } from '@listentalk/shared-types';
import { PlatformBridge, type ProviderHealth } from '../platform/bridge';

export type NavTab =
  | 'dashboard'
  | 'phonetics'
  | 'listening'
  | 'reader'
  | 'vocab'
  | 'speaking'
  | 'settings';

interface RetellSeed {
  title: string;
  content: string;
}

interface AppStore {
  activeTab: NavTab;
  user: UserProfile | null;
  stats: DashboardStats | null;
  syncStatus: SyncStatus | null;
  providers: ProviderHealth | null;
  serverConnected: boolean;
  /** 跨模块学习闭环跳转上下文 */
  shadowingSeedSentence: string | null;
  retellSeed: RetellSeed | null;
  readerFocusDocId: string | null;
  toastMessage: string | null;

  setActiveTab: (tab: NavTab) => void;
  jumpToShadowing: (sentence: string) => void;
  jumpToRetell: (title: string, content: string) => void;
  openDocumentInReader: (docId: string) => void;
  clearReaderFocus: () => void;
  showToast: (msg: string) => void;
  refreshGlobalData: () => Promise<void>;
  triggerSync: () => Promise<void>;
}

export const useAppStore = create<AppStore>((set, get) => ({
  activeTab: 'dashboard',
  user: null,
  stats: null,
  syncStatus: null,
  providers: null,
  serverConnected: false,
  shadowingSeedSentence: null,
  retellSeed: null,
  readerFocusDocId: null,
  toastMessage: null,

  setActiveTab: (tab) => set({ activeTab: tab }),

  jumpToShadowing: (sentence) =>
    set({
      shadowingSeedSentence: sentence,
      activeTab: 'speaking',
    }),

  jumpToRetell: (title, content) =>
    set({
      retellSeed: { title, content },
      activeTab: 'speaking',
    }),

  openDocumentInReader: (docId) =>
    set({
      readerFocusDocId: docId,
      activeTab: 'reader',
    }),

  clearReaderFocus: () => set({ readerFocusDocId: null }),

  showToast: (msg) => {
    set({ toastMessage: msg });
    window.setTimeout(() => {
      if (get().toastMessage === msg) {
        set({ toastMessage: null });
      }
    }, 3500);
  },

  refreshGlobalData: async () => {
    try {
      const [stats, syncStatus] = await Promise.all([
        PlatformBridge.getDashboardStats(),
        PlatformBridge.getSyncStatus(),
      ]);
      set({ stats, syncStatus });
    } catch {
      // 离线模式下依然保留现有状态
    }

    try {
      const [user, providers] = await Promise.all([
        PlatformBridge.getMe(),
        PlatformBridge.getProviderHealth(),
      ]);
      // 同步拉取后端当前启用的 TTS 发音引擎配置
      PlatformBridge.getTtsConfig().catch(() => {});
      set({ user, providers, serverConnected: true });
    } catch {
      set({ serverConnected: false });
    }
  },

  triggerSync: async () => {
    try {
      const res = await PlatformBridge.syncNow();
      await get().refreshGlobalData();
      get().showToast(`多端云同步完成（版本号 #${res.server_seq}，上传 ${res.accepted_logs} 条复习日志）`);
    } catch (err) {
      get().showToast(`同步失败：${err instanceof Error ? err.message : '请确认后端服务已启动'}`);
    }
  },
}));
