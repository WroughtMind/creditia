//! Embedded offline model pricing catalog (USD per 1M tokens) and session cost estimation.
//!
//! All pricing lookups are strictly offline and deterministic. Unknown models or
//! sessions lacking split token counts never fail analysis: unknown models produce
//! `cost_usd = None` with `CostSource::Unknown`, and total-only sessions for known
//! models fall back to the model's blended rate with `CostSource::Blended`.

use crate::model::{normalize_model, Session};
use serde::{Deserialize, Serialize};

/// Version identifier of the embedded offline pricing catalog.
pub const PRICING_CATALOG_VERSION: &str = "2026-12-01";

/// Per-million-token pricing in USD for a normalized model identifier.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ModelPricing {
    pub input_per_million: f64,
    pub output_per_million: f64,
    pub cache_read_per_million: f64,
    pub cache_write_per_million: f64,
    /// Fallback rate when only total `tokens` is recorded without split counts.
    pub blended_per_million: f64,
}

impl ModelPricing {
    pub const fn new(
        input_per_million: f64,
        output_per_million: f64,
        cache_read_per_million: f64,
        cache_write_per_million: f64,
    ) -> Self {
        // Typical coding-agent mix when split counts are unavailable:
        // 25% uncached input, 15% output, 50% cache read, 10% cache write.
        let blended = input_per_million * 0.25
            + output_per_million * 0.15
            + cache_read_per_million * 0.50
            + cache_write_per_million * 0.10;
        Self {
            input_per_million,
            output_per_million,
            cache_read_per_million,
            cache_write_per_million,
            blended_per_million: blended,
        }
    }
}

/// Provenance of a computed USD cost estimate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CostSource {
    /// Computed from split input/output/cache token counts using the embedded catalog.
    Catalog,
    /// Computed from aggregate total `tokens` using a model's blended catalog rate.
    Blended,
    /// Aggregated across a mix of split-token (`catalog`) and `blended` sessions.
    Mixed,
    /// Model is unrecognized or no token usage was recorded.
    Unknown,
}

impl CostSource {
    pub fn as_str(self) -> &'static str {
        match self {
            CostSource::Catalog => "catalog",
            CostSource::Blended => "blended",
            CostSource::Mixed => "mixed",
            CostSource::Unknown => "unknown",
        }
    }
}

/// Estimated cost and its provenance for a session, contributor, or project.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CostEstimate {
    pub cost_usd: Option<f64>,
    pub cost_source: CostSource,
}

/// Round USD to micro-dollar precision (6 decimal places) to avoid float noise.
pub fn round_usd(v: f64) -> f64 {
    (v * 1_000_000.0).round() / 1_000_000.0
}

