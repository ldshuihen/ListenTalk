import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cloud,
  Crown,
  DatabaseBackup,
  Download,
  LogOut,
  QrCode,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Volume2,
} from 'lucide-react';
import type { BillingPlan } from '@listentalk/shared-types';
import {
  PlatformBridge,
  formatIpaProviderLabel,
  formatTtsProviderLabel,
  type CheckoutOrderResult,
  type IpaProviderId,
  type LocalBackupSnapshot,
  type PaymentOrderRecord,
  type SystemMetricsSnapshot,
  type TtsConfigView,
  type TtsProviderId,
  type TtsProviderOption,
  type TtsRuntimeConfig,
  type TtsTestResult,
} from '../../platform/bridge';
import { useAppStore } from '../../store/useAppStore';

export function SettingsView() {
  const { user, providers, serverConnected, refreshGlobalData, triggerSync, showToast } =
    useAppStore();

  const [apiBase, setApiBase] = useState<string>(PlatformBridge.getApiBase());
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [accountInput, setAccountInput] = useState<string>(
    user?.phone_or_email || 'demo@listentalk.cn',
  );
  const [passwordInput, setPasswordInput] = useState<string>('demo1234');
  const [nicknameInput, setNicknameInput] = useState<string>(user?.nickname || '学习者小语');

  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [orders, setOrders] = useState<PaymentOrderRecord[]>([]);
  const [metrics, setMetrics] = useState<SystemMetricsSnapshot | null>(null);
  const [checkoutOrder, setCheckoutOrder] = useState<CheckoutOrderResult | null>(null);

  // 后端多源发音引擎（TTS）热切换配置状态
  const [ttsView, setTtsView] = useState<TtsConfigView | null>(null);
  const [ttsDraft, setTtsDraft] = useState<TtsRuntimeConfig>({
    active_provider: 'baidu_tts',
    fallback_provider: 'browser_local',
    us_voice: 'baidu-en (美音)',
    uk_voice: 'baidu-uk (英音)',
    cache_enabled: true,
    ipa_provider: 'wikimedia_ipa',
    ipa_word_provider: 'youdao_dict',
  });
  const [ttsSaving, setTtsSaving] = useState<boolean>(false);
  const [ttsTestSample, setTtsTestSample] = useState<string>(
    "Let's check the schedule and drink some water while reading authentic documents.",
  );
  const [ttsLastTest, setTtsLastTest] = useState<TtsTestResult | null>(null);

  const loadEnterpriseTelemetry = useCallback(async () => {
    try {
      const [planList, orderList, metricSnap, ttsCfg] = await Promise.all([
        PlatformBridge.getBillingPlans(),
        PlatformBridge.getBillingOrders(),
        PlatformBridge.getSystemMetrics(),
        PlatformBridge.getTtsConfig(),
      ]);
      setPlans(planList);
      setOrders(orderList);
      setMetrics(metricSnap);
      setTtsView(ttsCfg);
      setTtsDraft(ttsCfg.config);
    } catch {
      // 离线模式下静默保留
    }
  }, []);

  useEffect(() => {
    loadEnterpriseTelemetry();
  }, [loadEnterpriseTelemetry]);

  const handleSaveApiBase = async () => {
    PlatformBridge.setApiBase(apiBase);
    await Promise.all([refreshGlobalData(), loadEnterpriseTelemetry()]);
    showToast('已更新后端商业网关地址并刷新状态');
  };

  const handleAuthSubmit = async () => {
    try {
      const res =
        authMode === 'register'
          ? await PlatformBridge.register(accountInput, passwordInput, nicknameInput)
          : await PlatformBridge.login(accountInput, passwordInput, nicknameInput);
      await Promise.all([refreshGlobalData(), loadEnterpriseTelemetry()]);
      showToast(
        `${authMode === 'register' ? '注册' : '登录'}成功：${res.user.nickname}（双 Token 自动续期已开启）`,
      );
    } catch (err) {
      showToast(`认证失败：${err instanceof Error ? err.message : '请确认后端服务已运行'}`);
    }
  };

  const handleLogout = async () => {
    PlatformBridge.logout();
    await refreshGlobalData();
    showToast('已退出登录并清除本地凭证');
  };

  const handleCheckout = async (planId: string, channel: 'wechat' | 'alipay') => {
    try {
      const order = await PlatformBridge.createCheckoutOrder(planId, channel);
      setCheckoutOrder(order);
      await loadEnterpriseTelemetry();
    } catch (err) {
      showToast(`下单失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleSandboxFulfill = async (outTradeNo: string, channel: string) => {
    try {
      const res = await PlatformBridge.confirmSandboxPayment(outTradeNo, channel);
      await Promise.all([refreshGlobalData(), loadEnterpriseTelemetry()]);
      showToast(
        res.fulfilled_now
          ? `支付履约成功！会员已升级至 ${res.user.tier.toUpperCase()}，当前 AI 算力 ${res.user.ai_credits}`
          : '该订单已履约（幂等保护已拦截重复加额度）',
      );
    } catch (err) {
      showToast(`履约失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleExportBackup = async () => {
    try {
      const snapshot = await PlatformBridge.exportFullBackup();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ListenTalk-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        `全量备份导出成功：${snapshot.wordbooks.length} 本词书、${snapshot.words.length} 词、${snapshot.documents.length} 篇文档`,
      );
    } catch (err) {
      showToast(`备份导出失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text) as LocalBackupSnapshot;
      if (!snapshot || !Array.isArray(snapshot.words)) {
        throw new Error('备份文件格式无效');
      }
      const res = await PlatformBridge.restoreFullBackup(snapshot);
      await refreshGlobalData();
      showToast(
        `无损恢复完成：${res.wordbooks_restored} 本词书、${res.words_restored} 词、${res.documents_restored} 篇文档`,
      );
    } catch (err) {
      showToast(`恢复失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const persistTtsConfig = async (nextConfig: TtsRuntimeConfig, customTip?: string) => {
    setTtsSaving(true);
    setTtsDraft(nextConfig);
    try {
      const updated = await PlatformBridge.updateTtsConfig(nextConfig);
      setTtsView(updated);
      setTtsDraft(updated.config);
      showToast(
        customTip ||
          `后端发音引擎已热切换为：${formatTtsProviderLabel(updated.config.active_provider)}（全端立即生效）`,
      );
    } catch (err) {
      showToast(`切换失败：${err instanceof Error ? err.message : '请确认后端服务已启动'}`);
    } finally {
      setTtsSaving(false);
    }
  };

  const handleSelectTtsProviderCard = async (p: TtsProviderOption) => {
    const nextFallback =
      ttsDraft.fallback_provider === p.id
        ? p.id === 'baidu_tts'
          ? 'browser_local'
          : 'baidu_tts'
        : ttsDraft.fallback_provider;

    const nextConfig: TtsRuntimeConfig = {
      ...ttsDraft,
      active_provider: p.id,
      fallback_provider: nextFallback,
      us_voice: p.us_voices[0] || ttsDraft.us_voice,
      uk_voice: p.uk_voices[0] || ttsDraft.uk_voice,
    };

    const tip = !p.supports_sentences
      ? `已切换为「${formatTtsProviderLabel(p.id)}」（点词用该引擎，整句朗读自动使用回退引擎：${formatTtsProviderLabel(nextFallback)}）`
      : !p.configured
        ? `已选择「${formatTtsProviderLabel(p.id)}」（暂未在 .env 填 Key，朗读时将自动回退至 ${formatTtsProviderLabel(nextFallback)}）`
        : undefined;

    await persistTtsConfig(nextConfig, tip);
  };

  const handleSaveTtsConfig = async () => {
    await persistTtsConfig(ttsDraft);
  };

  const handleTestTts = async (accent: 'US' | 'UK') => {
    try {
      const res = await PlatformBridge.testTtsVoice(
        ttsTestSample,
        accent,
        ttsDraft.active_provider,
      );
      setTtsLastTest(res);
      await loadEnterpriseTelemetry();
    } catch (err) {
      showToast(`试听失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const handleClearTtsCache = async () => {
    try {
      const res = await PlatformBridge.clearTtsCache();
      await loadEnterpriseTelemetry();
      showToast(`已清理服务端 TTS 音频缓存（删除 ${res.removed_files} 个音频文件）`);
    } catch (err) {
      showToast(`清理失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  const activeProviderMeta = ttsView?.providers.find((p) => p.id === ttsDraft.active_provider);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* 第一行：PBKDF2 安全认证 + AI/商业服务商监控 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <UserCheck className="h-5 w-5 text-indigo-600" />
              账号认证与网关配置
            </h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
              {PlatformBridge.runtimeLabel()}
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              商业后端地址（Rust Axum Server）
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={apiBase}
                onChange={(e) => setApiBase(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
              />
              <button
                onClick={handleSaveApiBase}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                保存并检测
              </button>
            </div>
          </div>

          <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              onClick={() => setAuthMode('login')}
              className={`flex-1 rounded-lg py-1.5 transition ${
                authMode === 'login' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              口令登录
            </button>
            <button
              onClick={() => setAuthMode('register')}
              className={`flex-1 rounded-lg py-1.5 transition ${
                authMode === 'register' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              注册新账号
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={accountInput}
              onChange={(e) => setAccountInput(e.target.value)}
              placeholder="手机号或邮箱"
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="密码（>= 6 位，PBKDF2 加密）"
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          {authMode === 'register' && (
            <input
              type="text"
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
              placeholder="学习昵称"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          )}

          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleAuthSubmit}
              className="flex-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              {authMode === 'register' ? '注册并签发双 Token' : '安全登录（PBKDF2 校验）'}
            </button>
            <button
              onClick={triggerSync}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Cloud className="h-4 w-4" />
              云同步
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600"
              title="退出登录"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="text-[11px] text-slate-400">
            开发演示账号：<code className="text-slate-600">demo@listentalk.cn</code> / 密码：
            <code className="text-slate-600">demo1234</code>（Access 2h + Refresh 30d 自动续期）
          </div>
        </section>

        {/* 企业级实时运行指标 & 网关状态 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Activity className="h-5 w-5 text-teal-600" />
              企业级可观测性与服务状态
            </h2>
            <div className="flex items-center gap-2">
              <button
                onClick={loadEnterpriseTelemetry}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"
                title="刷新指标"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  serverConnected
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {serverConnected ? '网关就绪' : '离线模式'}
              </span>
            </div>
          </div>

          {metrics && (
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-indigo-50/70 p-2.5">
                <div className="text-base font-extrabold text-indigo-700">
                  {metrics.total_requests}
                </div>
                <div className="text-[10px] text-slate-500">累计请求</div>
              </div>
              <div className="rounded-xl bg-teal-50/70 p-2.5">
                <div className="text-base font-extrabold text-teal-700">
                  {metrics.avg_latency_ms}ms
                </div>
                <div className="text-[10px] text-slate-500">平均延迟</div>
              </div>
              <div className="rounded-xl bg-emerald-50/70 p-2.5">
                <div className="text-base font-extrabold text-emerald-700">
                  {metrics.ai_cache_hit_rate_pct}%
                </div>
                <div className="text-[10px] text-slate-500">AI 缓存命中</div>
              </div>
              <div className="rounded-xl bg-amber-50/70 p-2.5">
                <div className="text-base font-extrabold text-amber-700">
                  {metrics.rate_limited_requests}
                </div>
                <div className="text-[10px] text-slate-500">限流拦截</div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            {[
              ['阿里云百炼 (Qwen)', providers?.qwen_dashscope_configured, providers?.qwen_fast_model || 'qwen-turbo'],
              ['DeepSeek 官方 API', providers?.deepseek_configured, providers?.deepseek_model || 'deepseek-chat'],
              ['科大讯飞 ISE 评测', providers?.iflytek_configured, '音素级 WebAPI'],
              ['驰声 Chivox 评测', providers?.chivox_configured, '中高考/雅思标准'],
              ['微信支付 Native v3', providers?.wechat_pay_configured, '幂等收单'],
              ['支付宝当面付', providers?.alipay_configured, '幂等收单'],
            ].map(([name, ready, desc]) => (
              <div
                key={String(name)}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <div>
                  <div className="font-semibold text-slate-800">{name}</div>
                  <div className="text-[10px] text-slate-500">{desc}</div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    ready ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {ready ? '已配置' : '沙盒'}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              已启用分层限流、10MB 防爆包、全链路 X-Request-Id、原子算力预扣与 DeepSeek→Qwen 自动降级。
            </span>
          </div>
        </section>
      </div>

      {/* 第二行：后端多源发音引擎（TTS）热切换与试听控制台 */}
      <section className="rounded-2xl border border-indigo-200/80 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Volume2 className="h-5 w-5 text-indigo-600" />
              后端发音引擎切换（支持 6 种音源点击即切 + 磁盘缓存复用）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              点击下方任意音源卡片即刻热切换并持久化保存；若选择「仅单词」引擎，文档播放全文会自动使用下方配置的「整句/故障回退引擎」。
            </p>
          </div>
          {ttsView && (
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-600">
                服务端缓存：{ttsView.cache_stats.cached_files} 条 / {ttsView.cache_stats.total_size_kb} KB
              </span>
              <button
                onClick={handleClearTtsCache}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清缓存
              </button>
            </div>
          )}
        </div>

        {/* 6 种发音引擎卡片选择器（点击直接保存生效） */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(ttsView?.providers ?? []).map((p) => {
            const selected = ttsDraft.active_provider === p.id;
            const liveActive = ttsView?.config.active_provider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                disabled={ttsSaving}
                onClick={() => handleSelectTtsProviderCard(p)}
                className={`rounded-2xl border p-3.5 text-left transition disabled:opacity-70 ${
                  selected
                    ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-100'
                    : 'border-slate-200 bg-slate-50/50 hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{p.name}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {liveActive && (
                      <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        生效中
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        p.configured
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {p.configured ? '就绪' : '需配 Key'}
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{p.description}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                  <span
                    className={`rounded px-1.5 py-0.5 font-medium ${
                      p.supports_sentences
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {p.supports_sentences ? '支持全文整句 + 单词' : '仅单词/短语（整句走回退）'}
                  </span>
                  {p.commercial_ready && (
                    <span className="rounded bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-700">
                      商业合规
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* 音色、回退引擎与保存栏 */}
        <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs md:grid-cols-4">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">美音音色 (US)</label>
            <select
              value={ttsDraft.us_voice}
              onChange={(e) => setTtsDraft((prev) => ({ ...prev, us_voice: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
            >
              {(activeProviderMeta?.us_voices ?? [ttsDraft.us_voice]).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">英音音色 (UK)</label>
            <select
              value={ttsDraft.uk_voice}
              onChange={(e) => setTtsDraft((prev) => ({ ...prev, uk_voice: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
            >
              {(activeProviderMeta?.uk_voices ?? [ttsDraft.uk_voice]).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-slate-700">故障自动回退引擎</label>
            <select
              value={ttsDraft.fallback_provider}
              onChange={(e) =>
                setTtsDraft((prev) => ({
                  ...prev,
                  fallback_provider: e.target.value as TtsRuntimeConfig['fallback_provider'],
                }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
            >
              {(ttsView?.providers ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col justify-end gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={ttsDraft.cache_enabled}
                onChange={(e) =>
                  setTtsDraft((prev) => ({ ...prev, cache_enabled: e.target.checked }))
                }
                className="accent-indigo-600"
              />
              开启服务端音频缓存（降本）
            </label>
            <button
              onClick={handleSaveTtsConfig}
              disabled={ttsSaving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {ttsSaving ? '保存中...' : '保存并立即生效'}
            </button>
          </div>
        </div>

        {/* 音标学习专用多音源默认配置（纯音标 6 源 + 示范词 6 源） */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 text-xs md:grid-cols-2">
          <div>
            <label className="mb-1 flex items-center justify-between font-semibold text-indigo-950">
              <span>音标学习 · 纯音标默认音源（6 种可选）</span>
              <span className="text-[10px] font-medium text-indigo-600">
                已上传自定义单音 {ttsView?.custom_ipa_records?.length ?? 0} 条
              </span>
            </label>
            <select
              value={ttsDraft.ipa_provider || 'wikimedia_ipa'}
              disabled={ttsSaving}
              onChange={(e) => {
                const nextIpa = e.target.value as IpaProviderId;
                const nextCfg: TtsRuntimeConfig = { ...ttsDraft, ipa_provider: nextIpa };
                void persistTtsConfig(
                  nextCfg,
                  `纯音标默认音源已切换为：${formatIpaProviderLabel(nextIpa)}（音标学习页立即生效）`,
                );
              }}
              className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-medium text-slate-800"
            >
              {(ttsView?.ipa_providers ?? [
                { id: 'wikimedia_ipa', name: '内置语音学家纯单音（离线默认最准）', configured: true },
                { id: 'aliyun_ipa', name: '阿里云百炼 Qwen3-TTS 音素', configured: true },
                { id: 'azure_ipa_ssml', name: '微软 Azure IPA SSML 专业音素', configured: false },
                { id: 'youdao_ipa', name: '有道词典自然拼读双口音（免 Key）', configured: true },
                { id: 'baidu_ipa', name: '百度双口音自然拼读（免 Key）', configured: true },
                { id: 'custom_ipa', name: '自定义 / 名师上传录音', configured: true },
              ]).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {!p.configured ? '（需配 Key）' : ''}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-slate-500">
              也可在「音标学习」页面顶部实时切换，或直接上传自定义/名师 .mp3/.wav/.ogg 单音录音。
            </p>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-indigo-950">
              音标学习 · 示范词与听音辨音标音源
            </label>
            <select
              value={ttsDraft.ipa_word_provider || 'youdao_dict'}
              disabled={ttsSaving}
              onChange={(e) => {
                const nextWord = e.target.value as TtsProviderId;
                const nextCfg: TtsRuntimeConfig = { ...ttsDraft, ipa_word_provider: nextWord };
                void persistTtsConfig(
                  nextCfg,
                  `音标示范词音源已切换为：${formatTtsProviderLabel(nextWord)}（音标学习页立即生效）`,
                );
              }}
              className="w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-medium text-slate-800"
            >
              {(ttsView?.providers ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {!p.configured ? '（需配 Key）' : ''}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-slate-500">
              推荐使用「有道词典双口音」或「Wiktionary 真人词典」，确保最小对立组（如 sheep / ship）美/英音绝对准确。
            </p>
          </div>
        </div>

        {/* 一键美音/英音对比试听条 */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <input
            type="text"
            value={ttsTestSample}
            onChange={(e) => setTtsTestSample(e.target.value)}
            className="min-w-[240px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
            placeholder="输入任意英文单词或句子试听美音/英音差别..."
          />
          <button
            onClick={() => handleTestTts('US')}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <Volume2 className="h-3.5 w-3.5" />
            试听美音 (US)
          </button>
          <button
            onClick={() => handleTestTts('UK')}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-100"
          >
            <Volume2 className="h-3.5 w-3.5" />
            试听英音 (UK)
          </button>
          {ttsLastTest && (
            <span className="text-[11px] text-slate-600">
              实际发声：<strong className="text-slate-900">{formatTtsProviderLabel(ttsLastTest.provider_used)}</strong> ·
              缓存：<strong className="text-emerald-700">{ttsLastTest.cache_status}</strong>
              {ttsLastTest.fallback_from && (
                <span className="ml-1.5 text-amber-700">
                  （由 {formatTtsProviderLabel(ttsLastTest.fallback_from)} 自动回退
                  {ttsLastTest.fallback_reason ? `：${ttsLastTest.fallback_reason}` : ''}）
                </span>
              )}
            </span>
          )}
        </div>
      </section>

      {/* 第三行：企业级数据资产主权（全量备份导出 / 一键恢复） */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
            <DatabaseBackup className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">本地学习数据全量备份与无损恢复</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              一键导出你的全部单词本、词条、FSRS 记忆曲线及导入文档为标准 JSON 快照；换机或重装系统时可无损恢复（保留最高复习次数）。
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            导出全量备份 (.json)
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5" />
            从备份恢复
            <input
              type="file"
              accept=".json"
              onChange={handleRestoreBackup}
              className="hidden"
            />
          </label>
        </div>
      </section>

      {/* 第三行：商业会员订阅、幂等下单与 Webhook 履约闭环 */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crown className="h-5 w-5 text-amber-500" />
            <h2 className="text-base font-bold text-slate-900">
              商业会员方案（幂等下单 + 事务履约回调）
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            当前权益：<strong className="uppercase text-indigo-700">{user?.tier || 'VIP'}</strong> ·
            AI 算力 <strong>{user?.ai_credits ?? 0}</strong> · 口语{' '}
            <strong>{user?.speaking_minutes_remaining ?? 0}m</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs ${
                plan.tier === 'vip'
                  ? 'border-indigo-500 ring-2 ring-indigo-100'
                  : 'border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-700">
                    {plan.tier}
                  </span>
                </div>
                <div className="mt-2 text-2xl font-extrabold text-indigo-700">
                  {plan.period_label}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  每月含 {plan.ai_credits_monthly} AI 算力点 · {plan.speaking_minutes_monthly} 分钟口语时长
                </div>
                <ul className="mt-4 space-y-2 text-xs text-slate-600">
                  {plan.features.map((f, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {plan.price_cny > 0 && (
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleCheckout(plan.id, 'wechat')}
                    className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    微信支付
                  </button>
                  <button
                    onClick={() => handleCheckout(plan.id, 'alipay')}
                    className="rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    支付宝
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {checkoutOrder && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-indigo-900">
                <QrCode className="h-4 w-4" />
                <span>
                  收银台订单已创建：{checkoutOrder.plan_name}（¥{checkoutOrder.amount_cny}）
                </span>
              </div>
              <span className="font-mono text-slate-600">单号：{checkoutOrder.out_trade_no}</span>
            </div>
            <div className="font-mono text-[11px] text-slate-600">
              支付二维码链接：{checkoutOrder.qr_code_url}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-indigo-800">{checkoutOrder.message}</span>
              {checkoutOrder.mode === 'sandbox' && (
                <button
                  onClick={() =>
                    handleSandboxFulfill(checkoutOrder.out_trade_no, checkoutOrder.channel)
                  }
                  className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  沙盒模拟支付成功（测试幂等履约）
                </button>
              )}
            </div>
          </div>
        )}

        {/* 最近订单记录 */}
        {orders.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Server className="h-4 w-4 text-slate-500" />
              <span>最近支付订单记录（支持幂等状态追踪）</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">订单号</th>
                    <th className="py-2 pr-3">套餐</th>
                    <th className="py-2 pr-3">渠道</th>
                    <th className="py-2 pr-3">金额</th>
                    <th className="py-2 pr-3">状态</th>
                    <th className="py-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((ord) => (
                    <tr key={ord.out_trade_no}>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-700">
                        {ord.out_trade_no}
                      </td>
                      <td className="py-2 pr-3 font-semibold text-slate-800">{ord.plan_id}</td>
                      <td className="py-2 pr-3 uppercase text-slate-500">{ord.channel}</td>
                      <td className="py-2 pr-3 font-semibold">¥{(ord.amount_fen / 100).toFixed(2)}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            ord.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {ord.status === 'paid' ? '已履约' : '待支付'}
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        {ord.status !== 'paid' && (
                          <button
                            onClick={() => handleSandboxFulfill(ord.out_trade_no, ord.channel)}
                            className="text-indigo-600 font-semibold hover:underline"
                          >
                            模拟完成
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
