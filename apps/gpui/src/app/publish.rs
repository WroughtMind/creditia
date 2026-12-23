use super::{Creditia, Panel};
use crate::Language;
use crate::material::{Palette, ShellLabel};
use crate::ui_controls::toggle_button;
use creditia_desktop_service as service;
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::component::{ActiveTheme, Disableable};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use std::collections::BTreeSet;

pub(super) struct PublishAuditState {
    pub project_id: String,
    pub loading: bool,
    pub publishing: bool,
    pub report: Option<service::PrivacyReport>,
    pub hidden: BTreeSet<service::PrivacyCategory>,
    pub error: Option<String>,
    pub generation: u64,
}

impl PublishAuditState {
    pub(super) fn loading(project_id: String, generation: u64) -> Self {
        Self {
            project_id,
            loading: true,
            publishing: false,
            report: None,
            hidden: BTreeSet::new(),
            error: None,
            generation,
        }
    }

    pub(super) fn apply_report(&mut self, report: service::PrivacyReport) {
        self.loading = false;
        self.hidden = report.risky_categories();
        self.report = Some(report);
        self.error = None;
    }

    pub(super) fn toggle_category(&mut self, cat: service::PrivacyCategory) {
        if !self.hidden.remove(&cat) {
            self.hidden.insert(cat);
        }
        self.error = None;
    }
}

pub(super) fn category_label(cat: service::PrivacyCategory, language: &Language) -> &'static str {
    match cat {
        service::PrivacyCategory::Titles => language.text("PR / 提交标题", "PR / commit titles"),
        service::PrivacyCategory::Paths => language.text("文件路径", "File paths"),
        service::PrivacyCategory::People => language.text("人名", "People's names"),
        service::PrivacyCategory::Hours => language.text(
            "工作时间（会话起止、作息图）",
            "Working hours (session times, punch card)",
        ),
        service::PrivacyCategory::Repos => language.text("仓库地址", "Repository URLs"),
    }
}

pub(super) fn risk_kind_label(kind: service::RiskKind, language: &Language) -> &'static str {
    match kind {
        service::RiskKind::Key => language.text("像是密钥", "Looks like a secret key"),
        service::RiskKind::Credential => language.text("地址里带账号密码", "URL with credentials"),
        service::RiskKind::Email => language.text("邮箱", "Email address"),
        service::RiskKind::LocalPath => language.text("本机路径", "Local path"),
        service::RiskKind::InternalHost => language.text("内网地址", "Internal host"),
    }
}