/// Look up offline per-million-token pricing for a raw or normalized model name.
pub fn lookup(model: &str) -> Option<ModelPricing> {
    let m = normalize_model(model);
    if m.is_empty() {
        return None;
    }

    // Exact normalized model IDs first.
    match m.as_str() {
        // Anthropic Claude 4.x / 5.x
        "claude-opus-4-6" | "claude-opus-4-5" | "claude-opus-5-5" | "claude-opus-5" => {
            return Some(ModelPricing::new(5.0, 25.0, 0.50, 6.25));
        }
        "claude-opus-4-1" | "claude-opus-4" | "claude-3-opus" => {
            return Some(ModelPricing::new(15.0, 75.0, 1.50, 18.75));
        }
        "claude-sonnet-4-6" | "claude-sonnet-4-5" | "claude-sonnet-4" | "claude-3-7-sonnet"
        | "claude-3-5-sonnet" | "claude-fable-5-1" => {
            return Some(ModelPricing::new(3.0, 15.0, 0.30, 3.75));
        }
        "claude-haiku-4-5" => {
            return Some(ModelPricing::new(1.0, 5.0, 0.10, 1.25));
        }
        "claude-3-5-haiku" => {
            return Some(ModelPricing::new(0.80, 4.0, 0.08, 1.00));
        }
        "claude-3-haiku" => {
            return Some(ModelPricing::new(0.25, 1.25, 0.03, 0.30));
        }

        // OpenAI GPT-5 / GPT-4.x / o-series
        "gpt-5" | "gpt-5-codex" | "gpt-5.1" | "gpt-5.1-codex" | "gpt-5.2" | "gpt-5.2-codex"
        | "gpt-5.3-codex" | "gpt-5.4" | "gpt-5.6-sol" => {
            return Some(ModelPricing::new(1.25, 10.0, 0.125, 1.25));
        }
        "gpt-5-mini" | "gpt-5.1-codex-mini" | "gpt-5-codex-mini" => {
            return Some(ModelPricing::new(0.25, 2.0, 0.025, 0.25));
        }
        "gpt-5-nano" => {
            return Some(ModelPricing::new(0.05, 0.40, 0.005, 0.05));
        }
        "gpt-4.1" => return Some(ModelPricing::new(2.0, 8.0, 0.50, 2.0)),
        "gpt-4.1-mini" => return Some(ModelPricing::new(0.40, 1.60, 0.10, 0.40)),
        "gpt-4.1-nano" => return Some(ModelPricing::new(0.10, 0.40, 0.025, 0.10)),
        "gpt-4o" => return Some(ModelPricing::new(2.50, 10.0, 1.25, 2.50)),
        "gpt-4o-mini" => return Some(ModelPricing::new(0.15, 0.60, 0.075, 0.15)),
        "o3" | "o3-2025-04-16" => return Some(ModelPricing::new(2.0, 8.0, 0.50, 2.0)),
        "o3-mini" | "o4-mini" => return Some(ModelPricing::new(1.10, 4.40, 0.275, 1.10)),
        "o1" => return Some(ModelPricing::new(15.0, 60.0, 7.50, 15.0)),

        // Google Gemini
        "gemini-2.5-pro" | "gemini-3-pro" | "gemini-3.0-pro" | "gemini-3.5-pro" => {
            return Some(ModelPricing::new(1.25, 10.0, 0.3125, 1.25));
        }
        "gemini-2.5-flash" | "gemini-3-flash" | "gemini-3.0-flash" | "gemini-3.5-flash" => {
            return Some(ModelPricing::new(0.30, 2.50, 0.075, 0.30));
        }
        "gemini-2.5-flash-lite" | "gemini-2.0-flash" => {
            return Some(ModelPricing::new(0.10, 0.40, 0.025, 0.10));
        }

        // DeepSeek
        "deepseek-chat" | "deepseek-v3" | "deepseek-v3.1" | "deepseek-v3.2" => {
            return Some(ModelPricing::new(0.27, 1.10, 0.07, 0.27));
        }
        "deepseek-reasoner" | "deepseek-r1" => {
            return Some(ModelPricing::new(0.55, 2.19, 0.14, 0.55));
        }

        // Alibaba Qwen
        "qwen3-coder" | "qwen3-coder-plus" | "qwen2.5-coder-32b" => {
            return Some(ModelPricing::new(0.40, 1.60, 0.10, 0.40));
        }
        "qwen3-max" | "qwen-max" => {
            return Some(ModelPricing::new(1.20, 6.0, 0.30, 1.20));
        }
        "qwen-plus" => return Some(ModelPricing::new(0.40, 1.20, 0.10, 0.40)),

        // Moonshot Kimi
        "kimi-k2" | "kimi-k2.5" | "kimi-k2-0905" | "kimi-k3" => {
            return Some(ModelPricing::new(0.60, 2.50, 0.15, 0.60));
        }

        // xAI Grok
        "grok-4" | "grok-3" | "grok-5" | "grok-5-code" => {
            return Some(ModelPricing::new(3.0, 15.0, 0.75, 3.0));
        }
        "grok-code-fast-1" | "grok-4-fast" | "grok-3-mini" => {
            return Some(ModelPricing::new(0.20, 1.50, 0.05, 0.20));
        }

        // Mistral
        "codestral" | "devstral" | "devstral-small" | "devstral-medium" => {
            return Some(ModelPricing::new(0.30, 0.90, 0.075, 0.30));
        }
        "mistral-large" => return Some(ModelPricing::new(2.0, 6.0, 0.50, 2.0)),

        // Zhipu GLM / MiniMax
        "glm-4.5" | "glm-4.6" | "glm-4.7" => return Some(ModelPricing::new(0.60, 2.20, 0.11, 0.60)),
        "minimax-m2" | "minimax-m2.5" => return Some(ModelPricing::new(0.30, 1.20, 0.03, 0.30)),

        _ => {}
    }

    // normalize_model already strips release dates, preview tags and aliases.
    // Only a catalog entry can establish a price for the remaining model ID.
    None
}

/// Estimate USD cost for a single session: prefer tool-reported `cost_usd`
/// when present, otherwise use split `token_breakdown` with catalog rates,
/// falling back to the model's blended rate when only aggregate `tokens` exists.
pub fn estimate_session(s: &Session) -> CostEstimate {
    if let Some(reported) = s.cost_usd.filter(|c| c.is_finite() && *c > 0.0) {
        return CostEstimate {
            cost_usd: Some(round_usd(reported)),
            cost_source: CostSource::Catalog,
        };
    }

    let Some(p) = lookup(&s.model) else {
        return CostEstimate {
            cost_usd: None,
            cost_source: CostSource::Unknown,
        };
    };

    if let Some(tb) = s.token_breakdown.filter(|b| !b.is_empty()) {
        let input = tb.input.max(0) as f64;
        let output = (tb.output + tb.reasoning + tb.tool).max(0) as f64;
        let cache_read = tb.cache_read.max(0) as f64;
        let cache_write = tb.cache_write.max(0) as f64;
        let usd = (input * p.input_per_million
            + output * p.output_per_million
            + cache_read * p.cache_read_per_million
            + cache_write * p.cache_write_per_million)
            / 1_000_000.0;
        CostEstimate {
            cost_usd: Some(round_usd(usd)),
            cost_source: CostSource::Catalog,
        }
    } else if s.tokens > 0 {
        let usd = (s.tokens as f64) * p.blended_per_million / 1_000_000.0;
        CostEstimate {
            cost_usd: Some(round_usd(usd)),
            cost_source: CostSource::Blended,
        }
    } else {
        CostEstimate {
            cost_usd: None,
            cost_source: CostSource::Unknown,
        }
    }
}

