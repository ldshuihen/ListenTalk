//! 听力精听逐句听写 Diff 比对引擎（基于词级 LCS + 拼写近似检测）

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DiffStatus {
    Correct,
    Typo,
    Missing,
    Extra,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DictationTokenDiff {
    pub expected: Option<String>,
    pub actual: Option<String>,
    pub status: DiffStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DictationCheckResult {
    pub accuracy_percent: f32,
    pub correct_count: usize,
    pub total_expected: usize,
    pub tokens: Vec<DictationTokenDiff>,
}

fn normalize_word(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '\'')
        .collect::<String>()
        .to_lowercase()
}

fn tokenize(text: &str) -> Vec<String> {
    text.split_whitespace()
        .map(normalize_word)
        .filter(|w| !w.is_empty())
        .collect()
}

/// 词级比对用户听写输入与标准字幕，输出标红/标黄/漏词/多词结果
pub fn check_dictation(expected_text: &str, actual_text: &str) -> DictationCheckResult {
    let exp = tokenize(expected_text);
    let act = tokenize(actual_text);
    let n = exp.len();
    let m = act.len();

    if n == 0 {
        return DictationCheckResult {
            accuracy_percent: 100.0,
            correct_count: 0,
            total_expected: 0,
            tokens: vec![],
        };
    }

    // 动态规划计算词级 LCS
    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            if exp[i] == act[j] {
                dp[i][j] = dp[i + 1][j + 1] + 1;
            } else {
                dp[i][j] = dp[i + 1][j].max(dp[i][j + 1]);
            }
        }
    }

    let mut raw_tokens = Vec::new();
    let mut i = 0;
    let mut j = 0;
    let mut correct_count = 0;

    while i < n && j < m {
        if exp[i] == act[j] {
            raw_tokens.push(DictationTokenDiff {
                expected: Some(exp[i].clone()),
                actual: Some(act[j].clone()),
                status: DiffStatus::Correct,
            });
            correct_count += 1;
            i += 1;
            j += 1;
        } else if dp[i + 1][j] == dp[i][j + 1] && i + 1 <= n && j + 1 <= m {
            // 同一位置的拼写替换归类为 Typo
            raw_tokens.push(DictationTokenDiff {
                expected: Some(exp[i].clone()),
                actual: Some(act[j].clone()),
                status: DiffStatus::Typo,
            });
            i += 1;
            j += 1;
        } else if dp[i + 1][j] > dp[i][j + 1] {
            raw_tokens.push(DictationTokenDiff {
                expected: Some(exp[i].clone()),
                actual: None,
                status: DiffStatus::Missing,
            });
            i += 1;
        } else {
            raw_tokens.push(DictationTokenDiff {
                expected: None,
                actual: Some(act[j].clone()),
                status: DiffStatus::Extra,
            });
            j += 1;
        }
    }

    while i < n {
        raw_tokens.push(DictationTokenDiff {
            expected: Some(exp[i].clone()),
            actual: None,
            status: DiffStatus::Missing,
        });
        i += 1;
    }

    while j < m {
        raw_tokens.push(DictationTokenDiff {
            expected: None,
            actual: Some(act[j].clone()),
            status: DiffStatus::Extra,
        });
        j += 1;
    }

    let accuracy_percent = ((correct_count as f32 / n as f32) * 1000.0).round() / 10.0;

    DictationCheckResult {
        accuracy_percent,
        correct_count,
        total_expected: n,
        tokens: raw_tokens,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dictation_diff_exact_and_typo() {
        let res = check_dictation("Consistency beats intensity every day.", "consistency beat intensity day");
        assert_eq!(res.total_expected, 5);
        assert_eq!(res.correct_count, 3);
        assert!((res.accuracy_percent - 60.0).abs() < 0.01);
        assert!(res.tokens.iter().any(|t| t.status == DiffStatus::Typo));
        assert!(res.tokens.iter().any(|t| t.status == DiffStatus::Missing));
    }
}
