import {
  ArrowRight,
  BookOpen,
  Cloud,
  FileText,
  Flame,
  Headphones,
  Languages,
  Mic,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export function DashboardView() {
  const { stats, user, syncStatus, serverConnected, setActiveTab, triggerSync } = useAppStore();

  const dueCount = stats?.due_today ?? 0;
  const reviewedToday = stats?.reviewed_today ?? 0;
  const totalWords = stats?.total_words ?? 0;
  const masteredWords = stats?.mastered_words ?? 0;
  const streakDays = stats?.streak_days ?? user?.streak_days ?? 1;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* 顶部欢迎与商业会员状态横幅 */}
      <section className="rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-teal-600 p-6 text-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" />
              <span>听 → 词 → 说 商业级语境闭环引擎</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              欢迎回来，{user?.nickname || '学习者'}
            </h1>
            <p className="text-sm text-indigo-100">
              今日建议先完成 1 篇精听收集语境生词，再通过 FSRS 刷词 + DeepSeek 造句与讯飞跟读巩固输出。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl bg-white/15 px-4 py-2.5 text-center backdrop-blur">
              <div className="flex items-center justify-center gap-1 text-xl font-bold">
                <Flame className="h-5 w-5 text-amber-300" />
                {streakDays} 天
              </div>
              <div className="text-xs text-indigo-100">连续坚持</div>
            </div>
            <div className="rounded-xl bg-white/15 px-4 py-2.5 text-center backdrop-blur">
              <div className="text-xl font-bold">{user?.ai_credits ?? 260}</div>
              <div className="text-xs text-indigo-100">AI 算力点</div>
            </div>
            <div className="rounded-xl bg-white/15 px-4 py-2.5 text-center backdrop-blur">
              <div className="text-xl font-bold">{user?.speaking_minutes_remaining ?? 45}m</div>
              <div className="text-xs text-indigo-100">口语外教时长</div>
            </div>
          </div>
        </div>
      </section>

      {/* Step 0：48 国际音标正音专项入口条 */}
      <button
        onClick={() => setActiveTab('phonetics')}
        className="group flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50 via-white to-indigo-50 px-5 py-3.5 text-left shadow-xs transition hover:border-violet-400 hover:shadow-md"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white shadow-xs">
            <Languages className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800">
                发音基石 · 48 IPA
              </span>
              <h3 className="text-sm font-bold text-slate-900">
                48 国际音标系统课 · 口型舌位图 · 12 组易混辨音 · 自然拼读
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              美/英双口音示范、A/B 最小对立组连播、盲听辨音测验与跟读录音打分，联动口语薄弱音素专项修复。
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-bold text-violet-700 group-hover:translate-x-0.5 transition">
          进入音标实验室 <ArrowRight className="h-4 w-4" />
        </span>
      </button>

      {/* 今日闭环任务四联卡 */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          onClick={() => setActiveTab('listening')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-indigo-300 hover:shadow-md"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Headphones className="h-5 w-5" />
            </div>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              听力
            </span>
          </div>
          <h3 className="text-base font-semibold text-slate-900">精听与逐句听写</h3>
          <p className="mt-1 text-sm text-slate-500">
            本周已精听 <strong className="text-slate-800">{stats?.listening_minutes_week ?? 92} 分钟</strong>，支持单句循环、盲听听写与划词入库。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 group-hover:translate-x-0.5 transition">
            进入精听训练 <ArrowRight className="h-4 w-4" />
          </div>
        </button>

        <button
          onClick={() => setActiveTab('reader')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-sky-300 hover:shadow-md"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <FileText className="h-5 w-5" />
            </div>
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
              文档
            </span>
          </div>
          <h3 className="text-base font-semibold text-slate-900">导入文档朗读</h3>
          <p className="mt-1 text-sm text-slate-500">
            导入 <strong className="text-slate-800">Word / PDF / TXT</strong>，全文跟随高亮播放，点击任意单词即刻发音查词。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-sky-600 group-hover:translate-x-0.5 transition">
            打开文档朗读 <ArrowRight className="h-4 w-4" />
          </div>
        </button>

        <button
          onClick={() => setActiveTab('vocab')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-teal-300 hover:shadow-md"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
              <BookOpen className="h-5 w-5" />
            </div>
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
              Step 2 · 读写
            </span>
          </div>
          <h3 className="text-base font-semibold text-slate-900">FSRS 单词读写</h3>
          <p className="mt-1 text-sm text-slate-500">
            今日待复习 <strong className="text-teal-700">{dueCount} 词</strong>，已完成 {reviewedToday} 次；支持听音拼写与 DeepSeek 造句精批。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-teal-600 group-hover:translate-x-0.5 transition">
            开始科学刷词 <ArrowRight className="h-4 w-4" />
          </div>
        </button>

        <button
          onClick={() => setActiveTab('speaking')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-amber-300 hover:shadow-md"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Mic className="h-5 w-5" />
            </div>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
              Step 3 · 输出
            </span>
          </div>
          <h3 className="text-base font-semibold text-slate-900">跟读评测与 AI 口语</h3>
          <p className="mt-1 text-sm text-slate-500">
            本周完成 <strong className="text-slate-800">{stats?.speaking_sessions_week ?? 6} 次</strong>口语训练，接入讯飞/驰声音素打分与 AI 情景陪练。
          </p>
          <div className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-amber-600 group-hover:translate-x-0.5 transition">
            开口实战练习 <ArrowRight className="h-4 w-4" />
          </div>
        </button>
      </section>

      {/* 数据统计与同步面板 */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 近 14 天学习热力图 */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">近 14 天学习活跃度</h3>
              <p className="text-xs text-slate-500">记录每日单词复习、听写与口语练习频次</p>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500">已掌握词汇</span>
              <div className="text-lg font-bold text-slate-900">
                {masteredWords} / {totalWords}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 sm:grid-cols-14">
            {(stats?.heatmap ?? []).map((day) => {
              const level =
                day.count === 0
                  ? 'bg-slate-100 text-slate-400'
                  : day.count < 5
                    ? 'bg-teal-100 text-teal-800'
                    : day.count < 12
                      ? 'bg-teal-400 text-white'
                      : 'bg-indigo-600 text-white';
              return (
                <div
                  key={day.date}
                  title={`${day.date}: ${day.count} 次学习`}
                  className={`flex aspect-square flex-col items-center justify-center rounded-xl text-xs font-semibold ${level}`}
                >
                  <span>{day.count}</span>
                  <span className="text-[10px] opacity-80">{day.date.slice(8)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 跨端 Local-First 同步卡片 */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">PC ↔ Android 多端同步</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  serverConnected
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    serverConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {serverConnected ? '云端在线' : '离线模式'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              采用本地 SQLite 优先架构，离线可零延迟刷词；联网时自动通过增量游标与云端同步，未来 Android 手机端无缝衔接进度。
            </p>
            <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>待同步队列</span>
                <span className="font-semibold text-slate-900">
                  {syncStatus?.pending_outbox_count ?? 0} 条变更
                </span>
              </div>
              <div className="flex justify-between">
                <span>云端序列号</span>
                <span className="font-mono font-semibold text-slate-900">
                  #{syncStatus?.server_seq ?? 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span>会员等级</span>
                <span className="font-semibold uppercase text-indigo-600">
                  {user?.tier || 'VIP'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 flex gap-2">
            <button
              onClick={triggerSync}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <Cloud className="h-4 w-4" />
              立即增量同步
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Zap className="h-3.5 w-3.5 text-amber-500" />
              升级 Pro
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