/// Accumulates multiple session cost estimates into a contributor or project total.
#[derive(Debug, Default, Clone, Copy)]
pub struct CostAccumulator {
    total_usd: f64,
    has_catalog: bool,
    has_blended: bool,
    has_any_cost: bool,
}

impl CostAccumulator {
    pub fn add(&mut self, est: CostEstimate) {
        if let Some(usd) = est.cost_usd {
            self.total_usd += usd;
            self.has_any_cost = true;
            match est.cost_source {
                CostSource::Catalog => self.has_catalog = true,
                CostSource::Blended => self.has_blended = true,
                CostSource::Mixed => {
                    self.has_catalog = true;
                    self.has_blended = true;
                }
                CostSource::Unknown => {}
            }
        }
    }

    pub fn finish(&self) -> CostEstimate {
        if !self.has_any_cost {
            return CostEstimate {
                cost_usd: None,
                cost_source: CostSource::Unknown,
            };
        }
        let cost_source = match (self.has_catalog, self.has_blended) {
            (true, true) => CostSource::Mixed,
            (true, false) => CostSource::Catalog,
            (false, true) => CostSource::Blended,
            (false, false) => CostSource::Unknown,
        };
        CostEstimate {
            cost_usd: Some(round_usd(self.total_usd)),
            cost_source,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Src, TokenBreakdown};

    fn base_session(model: &str, tokens: i64) -> Session {
        Session::basic(
            Src::Claude,
            "s1".into(),
            model.into(),
            100,
            200,
            tokens,
            None,
            1,
            false,
            true,
            None,
        )
    }

    #[test]
    fn split_token_pricing_uses_catalog_rates() {
        let mut s = base_session("us.anthropic.claude-sonnet-4-5-20250929-v1:0", 1_600_000);
        s.token_breakdown = Some(TokenBreakdown {
            input: 100_000,       // $0.30
            output: 100_000,      // $1.50
            cache_read: 1_000_000, // $0.30
            cache_write: 400_000, // $1.50
            reasoning: 0,
            tool: 0,
        });
        let est = estimate_session(&s);
        assert_eq!(est.cost_source, CostSource::Catalog);
        assert_eq!(est.cost_usd, Some(3.6));
    }

    #[test]
    fn tool_reported_cost_takes_precedence() {
        let mut s = base_session("", 2445);
        s.cost_usd = Some(0.05);
        let est = estimate_session(&s);
        assert_eq!(est.cost_source, CostSource::Catalog);
        assert_eq!(est.cost_usd, Some(0.05));
    }

    #[test]
    fn total_only_session_falls_back_to_blended_rate() {
        let s = base_session("claude-sonnet-4-5", 1_000_000);
        let est = estimate_session(&s);
        assert_eq!(est.cost_source, CostSource::Blended);
        let p = lookup("claude-sonnet-4-5").unwrap();
        assert_eq!(est.cost_usd, Some(round_usd(p.blended_per_million)));
    }

    #[test]
    fn unknown_model_returns_none_without_error() {
        let s = base_session("mystery-local-model-99b", 500_000);
        let est = estimate_session(&s);
        assert_eq!(est.cost_source, CostSource::Unknown);
        assert_eq!(est.cost_usd, None);
    }

    #[test]
    fn accumulator_combines_catalog_and_blended_as_mixed() {
        let mut acc = CostAccumulator::default();
        acc.add(CostEstimate {
            cost_usd: Some(1.25),
            cost_source: CostSource::Catalog,
        });
        acc.add(CostEstimate {
            cost_usd: Some(0.75),
            cost_source: CostSource::Blended,
        });
        acc.add(CostEstimate {
            cost_usd: None,
            cost_source: CostSource::Unknown,
        });
        let total = acc.finish();
        assert_eq!(total.cost_source, CostSource::Mixed);
        assert_eq!(total.cost_usd, Some(2.0));
    }

    #[test]
    fn unlisted_variants_do_not_inherit_another_models_price() {
        for name in ["gpt-50", "gpt-5-custom-local", "deepseek-private", "claude-opus-unlisted"] {
            assert_eq!(estimate_session(&base_session(name, 1_000_000)).cost_usd, None, "{name}");
        }
        assert_eq!(lookup("gemini-2.5-pro-preview-05-06"), lookup("gemini-2.5-pro"));
        assert!(lookup("gemini-2.5-pro").is_some());
    }
}
