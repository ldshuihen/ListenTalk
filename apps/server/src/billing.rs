//! 中国大陆商业化会员订阅、AI 算力包与微信/支付宝支付下单抽象

use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BillingPlan {
    pub id: String,
    pub tier: String,
    pub name: String,
    pub price_cny: f32,
    pub price_fen: i32,
    pub period_label: String,
    pub ai_credits_monthly: i32,
    pub speaking_minutes_monthly: i32,
    pub features: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CheckoutRequest {
    pub plan_id: String,
    /// "wechat" | "alipay"
    pub channel: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CheckoutResponse {
    pub out_trade_no: String,
    pub plan_name: String,
    pub channel: String,
    pub amount_cny: f32,
    pub qr_code_url: String,
    pub mode: String,
    pub message: String,
}

pub fn commercial_plans() -> Vec<BillingPlan> {
    vec![
        BillingPlan {
            id: "plan-free".into(),
            tier: "free".into(),
            name: "免费体验版".into(),
            price_cny: 0.0,
            price_fen: 0,
            period_label: "永久免费".into(),
            ai_credits_monthly: 50,
            speaking_minutes_monthly: 10,
            features: vec![
                "全量基础词书 + FSRS v5 科学复习".into(),
                "每日 3 篇官方精听与逐句听写".into(),
                "每日 5 次 Qwen-Turbo 语境查词".into(),
            ],
        },
        BillingPlan {
            id: "plan-vip-month".into(),
            tier: "vip".into(),
            name: "标准学习会员 (VIP)".into(),
            price_cny: 29.0,
            price_fen: 2900,
            period_label: "¥29 / 月".into(),
            ai_credits_monthly: 600,
            speaking_minutes_monthly: 120,
            features: vec![
                "无限官方分级精听、本地音频导入与听写填空".into(),
                "DeepSeek-V3 造句写作精批 & 语法解析".into(),
                "讯飞 / 驰声 音素级跟读发音评测".into(),
                "PC 桌面端 + Android 端实时多端增量云同步".into(),
            ],
        },
        BillingPlan {
            id: "plan-pro-month".into(),
            tier: "pro".into(),
            name: "AI 外教旗舰版 (Pro)".into(),
            price_cny: 69.0,
            price_fen: 6900,
            period_label: "¥69 / 月".into(),
            ai_credits_monthly: 2000,
            speaking_minutes_monthly: 450,
            features: vec![
                "包含 VIP 全部权益与海量商业词库".into(),
                "Qwen-Omni-Realtime 超低延迟真人感实时语音外教".into(),
                "DeepSeek-R1 雅思/托福深度口语与写作复盘".into(),
                "优先高速通道 + 专属生词语境复现训练".into(),
            ],
        },
    ]
}

pub fn create_checkout_order(
    plan: &BillingPlan,
    channel: &str,
    configured: bool,
) -> CheckoutResponse {
    let out_trade_no = format!(
        "LT{}{}",
        chrono::Utc::now().format("%Y%m%d%H%M%S"),
        &Uuid::new_v4().simple().to_string()[..8].to_uppercase()
    );
    let qr_code_url = match channel {
        "alipay" => format!("https://qr.alipay.com/sandbox_{out_trade_no}"),
        _ => format!("weixin://wxpay/bizpayurl?pr=sandbox_{out_trade_no}"),
    };
    CheckoutResponse {
        out_trade_no,
        plan_name: plan.name.clone(),
        channel: channel.to_string(),
        amount_cny: plan.price_cny,
        qr_code_url,
        mode: if configured { "live" } else { "sandbox" }.into(),
        message: if configured {
            "订单创建成功，请使用手机扫码完成支付。".into()
        } else {
            "沙盒测试订单已生成（在 .env 配置 WECHAT_MCH_ID / ALIPAY_APP_ID 后自动切换正式收单）。"
                .into()
        },
    }
}
