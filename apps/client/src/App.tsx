import { useEffect } from 'react';
import {
  AudioWaveform,
  BookOpen,
  FileText,
  Headphones,
  Languages,
  LayoutDashboard,
  Mic,
  Settings,
} from 'lucide-react';
import { DashboardView } from './features/dashboard/DashboardView';
import { PhoneticsView } from './features/phonetics/PhoneticsView';
import { ListeningView } from './features/listening/ListeningView';
import { DocumentReaderView } from './features/reader/DocumentReaderView';
import { VocabView } from './features/vocab/VocabView';
import { SpeakingView } from './features/speaking/SpeakingView';
import { SettingsView } from './features/settings/SettingsView';
import { useAppStore, type NavTab } from './store/useAppStore';

const NAV_ITEMS: { id: NavTab; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: '学习总览', shortLabel: '总览', icon: LayoutDashboard },
  { id: 'phonetics', label: '音标学习', shortLabel: '音标', icon: Languages },
  { id: 'listening', label: '听力精听', shortLabel: '精听', icon: Headphones },
  { id: 'reader', label: '文档朗读', shortLabel: '朗读', icon: FileText },
  { id: 'vocab', label: '单词读写', shortLabel: '单词', icon: BookOpen },
  { id: 'speaking', label: '口语实战', shortLabel: '口语', icon: Mic },
  { id: 'settings', label: '会员与设置', shortLabel: '设置', icon: Settings },
];

export default function App() {
  const { activeTab, setActiveTab, refreshGlobalData, toastMessage, serverConnected } =
    useAppStore();

  useEffect(() => {
    refreshGlobalData();
  }, [refreshGlobalData]);

  return (
    <div className="flex h-full flex-col bg-slate-50 md:flex-row">
      {/* 桌面端左侧导航栏（PC 首发体验） */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-slate-200 bg-white p-4 md:flex">
        <div>
          <div className="mb-6 flex items-center gap-2.5 px-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white shadow-xs">
              <AudioWaveform className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">
                ListenTalk
              </div>
              <div className="text-[11px] text-slate-400">听 · 词 · 说 商业版</div>
            </div>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                    active
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-500">
          <div className="flex items-center justify-between font-semibold text-slate-700">
            <span>云端网关</span>
            <span className={serverConnected ? 'text-emerald-600' : 'text-amber-600'}>
              {serverConnected ? '● 在线' : '● 本地离线'}
            </span>
          </div>
          <div className="mt-1">Qwen · DeepSeek · 讯飞/驰声</div>
        </div>
      </aside>

      {/* 主内容区域 */}
      <main className="flex-1 overflow-y-auto px-4 py-5 pb-24 md:px-7 md:py-6 md:pb-8">
        {activeTab === 'dashboard' && <DashboardView />}
        {activeTab === 'phonetics' && <PhoneticsView />}
        {activeTab === 'listening' && <ListeningView />}
        {activeTab === 'reader' && <DocumentReaderView />}
        {activeTab === 'vocab' && <VocabView />}
        {activeTab === 'speaking' && <SpeakingView />}
        {activeTab === 'settings' && <SettingsView />}
      </main>

      {/* 移动端底部 Tab 栏（适配 Android 全面屏安全区与窄屏 7 页签） */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-7 border-t border-slate-200 bg-white/95 px-1 pt-1.5 backdrop-blur md:hidden"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-semibold whitespace-nowrap ${
                active ? 'bg-indigo-50/70 text-indigo-600' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* 全局 Toast 提示 */}
      {toastMessage && (
        <div className="fixed right-5 bottom-20 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg md:bottom-6">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