impl Creditia {
    pub(super) fn open_publish_audit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.fixture || self.operation_busy || self.job_busy {
            return;
        }
        let Some(id) = self.settings_id().cloned() else {
            return;
        };
        self.settings_project = Some(id.clone());
        self.publish_generation = self.publish_generation.wrapping_add(1);
        let generation = self.publish_generation;
        self.publish_state = Some(PublishAuditState::loading(id.clone(), generation));
        self.open_panel(Panel::Publish, window, cx);
        self.publish_task = Some(cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move { service::privacy_audit(id) })
                .await;
            let _ = this.update(cx, |view, cx| {
                let Some(state) = view.publish_state.as_mut() else {
                    return;
                };
                if state.generation != generation {
                    return;
                }
                match result {
                    Ok(report) => state.apply_report(report),
                    Err(error) => {
                        state.loading = false;
                        state.error = Some(crate::ui_reports::failure(
                            &error,
                            &view.preferences.language,
                        ));
                    }
                }
                cx.notify();
            });
        }));
    }

    pub(super) fn toggle_publish_category(
        &mut self,
        cat: service::PrivacyCategory,
        cx: &mut Context<Self>,
    ) {
        if let Some(state) = self.publish_state.as_mut()
            && !state.publishing
        {
            state.toggle_category(cat);
            cx.notify();
        }
    }

    pub(super) fn cancel_publish_audit(&mut self, cx: &mut Context<Self>) {
        let project_id = self
            .publish_state
            .as_ref()
            .map(|state| state.project_id.clone());
        self.publish_generation = self.publish_generation.wrapping_add(1);
        self.publish_task = None;
        self.publish_state = None;
        if let Some(id) = project_id {
            self.settings_project = Some(id);
            self.panel = Some(Panel::Project);
        } else {
            self.panel = None;
        }
        cx.notify();
    }

    pub(super) fn confirm_publish_credits(&mut self, cx: &mut Context<Self>) {
        if self.fixture {
            return;
        }
        let Some(state) = self.publish_state.as_mut() else {
            return;
        };
        if state.loading || state.publishing || state.report.is_none() {
            return;
        }
        state.publishing = true;
        state.error = None;
        let project_id = state.project_id.clone();
        let published_id = project_id.clone();
        let hide_categories: Vec<service::PrivacyCategory> = state.hidden.iter().copied().collect();
        let generation = state.generation;
        self.publish_task = Some(cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(
                    async move { service::publish_credits(project_id, hide_categories) },
                )
                .await;
            let _ = this.update(cx, |view, cx| {
                let Some(state) = view.publish_state.as_mut() else {
                    return;
                };
                if state.generation != generation {
                    return;
                }
                match result {
                    Ok(_) => {
                        view.publish_state = None;
                        view.show_success(
                            view.text("已发布 credits.json", "Published credits.json")
                                .into(),
                            cx,
                        );
                        if view.panel == Some(Panel::Publish) {
                            view.settings_project = Some(published_id);
                            view.panel = Some(Panel::Project);
                        }
                        view.fetch_details(cx);
                    }
                    Err(error) => {
                        state.publishing = false;
                        state.error = Some(crate::ui_reports::failure(
                            &error,
                            &view.preferences.language,
                        ));
                    }
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    pub(super) fn render_publish_panel(
        &self,
        mut body: Div,
        muted: Hsla,
        cx: &mut Context<Self>,
    ) -> Div {
        let palette = Palette::of(cx);
        let warning_color: Hsla = rgb(if palette.dark { 0xF59E0B } else { 0xB45309 }).into();
        let danger_color = cx.theme().danger;
        let Some(state) = &self.publish_state else {
            return body.child(
                div()
                    .text_size(px(12.))
                    .text_color(muted)
                    .child(self.text("没有正在进行的发布审计", "No publish audit in progress")),
            );
        };

        if state.loading {
            return body.child(
                div()
                    .py(px(12.))
                    .text_size(px(13.))
                    .text_color(muted)
                    .child(self.text("正在扫描隐私风险…", "Scanning for privacy risks…")),
            );
        }

        if let Some(report) = &state.report {
            let project_label = match self.preferences.language {
                Language::Zh => format!("将公开：项目名「{}」", report.project),
                Language::En => format!("This makes public: project \"{}\"", report.project),
            };
            body = body
                .child(
                    div()
                        .text_size(px(13.))
                        .font_weight(FontWeight::MEDIUM)
                        .child(project_label),
                )
                .child(div().text_size(px(11.)).text_color(muted).child(self.text(
                    "只含行数、工具、模型、时间与下方开启的类别；不修改本地 .creditia/credits.json，且始终剥离仓库地址中的凭据。",
                    "Only line counts, tools, models, times, and the enabled categories below are written to credits.json. Local .creditia/credits.json is untouched, and repository URL credentials are always stripped.",
                )));

            let exposed_risks = report
                .risks
                .iter()
                .filter(|r| !state.hidden.contains(&r.cat))
                .count();
            if !report.risks.is_empty() {
                let summary_text = if exposed_risks == 0 {
                    match self.preferences.language {
                        Language::Zh => format!(
                            "检测到 {} 项潜在风险，相关类别已默认关闭。",
                            report.risks.len()
                        ),
                        Language::En => format!(
                            "Detected {} potential risk(s); affected categories are hidden by default.",
                            report.risks.len()
                        ),
                    }
                } else {
                    match self.preferences.language {
                        Language::Zh => {
                            format!("注意：当前仍有 {} 项标记风险处于公开状态。", exposed_risks)
                        }
                        Language::En => format!(
                            "Warning: {} flagged risk(s) will be included in the published file.",
                            exposed_risks
                        ),
                    }
                };
                body = body.child(
                    div()
                        .px(px(10.))
                        .py(px(6.))
                        .rounded(px(8.))
                        .border_1()
                        .border_color(if exposed_risks > 0 {
                            warning_color
                        } else {
                            palette.edge
                        })
                        .text_size(px(12.))
                        .text_color(if exposed_risks > 0 {
                            warning_color
                        } else {
                            muted
                        })
                        .child(summary_text),
                );
            }

            for (index, cat) in service::PrivacyCategory::ALL.into_iter().enumerate() {
                let summary = report.cats.get(cat);
                let visible = !state.hidden.contains(&cat);
                let cat_risks: Vec<&service::Risk> =
                    report.risks.iter().filter(|r| r.cat == cat).collect();
                let cat_name = category_label(cat, &self.preferences.language);
                let row_title = if summary.n > 0 {
                    format!("{cat_name} ({})", summary.n)
                } else {
                    format!("{cat_name} (0)")
                };
                let mut card =
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(4.))
                        .p(px(8.))
                        .rounded(px(10.))
                        .border_1()
                        .border_color(if !cat_risks.is_empty() && visible {
                            warning_color
                        } else {
                            palette.edge
                        })
                        .child(
                            toggle_button(
                                ("publish-cat", index),
                                row_title,
                                visible,
                                !state.publishing,
                                cx,
                            )
                            .on_click(cx.listener(
                                move |view, _, _, cx| view.toggle_publish_category(cat, cx),
                            )),
                        );

                if !summary.samples.is_empty() {
                    let sep = self.text("、", ", ");
                    let prefix = self.text("样例：", "Examples: ");
                    card = card.child(
                        div()
                            .px(px(8.))
                            .text_size(px(11.))
                            .text_color(muted)
                            .child(format!("{prefix}{}", summary.samples.join(sep))),
                    );
                }

                for risk in &cat_risks {
                    let kind_text = risk_kind_label(risk.kind, &self.preferences.language);
                    let suffix = if visible {
                        ""
                    } else {
                        self.text("（将隐藏）", " (will be hidden)")
                    };
                    let risk_line = match self.preferences.language {
                        Language::Zh => format!("! {kind_text}：{}{suffix}", risk.text),
                        Language::En => format!("! {kind_text}: {}{suffix}", risk.text),
                    };
                    card = card.child(
                        div()
                            .px(px(8.))
                            .text_size(px(11.))
                            .text_color(if visible { warning_color } else { muted })
                            .child(risk_line),
                    );
                }

                body = body.child(card);
            }
        }

        if let Some(error) = &state.error {
            body = body.child(
                div()
                    .px(px(10.))
                    .py(px(8.))
                    .rounded(px(8.))
                    .border_1()
                    .border_color(danger_color)
                    .text_size(px(12.))
                    .text_color(danger_color)
                    .child(error.clone()),
            );
        }

        let can_publish = !state.loading && !state.publishing && state.report.is_some();
        let publish_label = if state.publishing {
            self.text("正在发布…", "Publishing…")
        } else {
            self.text("发布 credits.json", "Publish credits.json")
        };

        body = body.child(
            div()
                .mt_2()
                .flex()
                .items_center()
                .justify_end()
                .gap_2()
                .child(
                    Button::new("publish-cancel")
                        .ghost()
                        .shell_label(self.text("取消", "Cancel"))
                        .disabled(state.publishing)
                        .on_click(cx.listener(|view, _, _, cx| view.cancel_publish_audit(cx))),
                )
                .child(
                    Button::new("publish-confirm")
                        .primary()
                        .shell_label(publish_label)
                        .disabled(!can_publish)
                        .when(can_publish, |btn| {
                            btn.on_click(
                                cx.listener(|view, _, _, cx| view.confirm_publish_credits(cx)),
                            )
                        }),
                ),
        );

        body
    }
}

#[cfg(test)]
mod tests {
    use super::{PublishAuditState, category_label, risk_kind_label};
    use crate::Language;
    use creditia_desktop_service::{
        CategorySummary, PrivacyCategories, PrivacyCategory, PrivacyReport, Risk, RiskKind,
    };
    use std::collections::BTreeSet;

    #[test]
    fn risky_categories_are_hidden_by_default_and_can_be_toggled() {
        let report = PrivacyReport {
            project: "demo".into(),
            cats: PrivacyCategories {
                titles: CategorySummary {
                    n: 2,
                    samples: vec!["rotate sk-ant…".into()],
                },
                paths: CategorySummary {
                    n: 1,
                    samples: vec!["src/lib.rs".into()],
                },
                people: CategorySummary {
                    n: 1,
                    samples: vec!["Alice".into()],
                },
                hours: CategorySummary {
                    n: 3,
                    samples: vec![],
                },
                repos: CategorySummary {
                    n: 1,
                    samples: vec!["https:…github.com/acme/demo.git".into()],
                },
            },
            risks: vec![
                Risk {
                    cat: PrivacyCategory::Titles,
                    kind: RiskKind::Key,
                    text: "rotate sk-ant…".into(),
                },
                Risk {
                    cat: PrivacyCategory::Repos,
                    kind: RiskKind::Credential,
                    text: "https:…github.com/acme/demo.git".into(),
                },
            ],
        };

        let mut state = PublishAuditState::loading("proj-1".into(), 1);
        state.apply_report(report);
        assert!(!state.loading);
        assert_eq!(
            state.hidden,
            BTreeSet::from([PrivacyCategory::Titles, PrivacyCategory::Repos])
        );

        // User can override default hidden categories.
        state.toggle_category(PrivacyCategory::Repos);
        assert!(!state.hidden.contains(&PrivacyCategory::Repos));
        state.toggle_category(PrivacyCategory::Hours);
        assert!(state.hidden.contains(&PrivacyCategory::Hours));
    }

    #[test]
    fn all_categories_and_risk_kinds_have_localized_labels() {
        for lang in [Language::Zh, Language::En] {
            for cat in PrivacyCategory::ALL {
                assert!(!category_label(cat, &lang).is_empty());
            }
            for kind in [
                RiskKind::Key,
                RiskKind::Credential,
                RiskKind::Email,
                RiskKind::LocalPath,
                RiskKind::InternalHost,
            ] {
                assert!(!risk_kind_label(kind, &lang).is_empty());
            }
        }
    }
}
