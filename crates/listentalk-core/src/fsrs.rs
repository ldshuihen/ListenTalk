//! FSRS v5 间隔重复记忆调度算法核心实现（客户端与服务端共用，保证跨端调度 100% 一致）

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

use crate::models::FsrsCardState;

/// FSRS v5 默认 19 参数权重（来自开源 FSRS 基准拟合）
const W: [f64; 19] = [
    0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
    1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];

const FACTOR: f64 = 19.0 / 81.0;
const DECAY: f64 = -0.5;
const REQUEST_RETENTION: f64 = 0.90;
const MAX_INTERVAL_DAYS: f64 = 36500.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FsrsScheduleOutcome {
    pub card: FsrsCardState,
    pub next_interval_days: f64,
    pub retrievability: f64,
}

pub fn new_card(word_id: impl Into<String>, now: DateTime<Utc>) -> FsrsCardState {
    FsrsCardState {
        word_id: word_id.into(),
        stability: 0.0,
        difficulty: 0.0,
        elapsed_days: 0.0,
        scheduled_days: 0.0,
        reps: 0,
        lapses: 0,
        state: 0,
        due_at: now,
        last_review_at: None,
        sync_version: 0,
    }
}

/// 计算经过 elapsed_days 后的记忆可提取概率 R(t, S)
pub fn forgetting_curve(elapsed_days: f64, stability: f64) -> f64 {
    if stability <= 0.0 {
        return 0.0;
    }
    (1.0 + FACTOR * elapsed_days / stability).powf(DECAY)
}

fn next_interval(stability: f64) -> f64 {
    let raw = (stability / FACTOR) * (REQUEST_RETENTION.powf(1.0 / DECAY) - 1.0);
    raw.round().clamp(1.0, MAX_INTERVAL_DAYS)
}

fn init_stability(rating: u8) -> f64 {
    let idx = (rating.clamp(1, 4) - 1) as usize;
    W[idx].max(0.1)
}

fn init_difficulty(rating: u8) -> f64 {
    let r = rating.clamp(1, 4) as f64;
    let d = W[4] - (W[5] * (r - 1.0)).exp() + 1.0;
    d.clamp(1.0, 10.0)
}

fn next_difficulty(d: f64, rating: u8) -> f64 {
    let r = rating.clamp(1, 4) as f64;
    let delta_d = -W[6] * (r - 3.0);
    let next_d = d + delta_d * (10.0 - d) / 9.0;
    let d0_easy = init_difficulty(4);
    let mean_reverted = W[7] * d0_easy + (1.0 - W[7]) * next_d;
    mean_reverted.clamp(1.0, 10.0)
}

fn next_recall_stability(d: f64, s: f64, r: f64, rating: u8) -> f64 {
    let hard_penalty = if rating == 2 { W[15] } else { 1.0 };
    let easy_bonus = if rating == 4 { W[16] } else { 1.0 };
    let s_inc = (W[8]).exp()
        * (11.0 - d)
        * s.powf(-W[9])
        * (((1.0 - r) * W[10]).exp() - 1.0)
        * hard_penalty
        * easy_bonus;
    (s * (1.0 + s_inc)).max(0.1)
}

fn next_forget_stability(d: f64, s: f64, r: f64) -> f64 {
    let new_s = W[11]
        * d.powf(-W[12])
        * ((s + 1.0).powf(W[13]) - 1.0)
        * ((1.0 - r) * W[14]).exp();
    new_s.min(s).max(0.1)
}

/// 根据用户评分（1=Again, 2=Hard, 3=Good, 4=Easy）计算下一次 FSRS 复习排程
pub fn schedule_review(
    card: &FsrsCardState,
    rating: u8,
    now: DateTime<Utc>,
) -> FsrsScheduleOutcome {
    let rating = rating.clamp(1, 4);
    let elapsed_days = match card.last_review_at {
        Some(last) => ((now - last).num_seconds().max(0) as f64) / 86400.0,
        None => 0.0,
    };

    let retrievability = if card.state == 0 {
        1.0
    } else {
        forgetting_curve(elapsed_days, card.stability)
    };

    let (new_stability, new_difficulty, new_state, scheduled_days, due_at, lapses_inc) =
        if card.state == 0 {
            let s = init_stability(rating);
            let d = init_difficulty(rating);
            match rating {
                1 => (s, d, 1u8, 0.0, now + Duration::minutes(1), 0u32),
                2 => (s, d, 1u8, 0.0, now + Duration::minutes(5), 0u32),
                3 => {
                    let ivl = next_interval(s);
                    (s, d, 2u8, ivl, now + Duration::days(ivl as i64), 0u32)
                }
                _ => {
                    let ivl = next_interval(s).max(2.0);
                    (s, d, 2u8, ivl, now + Duration::days(ivl as i64), 0u32)
                }
            }
        } else {
            let d = next_difficulty(card.difficulty, rating);
            if rating == 1 {
                let s = next_forget_stability(d, card.stability, retrievability);
                (s, d, 3u8, 0.0, now + Duration::minutes(5), 1u32)
            } else {
                let s = if elapsed_days < 1.0 {
                    // 短期复习公式（FSRS v5 short-term stability）
                    card.stability * (W[17] * (rating as f64 - 3.0 + W[18])).exp()
                } else {
                    next_recall_stability(d, card.stability, retrievability, rating)
                };
                let ivl = next_interval(s);
                (s, d, 2u8, ivl, now + Duration::days(ivl as i64), 0u32)
            }
        };

    let updated = FsrsCardState {
        word_id: card.word_id.clone(),
        stability: (new_stability * 1000.0).round() / 1000.0,
        difficulty: (new_difficulty * 1000.0).round() / 1000.0,
        elapsed_days: (elapsed_days * 100.0).round() / 100.0,
        scheduled_days,
        reps: card.reps + 1,
        lapses: card.lapses + lapses_inc,
        state: new_state,
        due_at,
        last_review_at: Some(now),
        sync_version: card.sync_version + 1,
    };

    FsrsScheduleOutcome {
        card: updated,
        next_interval_days: scheduled_days,
        retrievability: (retrievability * 1000.0).round() / 1000.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fsrs_new_card_progression() {
        let now = Utc::now();
        let card = new_card("w-1", now);

        // 首次 Good 进入 Review 状态，间隔 >= 1 天
        let r1 = schedule_review(&card, 3, now);
        assert_eq!(r1.card.state, 2);
        assert_eq!(r1.card.reps, 1);
        assert!(r1.next_interval_days >= 1.0);

        // 间隔到期后再次 Easy，稳定性应显著增长
        let later = now + Duration::days(r1.next_interval_days as i64);
        let r2 = schedule_review(&r1.card, 4, later);
        assert!(r2.card.stability > r1.card.stability);
        assert!(r2.next_interval_days > r1.next_interval_days);

        // 遗忘（Again）应回到 Relearning 并增加 lapses
        let r3 = schedule_review(&r2.card, 1, later + Duration::days(10));
        assert_eq!(r3.card.state, 3);
        assert_eq!(r3.card.lapses, 1);
    }
}
