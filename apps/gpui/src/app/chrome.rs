use super::{
    Analyze, CancelAnalysis, CancelCurrent, CancelExport, CloseWindow, CopyArchive, Creditia,
    CycleAppearance, ExportArtwork, ExportHistory, Fixture, FocusArtwork, FullScreen, HideApp,
    HideOthers, MinimizeWindow, NextLayout, NextPiece, NextStyle, OpenBoosterPack, OpenDocs,
    OpenProject, OpenReleases, OpenVibeReplay, Panel, Play, PreviousLayout, PreviousPiece, PreviousStyle, ProjectSettings, Quit,
    Refresh, Replay, ReportIssue, ResetZoom, RevealProject, Roam, Settings, ShowAll, ShowShortcuts,
    SwitchProject, ToggleLanguage, ToggleMotion, Wall, ZoomIn, ZoomOut, write_performance_event,
};
use crate::live_mark::MarkStatus;
use crate::material::Palette;
use crate::ui_controls::icon_button;
use crate::{Appearance, Language, Preferences, renderer};
use creditia_desktop_service as service;
use gpui_kit::component::button::{Button, ButtonVariants};
use gpui_kit::component::{Disableable, Selectable, Theme, ThemeMode};
use gpui_kit::prelude::FluentBuilder;
use gpui_kit::*;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

impl Creditia {
    pub(super) fn window_activity(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.fixture {
            crate::platform_ui::refresh_system_motion(cx);
        }
        let active = window.is_window_active() && self.window_visible;
        if let Some(background) = &self.background {
            background.set_active(active);
        }
        if !active {
            self.roam_motion.stop();
            self.hover = None;
            self.hovered_tile = None;
            self.drag = None;
            self.drag_hover_format = None;
            self.dock_motion.reset();
            if let Some(control) = &self.animation_control {
                control.set_visible(false);
                control.pause();
            }
            if let Some(play) = &mut self.playback
                && play.playing
                && !play.suspended
            {
                play.suspended = true;
            }
        }
        if telemetry_enabled() {
            let mut state = self.diagnostic_state();
            state["active"] = json!(active);
            state["visible"] = json!(self.window_visible);
            state["viewport_ready"] = json!(false);
            if state["animation"].is_object() {
                state["animation"]["visible"] = json!(active && self.panel.is_none());
            }
            write_performance_event(
                json!({"event":"visibility","visible":self.window_visible,"active":active,"state":state}),
            );
            self.telemetry_state = None;
        }
        cx.notify();
    }

    pub(super) fn activity_age(&self) -> Duration {
        if self.fixture && !self.benchmark {
            Duration::from_secs(3)
        } else {
            self.activity_since
                .map(|since| since.elapsed())
                .unwrap_or_default()
        }
    }

    pub(super) fn sync_activity(&mut self, cx: &mut Context<Self>) {
        let busy = self.loading || self.job_busy || self.automatic_job.is_some();
        if busy && self.activity_since.is_none() {
            self.activity_since = Some(Instant::now());
            let executor = cx.background_executor().clone();
            self.activity_task = Some(cx.spawn(async move |this, cx| {
                executor.timer(Duration::from_millis(300)).await;
                if this.update(cx, |_, cx| cx.notify()).is_err() {
                    return;
                }
                executor.timer(Duration::from_millis(1700)).await;
                let _ = this.update(cx, |_, cx| cx.notify());
            }));
        } else if !busy {
            self.activity_since = None;
            self.activity_task = None;
        }
    }

    pub(super) fn toggle_language(
        &mut self,
        _: &ToggleLanguage,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.preferences.language = match self.preferences.language {
            Language::Zh => Language::En,
            Language::En => Language::Zh,
        };
        let language = self.preferences.language.clone();
        self.search_input.update(cx, |input, cx| {
            input.set_placeholder(language.text("搜索项目", "Search projects"), window, cx)
        });
        self.sign_input.update(cx, |input, cx| {
            input.set_placeholder(language.text("署名", "Signature"), window, cx)
        });
        self.persist();
        install_menus(&self.preferences.language, cx);
        if self.selected.as_deref() == Some("__all__") && !self.fixture {
            self.show_all_projects(cx);
        } else {
            self.rebuild_preserving_view(cx);
        }
    }

    pub(super) fn cycle_appearance(
        &mut self,
        _: &CycleAppearance,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.preferences.appearance = match self.preferences.appearance {
            Appearance::System => Appearance::Light,
            Appearance::Light => Appearance::Dark,
            Appearance::Dark => Appearance::System,
        };
        apply_appearance(&self.preferences.appearance, window, cx);
        self.persist();
        cx.notify();
    }

    pub(super) fn toggle_motion(
        &mut self,
        _: &ToggleMotion,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.preferences.reduced_motion = !self.preferences.reduced_motion;
        self.reduced_motion = self.preferences.reduced_motion
            || (!self.fixture && crate::platform_ui::system_reduced_motion(cx).unwrap_or(false));
        cx.set_reduce_motion(self.reduced_motion);
        self.stop_playback(cx);
        if self.reduced_motion {
            self.focus_transition = None;
            self.panel_tween = None;
            self.card_enter_motion.clear();
            self.tile_layout_motion.clear();
            self.dock_motion.reset();
            if self.panel_closing {
                self.panel_closing = false;
                self.panel = None;
            }
        }
        self.persist();
        cx.notify();
    }

    pub(super) fn sync_reduced_motion(&mut self, cx: &mut Context<Self>) {
        let reduced = self.preferences.reduced_motion
            || (!self.fixture && crate::platform_ui::system_reduced_motion(cx).unwrap_or(false));
        // Kit also observes OS settings. Keep its effective value in sync even
        // when an OS change does not change our app-or-system preference.
        if cx.reduce_motion() != reduced {
            cx.set_reduce_motion(reduced);
        }
        if reduced != self.reduced_motion {
            self.reduced_motion = reduced;
            if reduced {
                self.stop_playback(cx);
                self.focus_transition = None;
                self.panel_tween = None;
                self.card_enter_motion.clear();
                self.tile_layout_motion.clear();
                self.dock_motion.reset();
                if self.panel_closing {
                    self.panel_closing = false;
                    self.panel = None;
                }
            }
        }
    }

    pub(super) fn update_platform_chrome(&mut self, window: &mut Window) {
        if !self.fixture {
            if crate::platform_ui::dynamic_logo_supported()
                && let Err(error) = self.platform_ui.apply_logo(window, &self.preferences.logo)
                && self.platform_error.as_ref() != Some(&error)
            {
                self.notice = Some(error.clone());
                self.platform_error = Some(error);
            }
            if crate::platform_ui::progress_supported() {
                let progress = if self.error.is_some() {
                    crate::platform_ui::Progress::Error
                } else if self.job_busy || self.automatic_job.is_some() {
                    self.progress
                        .as_ref()
                        .and_then(analysis_fraction)
                        .map(crate::platform_ui::Progress::Fraction)
                        .unwrap_or(crate::platform_ui::Progress::Indeterminate)
                } else if self.export_stage.is_some() {
                    crate::platform_ui::Progress::Indeterminate
                } else {
                    crate::platform_ui::Progress::None
                };
                if let Err(error) = self.platform_ui.set_progress(window, progress)
                    && self.platform_error.as_ref() != Some(&error)
                {
                    self.notice = Some(error.clone());
                    self.platform_error = Some(error);
                }
            }
        }
    }

    pub(super) fn render_chrome(
        &mut self,
        palette: Palette,
        delayed_job: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> (AnyElement, AnyElement) {
        let glass_shadow = palette.shadows();
        let title = if self.selected.as_deref() == Some("__all__") {
            self.text("全部项目", "All projects").to_string()
        } else {
            self.current()
                .map(|p| p.name.clone())
                .unwrap_or_else(|| self.text("项目作品库", "Project library").into())
        };
        let style_dot = self
            .style()
            .and_then(|style| style["dot"].as_str())
            .map(style_dot);
        let style_name = self
            .style()
            .and_then(|s| {
                s[if self.preferences.language == Language::En {
                    "en"
                } else {
                    "name"
                }]
                .as_str()
            })
            .unwrap_or(self.text("风格", "Style"))
            .to_string();
        let tools = self.render_toolbar_tools(palette, glass_shadow.clone(), cx);
        let mark = if self.preferences.logo == "star" {
            self.live_mark.render(
                MarkStatus {
                    progress: self.progress.as_ref().and_then(analysis_fraction),
                    busy: self.loading || self.job_busy || self.automatic_job.is_some(),
                    error: self.error.is_some(),
                },
                self.reduced_motion,
                20.,
                window,
                cx,
            )
        } else if matches!(self.preferences.logo.as_str(), "star-mono" | "mono") {
            svg()
                .data(self.logo_image.bytes())
                .w(px(20.))
                .h(px(20.))
                .text_color(palette.ink)
                .into_any_element()
        } else {
            crate::image_assets::track(&self.logo_image, window, cx);
            img(self.logo_image.clone())
                .w(px(20.))
                .h(px(20.))
                .into_any_element()
        };
        let toolbar = div()
            .h(px(60.))
            .flex_shrink_0()
            .flex()
            .items_center()
            .gap_2()
            .pl(px(if cfg!(target_os = "macos") { 84. } else { 58. }))
            .pr_4()
            .child(
                self.surface_anchors
                    .wrap(
                        "project-trigger",
                        Button::new("switch-project")
                            .ghost()
                            .min_w_0()
                            .flex_shrink_1()
                            .h(px(32.))
                            .pl(px(8.))
                            .pr(px(10.))
                            .rounded(px(10.))
                            .accessibility_label(title.clone())
                            .tooltip(self.mark_tooltip.clone())
                            .child(
                                div()
                                    .flex()
                                    .min_w_0()
                                    .items_center()
                                    .gap(px(8.))
                                    .text_size(px(15.))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(mark)
                                    .child(div().max_w(px(340.)).min_w_0().truncate().child(title))
                                    .child(
                                        crate::ui_icons::icon("updown").text_color(palette.faint),
                                    ),
                            )
                            .on_click(cx.listener(|view, _, window, cx| {
                                view.open_panel(Panel::Projects, window, cx)
                            })),
                    )
                    .min_w_0()
                    .flex_shrink_1(),
            )
            .when(delayed_job, |toolbar| {
                toolbar.child(self.analysis_progress(cx))
            })
            .child(div().flex_1())
            .child(tools);
        let toolbar = if self.focused {
            let title = self
                .current_tile()
                .and_then(|tile| self.piece(&tile.spec.piece))
                .and_then(|piece| {
                    piece[if self.preferences.language == Language::En {
                        "en"
                    } else {
                        "name"
                    }]
                    .as_str()
                })
                .unwrap_or("");
            div()
                .h(px(60.))
                .flex_shrink_0()
                .flex()
                .items_center()
                .gap_2()
                .pl(px(if cfg!(target_os = "macos") { 94. } else { 60. }))
                .pr_4()
                .child(
                    div()
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_size(px(15.))
                        .child(title.to_string()),
                )
                .when(delayed_job, |toolbar| {
                    toolbar.child(self.analysis_progress(cx))
                })
                .child(div().flex_1())
                .when(!self.export_workspace_open(), |toolbar| {
                    toolbar.child(self.zoom_controls(cx))
                })
                .child(
                    icon_button(
                        "focus-close-top",
                        "close",
                        self.text("返回展览", "Return to exhibition"),
                    )
                    .bg(palette.glass)
                    .on_click(cx.listener(|view, _, _, cx| view.close_focus(cx))),
                )
                .into_any_element()
        } else {
            toolbar.into_any_element()
        };
        let controls = self.render_view_controls(palette, glass_shadow, style_dot, style_name, cx);
        (toolbar, controls)
    }

    fn render_toolbar_tools(
        &self,
        palette: Palette,
        glass_shadow: Vec<BoxShadow>,
        cx: &mut Context<Self>,
    ) -> Div {
        let fg = palette.ink;
        let muted = palette.soft;
        let border = palette.edge;
        let selected = palette.selected;
        let mut tools = div()
            .flex()
            .flex_shrink_0()
            .items_center()
            .h(px(40.))
            .gap(px(2.))
            .p(px(3.))
            .rounded_full()
            .relative()
            .shadow(glass_shadow)
            .child(crate::material::surface(
                self.backdrop_image.clone(),
                palette.glass,
                20.,
                palette,
            ))
            .border_1()
            .border_color(border);
        let group = self.group();
        let group = if group == "auto" {
            self.resolved_group.as_deref().unwrap_or("tool")
        } else {
            group.as_str()
        };
        for (id, label) in [
            ("tool", self.text("按工具", "By tool")),
            ("model", self.text("按模型", "By model")),
        ] {
            if self.has_models == Some(false) {
                continue;
            }
            let element = match id {
                "auto" => "group-auto",
                "tool" => "group-tool",
                _ => "group-model",
            };
            tools = tools.child(
                Button::new(element)
                    .ghost()
                    .accessibility_label(label)
                    .h(px(32.))
                    .px(px(11.))
                    .rounded_full()
                    .text_color(muted)
                    .selected(group == id)
                    .toggled(group == id)
                    .when(group == id, |b| b.bg(selected).text_color(fg))
                    .child(
                        div()
                            .text_size(px(12.))
                            .font_weight(if group == id {
                                FontWeight::MEDIUM
                            } else {
                                FontWeight::NORMAL
                            })
                            .child(label),
                    )
                    .on_click(cx.listener(move |view, _, _, cx| view.set_group(id, cx))),
            );
        }
        if self.has_models != Some(false) {
            tools = tools.child(div().w(px(1.)).h(px(16.)).mx(px(4.)).bg(border));
        }
        tools = tools
            .child(
                icon_button("wall", "wall", self.text("展墙", "Wall"))
                    .text_color(muted)
                    .toggled(self.preferences.view == "wall" && !self.focused)
                    .when(self.preferences.view == "wall" && !self.focused, |b| {
                        b.bg(selected).text_color(fg)
                    })
                    .on_click(cx.listener(|view, _, _, cx| view.set_view("wall", cx))),
            )
            .child(
                icon_button("roam", "roam", self.text("漫游", "Roam"))
                    .text_color(muted)
                    .toggled(self.preferences.view == "roam" && !self.focused)
                    .when(self.preferences.view == "roam" && !self.focused, |b| {
                        b.bg(selected).text_color(fg)
                    })
                    .on_click(cx.listener(|view, _, _, cx| view.set_view("roam", cx))),
            )
            .child(div().w(px(1.)).h(px(16.)).mx(px(4.)).bg(border))
            .child(
                icon_button(
                    "vibe-replay",
                    "sparkle",
                    self.text("Vibe Replay 年度回顾", "Vibe Replay"),
                )
                .text_color(muted)
                .disabled(self.raw.is_none() || self.ceremonial_busy.is_some())
                .on_click(cx.listener(|view, _, _, cx| view.launch_ceremonial("vibe", cx))),
            )
            .child(
                icon_button(
                    "booster-pack",
                    "pack",
                    self.text("Booster Pack 纪念卡包", "Booster Pack"),
                )
                .text_color(muted)
                .disabled(self.raw.is_none() || self.ceremonial_busy.is_some())
                .on_click(cx.listener(|view, _, _, cx| view.launch_ceremonial("pack", cx))),
            )
            .child(div().w(px(1.)).h(px(16.)).mx(px(4.)).bg(border))
            .child(
                Button::new("toolbar-language")
                    .ghost()
                    .w(px(32.))
                    .h(px(32.))
                    .p_0()
                    .rounded_full()
                    .text_color(muted)
                    .child(
                        div()
                            .text_size(px(12.))
                            .font_weight(FontWeight::NORMAL)
                            .child(if self.preferences.language == Language::En {
                                "EN"
                            } else {
                                "中"
                            }),
                    )
                    .accessibility_label(self.text("切换到英文", "Switch to Chinese"))
                    .tooltip(self.text("切换到英文", "Switch to Chinese"))
                    .on_click(cx.listener(|view, _, window, cx| {
                        view.toggle_language(&ToggleLanguage, window, cx)
                    })),
            )
            .child(
                self.surface_anchors.wrap(
                    "settings-trigger",
                    icon_button("settings", "gear", self.text("设置", "Settings"))
                        .text_color(muted)
                        .on_click(cx.listener(|view, _, window, cx| {
                            view.open_panel(Panel::Settings, window, cx)
                        })),
                ),
            );
        tools
    }

    fn render_view_controls(
        &self,
        palette: Palette,
        glass_shadow: Vec<BoxShadow>,
        style_dot: Option<Arc<Image>>,
        style_name: String,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let muted = palette.soft;
        let border = palette.edge;
        let mut controls = div()
            .id("view-controls")
            .occlude()
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|view, _, _, cx| {
                    view.drag = None;
                    cx.stop_propagation();
                }),
            )
            .on_mouse_up(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .absolute()
            .left_0()
            .right_0()
            .bottom(px(18.))
            .h(px(40.))
            .flex()
            .items_center()
            .gap_1()
            .px(px(18.))
            .child(
                div()
                    .flex()
                    .items_center()
                    .h(px(40.))
                    .p(px(3.))
                    .rounded_full()
                    .relative()
                    .shadow(glass_shadow)
                    .child(crate::material::surface(
                        self.backdrop_image.clone(),
                        palette.glass,
                        20.,
                        palette,
                    ))
                    .border_1()
                    .border_color(border)
                    .child(
                        icon_button(
                            "style-previous",
                            "prev",
                            self.text("上一种风格", "Previous style"),
                        )
                        .text_color(muted)
                        .on_click(cx.listener(|view, _, _, cx| view.step_style(-1, cx))),
                    )
                    .child(
                        self.surface_anchors.wrap(
                            "style-trigger",
                            Button::new("styles")
                                .ghost()
                                .h(px(32.))
                                .pl(px(6.))
                                .pr(px(12.))
                                .rounded_full()
                                .accessibility_label(style_name.clone())
                                .child(
                                    div()
                                        .flex()
                                        .items_center()
                                        .gap(px(9.))
                                        .text_size(px(13.))
                                        .font_weight(FontWeight::MEDIUM)
                                        .when_some(style_dot, |row, dot| {
                                            let ring = self.style_progress().map(|progress| {
                                                style_progress_ring(progress, palette.dark)
                                            });
                                            row.child(
                                                div()
                                                    .relative()
                                                    .w(px(22.))
                                                    .h(px(22.))
                                                    .flex()
                                                    .items_center()
                                                    .justify_center()
                                                    .child(img(dot).w(px(18.)).h(px(18.)))
                                                    .when_some(ring, |slot, ring_img| {
                                                        slot.child(
                                                            div()
                                                                .absolute()
                                                                .inset(px(-2.))
                                                                .w(px(26.))
                                                                .h(px(26.))
                                                                .child(
                                                                    img(ring_img)
                                                                        .w(px(26.))
                                                                        .h(px(26.)),
                                                                ),
                                                        )
                                                    }),
                                            )
                                        })
                                        .child(style_name)
                                        .child(crate::ui_icons::icon("updown").text_color(muted)),
                                )
                                .on_click(cx.listener(|view, _, window, cx| {
                                    view.open_panel(Panel::Styles, window, cx)
                                })),
                        ),
                    )
                    .child(
                        icon_button("style-next", "next", self.text("下一种风格", "Next style"))
                            .text_color(muted)
                            .on_click(cx.listener(|view, _, _, cx| view.step_style(1, cx))),
                    ),
            )
            .child(self.surface_anchors.wrap(
                "pieces-trigger",
                icon_button("pieces", "more", self.text("作品", "Artworks")).on_click(
                    cx.listener(|view, _, window, cx| view.open_panel(Panel::Pieces, window, cx)),
                ),
            ));
        if self.preferences.view == "roam" && !self.focused {
            controls = controls
                .child(div().flex_1())
                .children(self.render_key_hints(HintMode::Roam, cx))
                .child(div().flex_1())
                .child(self.zoom_controls(cx));
        } else if !self.focused {
            controls = controls
                .child(div().flex_1())
                .children(self.render_key_hints(HintMode::Wall, cx));
        }
        if self.focused {
            self.focus_controls(cx)
        } else {
            controls.into_any_element()
        }
    }

    pub(super) fn render_key_hints(
        &self,
        mode: HintMode,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let bar = key_hints_for_mode(
            mode,
            self.viewport_size.0,
            platform_modifier(),
            &self.preferences.language,
        )?;
        let p = Palette::of(cx);
        let shortcuts_tip = format!(
            "{} (?)",
            self.text("键盘快捷键", "Keyboard shortcuts")
        );
        let mut pill = div()
            .id("key-hints")
            .relative()
            .flex()
            .flex_shrink_0()
            .items_center()
            .h(px(34.))
            .pl(px(if bar.hints.is_empty() { 4. } else { 12. }))
            .pr(px(4.))
            .gap(px(10.))
            .rounded_full()
            .border_1()
            .border_color(p.edge)
            .shadow(p.shadows())
            .child(crate::material::surface(
                self.backdrop_image.clone(),
                p.glass,
                17.,
                p,
            ));
        for hint in bar.hints {
            pill = pill.child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(5.))
                    .text_size(px(11.))
                    .child(
                        div()
                            .px(px(5.))
                            .py(px(1.))
                            .rounded(px(5.))
                            .bg(p.selected)
                            .border_1()
                            .border_color(p.edge)
                            .text_color(p.ink)
                            .font_weight(FontWeight::MEDIUM)
                            .child(hint.key),
                    )
                    .child(div().text_color(p.soft).child(hint.label)),
            );
        }
        pill = pill.child(
            Button::new("shortcut-hints-trigger")
                .ghost()
                .w(px(26.))
                .h(px(26.))
                .p_0()
                .rounded_full()
                .text_color(p.soft)
                .accessibility_label(shortcuts_tip.clone())
                .tooltip(shortcuts_tip)
                .child(
                    div()
                        .text_size(px(12.))
                        .font_weight(FontWeight::MEDIUM)
                        .child("?"),
                )
                .on_click(cx.listener(|view, _, window, cx| {
                    view.open_panel(Panel::Shortcuts, window, cx)
                })),
        );
        Some(pill.into_any_element())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum HintMode {
    Wall,
    Roam,
    Focus,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct KeyHint {
    pub(super) key: String,
    pub(super) label: &'static str,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct KeyHintBar {
    pub(super) hints: Vec<KeyHint>,
}

pub(super) fn key_hints_for_mode(
    mode: HintMode,
    viewport_width: f32,
    modifier: &str,
    language: &Language,
) -> Option<KeyHintBar> {
    let max_hints = match mode {
        HintMode::Wall => {
            if viewport_width < 460. {
                return None;
            } else if viewport_width < 600. {
                0
            } else if viewport_width < 760. {
                1
            } else if viewport_width < 960. {
                2
            } else {
                3
            }
        }
        HintMode::Roam => {
            if viewport_width < 640. {
                return None;
            } else if viewport_width < 760. {
                0
            } else if viewport_width < 920. {
                1
            } else if viewport_width < 1120. {
                2
            } else {
                3
            }
        }
        HintMode::Focus => {
            if viewport_width < 680. {
                return None;
            } else if viewport_width < 820. {
                0
            } else if viewport_width < 980. {
                1
            } else if viewport_width < 1180. {
                2
            } else {
                3
            }
        }
    };
    let all: Vec<KeyHint> = match mode {
        HintMode::Wall => vec![
            KeyHint {
                key: "↑↓".into(),
                label: language.text("选择", "Select"),
            },
            KeyHint {
                key: format_shortcut_key("enter", modifier),
                label: language.text("聚焦", "Focus"),
            },
            KeyHint {
                key: format_shortcut_key(if modifier == "cmd" { "cmd-k" } else { "ctrl-k" }, modifier),
                label: language.text("项目", "Projects"),
            },
        ],
        HintMode::Roam => vec![
            KeyHint {
                key: if modifier == "cmd" {
                    "⌘+/−".into()
                } else {
                    "Ctrl+±".into()
                },
                label: language.text("缩放", "Zoom"),
            },
            KeyHint {
                key: "0".into(),
                label: language.text("重置", "Reset"),
            },
            KeyHint {
                key: format_shortcut_key(if modifier == "cmd" { "cmd-1" } else { "ctrl-1" }, modifier),
                label: language.text("展墙", "Wall"),
            },
        ],
        HintMode::Focus => vec![
            KeyHint {
                key: "←→".into(),
                label: language.text("版式", "Layout"),
            },
            KeyHint {
                key: "Space".into(),
                label: language.text("播放", "Play"),
            },
            KeyHint {
                key: "Esc".into(),
                label: language.text("返回", "Back"),
            },
        ],
    };
    Some(KeyHintBar {
        hints: all.into_iter().take(max_hints).collect(),
    })
}

pub(super) fn apply_appearance(appearance: &Appearance, window: &mut Window, cx: &mut App) {
    match appearance {
        Appearance::System => Theme::sync_system_appearance(Some(window), cx),
        Appearance::Light => Theme::change(ThemeMode::Light, Some(window), cx),
        Appearance::Dark => Theme::change(ThemeMode::Dark, Some(window), cx),
    }
    Theme::update(cx, crate::material::configure_theme);
}
pub(super) fn install_menus(language: &Language, cx: &mut App) {
    cx.set_menus(vec![
        Menu {
            name: "Creditia".into(),
            disabled: false,
            items: vec![
                MenuItem::action(language.text("设置…", "Settings…"), Settings),
                MenuItem::action(language.text("切换语言", "Switch language"), ToggleLanguage),
                MenuItem::action(
                    language.text("切换明暗主题", "Cycle appearance"),
                    CycleAppearance,
                ),
                MenuItem::action(
                    language.text("减少动态效果", "Reduced motion"),
                    ToggleMotion,
                ),
                MenuItem::separator(),
                MenuItem::action(language.text("隐藏 Creditia", "Hide Creditia"), HideApp),
                MenuItem::action(language.text("隐藏其他应用", "Hide Others"), HideOthers),
                MenuItem::action(language.text("显示全部", "Show All"), ShowAll),
                MenuItem::separator(),
                MenuItem::action(language.text("退出 Creditia", "Quit Creditia"), Quit),
            ],
        },
        Menu {
            name: language.text("项目", "Project").into(),
            disabled: false,
            items: vec![
                MenuItem::action(language.text("切换项目…", "Switch project…"), SwitchProject),
                MenuItem::action(language.text("添加文件夹…", "Add folder…"), OpenProject),
                MenuItem::action(language.text("重新分析", "Re-analyze"), Analyze),
                MenuItem::action(language.text("取消分析", "Cancel analysis"), CancelAnalysis),
                MenuItem::action(
                    language.text("项目设置…", "Project settings…"),
                    ProjectSettings,
                ),
                MenuItem::separator(),
                MenuItem::action(language.text("复制档案", "Copy archive"), CopyArchive),
                MenuItem::action(
                    language.text("打开所在位置", "Reveal folder"),
                    RevealProject,
                ),
            ],
        },
        Menu {
            name: language.text("编辑", "Edit").into(),
            disabled: false,
            items: vec![
                MenuItem::action(
                    language.text("撤销", "Undo"),
                    gpui_kit::component::input::Undo,
                ),
                MenuItem::action(
                    language.text("重做", "Redo"),
                    gpui_kit::component::input::Redo,
                ),
                MenuItem::separator(),
                MenuItem::action(
                    language.text("剪切", "Cut"),
                    gpui_kit::component::input::Cut,
                ),
                MenuItem::action(
                    language.text("复制", "Copy"),
                    gpui_kit::component::input::Copy,
                ),
                MenuItem::action(
                    language.text("粘贴", "Paste"),
                    gpui_kit::component::input::Paste,
                ),
                MenuItem::action(
                    language.text("全选", "Select all"),
                    gpui_kit::component::input::SelectAll,
                ),
            ],
        },
        Menu {
            name: language.text("视图", "View").into(),
            disabled: false,
            items: vec![
                MenuItem::action(language.text("展墙", "Wall"), Wall),
                MenuItem::action(language.text("漫游", "Roam"), Roam),
                MenuItem::action(language.text("上一种风格", "Previous style"), PreviousStyle),
                MenuItem::action(language.text("下一种风格", "Next style"), NextStyle),
                MenuItem::separator(),
                MenuItem::action(language.text("放大", "Zoom in"), ZoomIn),
                MenuItem::action(language.text("缩小", "Zoom out"), ZoomOut),
                MenuItem::action(language.text("重置缩放", "Reset zoom"), ResetZoom),
                MenuItem::separator(),
                MenuItem::action(language.text("播放／暂停", "Play / pause"), Play),
                MenuItem::action(language.text("重播", "Replay"), Replay),
            ],
        },
        Menu {
            name: language.text("窗口", "Window").into(),
            disabled: false,
            items: vec![
                MenuItem::action(language.text("关闭窗口", "Close Window"), CloseWindow),
                MenuItem::action(language.text("最小化", "Minimize"), MinimizeWindow),
                MenuItem::action(language.text("切换全屏", "Toggle Full Screen"), FullScreen),
            ],
        },
        Menu {
            name: language.text("导出", "Export").into(),
            disabled: false,
            items: vec![
                MenuItem::action(language.text("导出作品…", "Export artwork…"), ExportArtwork),
                MenuItem::action(language.text("取消导出", "Cancel export"), CancelExport),
                MenuItem::separator(),
                MenuItem::action(
                    language.text("生成并打开 Vibe Replay…", "Open Vibe Replay…"),
                    OpenVibeReplay,
                ),
                MenuItem::action(
                    language.text("生成并打开 Booster Pack…", "Open Booster Pack…"),
                    OpenBoosterPack,
                ),
                MenuItem::separator(),
                MenuItem::action(language.text("导出记录…", "Export history…"), ExportHistory),
            ],
        },
        Menu {
            name: language.text("帮助", "Help").into(),
            disabled: false,
            items: vec![
                MenuItem::action(
                    language.text("键盘快捷键", "Keyboard shortcuts"),
                    ShowShortcuts,
                ),
                MenuItem::separator(),
                MenuItem::action(language.text("文档", "Documentation"), OpenDocs),
                MenuItem::action(language.text("反馈问题", "Report issue"), ReportIssue),
                MenuItem::action(language.text("版本发布", "Releases"), OpenReleases),
            ],
        },
    ]);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum ShortcutSection {
    Navigation,
    View,
    Playback,
    Project,
    Export,
    Window,
}

impl ShortcutSection {
    pub(super) const ALL: [Self; 6] = [
        Self::Navigation,
        Self::View,
        Self::Playback,
        Self::Project,
        Self::Export,
        Self::Window,
    ];

    pub(super) fn label(self, language: &Language) -> &'static str {
        match self {
            Self::Navigation => language.text("导航", "Navigation"),
            Self::View => language.text("视图", "View"),
            Self::Playback => language.text("回放", "Playback"),
            Self::Project => language.text("项目", "Project"),
            Self::Export => language.text("导出", "Export"),
            Self::Window => language.text("窗口", "Window"),
        }
    }
}

pub(super) struct ShortcutBinding {
    pub(super) mac_key: &'static str,
    pub(super) other_key: &'static str,
    pub(super) context: Option<&'static str>,
    pub(super) visible_in_overlay: bool,
}

impl ShortcutBinding {
    const fn dual(
        mac_key: &'static str,
        other_key: &'static str,
        context: Option<&'static str>,
        visible_in_overlay: bool,
    ) -> Self {
        Self {
            mac_key,
            other_key,
            context,
            visible_in_overlay,
        }
    }

    const fn same(
        key: &'static str,
        context: Option<&'static str>,
        visible_in_overlay: bool,
    ) -> Self {
        Self {
            mac_key: key,
            other_key: key,
            context,
            visible_in_overlay,
        }
    }

    pub(super) fn key(&self, modifier: &str) -> &'static str {
        if modifier == "cmd" {
            self.mac_key
        } else {
            self.other_key
        }
    }
}

pub(super) struct ShortcutEntry {
    pub(super) section: ShortcutSection,
    pub(super) zh: &'static str,
    pub(super) en: &'static str,
    pub(super) bindings: &'static [ShortcutBinding],
    bind: fn(&'static str, Option<&'static str>) -> KeyBinding,
}

impl ShortcutEntry {
    pub(super) fn label(&self, language: &Language) -> &'static str {
        language.text(self.zh, self.en)
    }
}

pub(super) const SHORTCUT_CATALOG: &[ShortcutEntry] = &[
    // Navigation
    ShortcutEntry {
        section: ShortcutSection::Navigation,
        zh: "上一张作品",
        en: "Previous artwork",
        bindings: &[ShortcutBinding::same(
            "up",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, PreviousPiece, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Navigation,
        zh: "下一张作品",
        en: "Next artwork",
        bindings: &[ShortcutBinding::same(
            "down",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, NextPiece, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Navigation,
        zh: "聚焦作品",
        en: "Focus artwork",
        bindings: &[ShortcutBinding::same(
            "enter",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, FocusArtwork, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Navigation,
        zh: "上一个版式",
        en: "Previous layout",
        bindings: &[ShortcutBinding::same(
            "left",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, PreviousLayout, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Navigation,
        zh: "下一个版式",
        en: "Next layout",
        bindings: &[ShortcutBinding::same(
            "right",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, NextLayout, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Navigation,
        zh: "返回 / 关闭弹窗",
        en: "Back / close panel",
        bindings: &[
            ShortcutBinding::same("escape", Some("Creditia"), true),
            ShortcutBinding::same("escape", Some("CreditiaExport"), false),
        ],
        bind: |key, ctx| KeyBinding::new(key, CancelCurrent, ctx),
    },
    // View
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "展墙视图",
        en: "Wall view",
        bindings: &[ShortcutBinding::dual("cmd-1", "ctrl-1", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, Wall, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "漫游视图",
        en: "Roam view",
        bindings: &[ShortcutBinding::dual("cmd-2", "ctrl-2", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, Roam, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "上一种风格",
        en: "Previous style",
        bindings: &[ShortcutBinding::dual("cmd-[", "ctrl-[", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, PreviousStyle, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "下一种风格",
        en: "Next style",
        bindings: &[ShortcutBinding::dual("cmd-]", "ctrl-]", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, NextStyle, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "放大",
        en: "Zoom in",
        bindings: &[ShortcutBinding::dual("cmd-=", "ctrl-=", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, ZoomIn, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "缩小",
        en: "Zoom out",
        bindings: &[ShortcutBinding::dual("cmd--", "ctrl--", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, ZoomOut, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::View,
        zh: "重置缩放",
        en: "Reset zoom",
        bindings: &[
            ShortcutBinding::dual("cmd-0", "ctrl-0", Some("Creditia"), true),
            ShortcutBinding::same("home", Some("Creditia && !CreditiaModal"), true),
            ShortcutBinding::same("0", Some("Creditia && !CreditiaModal"), true),
        ],
        bind: |key, ctx| KeyBinding::new(key, ResetZoom, ctx),
    },
    // Playback
    ShortcutEntry {
        section: ShortcutSection::Playback,
        zh: "播放 / 暂停",
        en: "Play / pause",
        bindings: &[ShortcutBinding::same(
            "space",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, Play, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Playback,
        zh: "从头重播",
        en: "Replay from start",
        bindings: &[ShortcutBinding::dual(
            "cmd-shift-space",
            "ctrl-shift-space",
            Some("Creditia && !CreditiaModal"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, Replay, ctx),
    },
    // Project
    ShortcutEntry {
        section: ShortcutSection::Project,
        zh: "切换项目",
        en: "Switch project",
        bindings: &[ShortcutBinding::dual("cmd-k", "ctrl-k", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, SwitchProject, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Project,
        zh: "添加文件夹",
        en: "Add folder",
        bindings: &[ShortcutBinding::dual("cmd-o", "ctrl-o", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, OpenProject, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Project,
        zh: "重新分析",
        en: "Re-analyze",
        bindings: &[ShortcutBinding::dual("cmd-r", "ctrl-r", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, Analyze, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Project,
        zh: "刷新",
        en: "Refresh",
        bindings: &[ShortcutBinding::dual(
            "cmd-shift-r",
            "ctrl-shift-r",
            Some("Creditia"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, Refresh, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Project,
        zh: "项目设置",
        en: "Project settings",
        bindings: &[ShortcutBinding::dual("cmd-i", "ctrl-i", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, ProjectSettings, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Project,
        zh: "复制档案",
        en: "Copy archive",
        bindings: &[ShortcutBinding::dual(
            "cmd-shift-c",
            "ctrl-shift-c",
            Some("Creditia"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, CopyArchive, ctx),
    },
    // Export
    ShortcutEntry {
        section: ShortcutSection::Export,
        zh: "导出作品",
        en: "Export artwork",
        bindings: &[
            ShortcutBinding::dual("cmd-e", "ctrl-e", Some("Creditia"), true),
            ShortcutBinding::dual("cmd-e", "ctrl-e", Some("CreditiaExport"), false),
        ],
        bind: |key, ctx| KeyBinding::new(key, ExportArtwork, ctx),
    },
    // Window
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "键盘快捷键",
        en: "Keyboard shortcuts",
        bindings: &[
            ShortcutBinding::dual("cmd-/", "ctrl-/", Some("Creditia"), true),
            ShortcutBinding::same("?", Some("Creditia && !CreditiaModal && !Input"), true),
        ],
        bind: |key, ctx| KeyBinding::new(key, ShowShortcuts, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "设置",
        en: "Settings",
        bindings: &[ShortcutBinding::dual("cmd-,", "ctrl-,", Some("Creditia"), true)],
        bind: |key, ctx| KeyBinding::new(key, Settings, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "最小化窗口",
        en: "Minimize window",
        bindings: &[
            ShortcutBinding::dual("cmd-m", "ctrl-m", Some("Creditia && !Input"), true),
            ShortcutBinding::dual("cmd-m", "ctrl-m", Some("CreditiaExport"), false),
        ],
        bind: |key, ctx| KeyBinding::new(key, MinimizeWindow, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "关闭窗口",
        en: "Close window",
        bindings: &[
            ShortcutBinding::dual("cmd-w", "ctrl-w", Some("Creditia"), true),
            ShortcutBinding::dual("cmd-w", "ctrl-w", Some("CreditiaExport"), false),
        ],
        bind: |key, ctx| KeyBinding::new(key, CloseWindow, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "隐藏 Creditia",
        en: "Hide Creditia",
        bindings: &[ShortcutBinding::dual(
            "cmd-h",
            "ctrl-h",
            Some("Creditia && !Input"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, HideApp, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "隐藏其他应用",
        en: "Hide Others",
        bindings: &[ShortcutBinding::dual(
            "cmd-alt-h",
            "ctrl-alt-h",
            Some("Creditia && !Input"),
            true,
        )],
        bind: |key, ctx| KeyBinding::new(key, HideOthers, ctx),
    },
    ShortcutEntry {
        section: ShortcutSection::Window,
        zh: "退出 Creditia",
        en: "Quit Creditia",
        bindings: &[ShortcutBinding::dual("cmd-q", "ctrl-q", None, true)],
        bind: |key, ctx| KeyBinding::new(key, Quit, ctx),
    },
];

pub(super) fn platform_modifier() -> &'static str {
    if cfg!(target_os = "macos") {
        "cmd"
    } else {
        "ctrl"
    }
}

pub(super) fn format_shortcut_key(key: &str, modifier: &str) -> String {
    let mac = modifier == "cmd";
    let mut parts: Vec<&str> = Vec::new();
    let mut rest = key;
    loop {
        if let Some(next) = rest.strip_prefix("cmd-") {
            parts.push("cmd");
            rest = next;
        } else if let Some(next) = rest.strip_prefix("ctrl-") {
            parts.push("ctrl");
            rest = next;
        } else if let Some(next) = rest.strip_prefix("shift-") {
            parts.push("shift");
            rest = next;
        } else if let Some(next) = rest.strip_prefix("alt-") {
            parts.push("alt");
            rest = next;
        } else {
            break;
        }
    }
    let key_label = match rest {
        "escape" => "Esc".to_string(),
        "enter" => if mac { "↩" } else { "Enter" }.to_string(),
        "space" => "Space".to_string(),
        "up" => "↑".to_string(),
        "down" => "↓".to_string(),
        "left" => "←".to_string(),
        "right" => "→".to_string(),
        "home" => "Home".to_string(),
        other if other.len() == 1 => other.to_ascii_uppercase(),
        other => other.to_string(),
    };
    if mac {
        let mut out = String::new();
        if parts.contains(&"ctrl") {
            out.push('⌃');
        }
        if parts.contains(&"alt") {
            out.push('⌥');
        }
        if parts.contains(&"shift") {
            out.push('⇧');
        }
        if parts.contains(&"cmd") {
            out.push('⌘');
        }
        out.push_str(&key_label);
        out
    } else {
        let mut tokens: Vec<String> = Vec::new();
        if parts.contains(&"ctrl") {
            tokens.push("Ctrl".to_string());
        }
        if parts.contains(&"alt") {
            tokens.push("Alt".to_string());
        }
        if parts.contains(&"shift") {
            tokens.push("Shift".to_string());
        }
        if parts.contains(&"cmd") {
            tokens.push("Cmd".to_string());
        }
        tokens.push(key_label);
        tokens.join("+")
    }
}

pub fn bind_keys(cx: &mut App) {
    cx.bind_keys(key_bindings(platform_modifier()));
}

pub(super) fn key_bindings(modifier: &str) -> Vec<KeyBinding> {
    let mut bindings = Vec::new();
    for entry in SHORTCUT_CATALOG {
        for binding in entry.bindings {
            bindings.push((entry.bind)(binding.key(modifier), binding.context));
        }
    }
    bindings
}
pub fn init_fonts(cx: &mut App) -> Result<(), String> {
    let files = renderer::ui_font_files()?;
    let bytes = files
        .into_iter()
        .map(|path| {
            std::fs::read(&path)
                .map(std::borrow::Cow::Owned)
                .map_err(|error| format!("Cannot load {}: {error}", path.display()))
        })
        .collect::<Result<Vec<_>, _>>()?;
    cx.text_system()
        .add_fonts(bytes)
        .map_err(|error| error.to_string())?;
    Theme::update(cx, crate::material::configure_theme);
    Ok(())
}
pub fn run() {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    if args.iter().any(|s| s == "--version") {
        println!("Creditia {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args
        .iter()
        .any(|s| s == "--check-resources" || s == "--self-test")
    {
        let result = (|| -> Result<Value, String> {
            let catalog = renderer::request(
                json!({"version":1,"id":"resources","op":"catalog"}),
                renderer::Cancellation::default(),
            )?;
            let core = service::core_bin();
            let status = std::process::Command::new(&core)
                .arg("--help")
                .output()
                .map_err(|e| e.to_string())?;
            if !status.status.success() {
                return Err("Analysis executable failed to launch".into());
            }
            Ok(json!({"ok":true,"styles":catalog["styles"].as_array().map(Vec::len),"core":core}))
        })();
        match result {
            Ok(value) => println!("{value}"),
            Err(error) => {
                eprintln!("{error}");
                std::process::exit(1);
            }
        }
        return;
    }
    let fixture = args
        .iter()
        .position(|s| s == "--fixture" || s == "--acceptance-fixture")
        .and_then(|i| args.get(i + 1))
        .map(|path| {
            std::fs::read(path)
                .map_err(|e| e.to_string())
                .and_then(|bytes| {
                    serde_json::from_slice::<Fixture>(&bytes).map_err(|e| e.to_string())
                })
        });
    let fixture = match fixture {
        Some(Ok(fixture)) => Some(fixture),
        Some(Err(error)) => {
            eprintln!("Invalid fixture: {error}");
            std::process::exit(2);
        }
        None => None,
    };
    let benchmark = args
        .iter()
        .position(|s| s == "--benchmark-archive")
        .and_then(|i| args.get(i + 1))
        .map(|path| {
            std::fs::read(path)
                .map_err(|e| e.to_string())
                .and_then(|bytes| {
                    serde_json::from_slice::<Value>(&bytes).map_err(|e| e.to_string())
                })
        });
    let benchmark = match benchmark {
        Some(Ok(raw)) => Some(raw),
        Some(Err(error)) => {
            eprintln!("Invalid benchmark archive: {error}");
            std::process::exit(2);
        }
        None => None,
    };
    let acceptance = benchmark.is_some() || args.iter().any(|s| s == "--acceptance-fixture");
    let application = application().with_assets(assets::Assets);
    let reopen_fixture = fixture.clone();
    let reopen_benchmark = benchmark.clone();
    application.on_reopen(move |cx| {
        if let Some(handle) = cx.windows().first().copied() {
            let _ = handle.update(cx, |_, window, _| window.activate_window());
        } else {
            open_creditia_window(
                cx,
                reopen_fixture.clone(),
                reopen_benchmark.clone(),
                acceptance,
                None,
            );
        }
        cx.activate(true);
    });
    application.run(move |cx| {
        init(cx);
        let font_error = init_fonts(cx).err();
        cx.on_action(|_: &HideApp, cx| cx.hide());
        cx.on_action(|_: &HideOthers, cx| cx.hide_other_apps());
        cx.on_action(|_: &ShowAll, cx| cx.unhide_other_apps());
        cx.on_action(|_: &Quit, cx| {
            service::cancel_analyze();
            cx.quit();
        });
        let closed = cx.on_window_closed(|cx, _| {
            if !cfg!(target_os = "macos") && cx.windows().is_empty() {
                cx.quit();
            }
        });
        cx.set_global(DesktopLifetime { _closed: closed });
        open_creditia_window(cx, fixture, benchmark, acceptance, font_error);
        cx.activate(true);
    });
}

struct DesktopLifetime {
    _closed: Subscription,
}
impl Global for DesktopLifetime {}
fn open_creditia_window(
    cx: &mut App,
    fixture: Option<Fixture>,
    benchmark: Option<Value>,
    acceptance: bool,
    font_error: Option<String>,
) {
    open_window(
        WindowOptions {
            titlebar: Some(TitlebarOptions {
                title: Some("creditia".into()),
                // Match the original macOS overlay: controls share the 60 px toolbar.
                appears_transparent: cfg!(target_os = "macos"),
                traffic_light_position: cfg!(target_os = "macos").then(|| point(px(22.), px(23.))),
            }),
            window_bounds: Some(WindowBounds::Windowed(Bounds::centered(
                None,
                size(px(1360.), px(880.)),
                cx,
            ))),
            window_min_size: Some(size(px(760.), px(560.))),
            ..Default::default()
        },
        cx,
        move |window, cx| {
            cx.new(|cx| {
                let mut view = if let Some(raw) = benchmark {
                    Creditia::benchmark(
                        raw,
                        Preferences {
                            language: Language::En,
                            appearance: Appearance::Light,
                            named: false,
                            ..Default::default()
                        },
                        window,
                        cx,
                    )
                } else {
                    match fixture {
                        Some(fixture) => {
                            let mut view = Creditia::fixture(fixture, window, cx);
                            view.benchmark = acceptance;
                            view
                        }
                        None => Creditia::new(window, cx),
                    }
                };
                if let Some(error) = font_error {
                    view.error = Some(error);
                }
                view
            })
        },
    )
    .expect("Unable to open Creditia");
}

pub(super) fn style_dot(svg: &str) -> Arc<Image> {
    static DOTS: std::sync::OnceLock<std::sync::Mutex<BTreeMap<String, Arc<Image>>>> =
        std::sync::OnceLock::new();
    let mut dots = DOTS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    dots.entry(svg.to_string())
        .or_insert_with(|| {
            Arc::new(Image::from_bytes(
                ImageFormat::Svg,
                format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">{svg}</svg>"#).into_bytes(),
            ))
        })
        .clone()
}

pub(super) fn style_progress_ring(progress: f32, dark: bool) -> Arc<Image> {
    let color = if dark { "#F4F4F2" } else { "#0E0E0E" };
    let r = 11.0_f32;
    let circumference = 2. * std::f32::consts::PI * r;
    let offset = circumference * (1. - progress.clamp(0., 1.));
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="{r}" fill="none" stroke="{color}" stroke-opacity="0.18" stroke-width="1.75"/><circle cx="13" cy="13" r="{r}" fill="none" stroke="{color}" stroke-width="1.75" stroke-linecap="round" stroke-dasharray="{circumference:.2}" stroke-dashoffset="{offset:.2}" transform="rotate(-90 13 13)"/></svg>"##
    );
    Arc::new(Image::from_bytes(ImageFormat::Svg, svg.into_bytes()))
}

pub(super) fn bottom_fade(dark: bool) -> Arc<Image> {
    static LIGHT: std::sync::OnceLock<Arc<Image>> = std::sync::OnceLock::new();
    static DARK: std::sync::OnceLock<Arc<Image>> = std::sync::OnceLock::new();
    (if dark { &DARK } else { &LIGHT }).get_or_init(|| {
        let color = if dark { "#0A0A0A" } else { "#EFEFED" };
        let svg = format!(r##"<svg xmlns="http://www.w3.org/2000/svg" width="4" height="80"><defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="{color}" stop-opacity="0"/><stop offset="1" stop-color="{color}" stop-opacity=".88"/></linearGradient></defs><path fill="url(#fade)" d="M0 0h4v80H0z"/></svg>"##);
        Arc::new(Image::from_bytes(ImageFormat::Svg, svg.into_bytes()))
    }).clone()
}

pub(super) fn logo_image(id: &str) -> Arc<Image> {
    let svg = match id {
        "star-mono" => {
            include_str!("../../../../packages/render/assets/creditia/logo-star-mono.svg")
        }
        "orb" => include_str!("../../../../packages/render/assets/creditia/logo-orb.svg"),
        "ring" => include_str!("../../../../packages/render/assets/creditia/logo-ring.svg"),
        "color" => include_str!("../../../../packages/render/assets/creditia/logo-color.svg"),
        "mono" => include_str!("../../../../packages/render/assets/creditia/logo.svg"),
        _ => include_str!("../../../../packages/render/assets/creditia/logo-star.svg"),
    };
    Arc::new(Image::from_bytes(ImageFormat::Svg, svg.as_bytes().to_vec()))
}

pub(super) fn telemetry_enabled() -> bool {
    std::env::var_os("CREDITIA_APP_EVENTS").is_some()
        || std::env::var_os("CREDITIA_PERF_EVENTS").is_some()
}

pub(super) fn analysis_fraction(progress: &Value) -> Option<f64> {
    let (start, end) = match progress["stage"].as_str()? {
        "history" => (0., 0.1),
        "logs" => (0.1, 0.3),
        "attribute" => (0.3, 0.85),
        "blame" => (0.85, 1.),
        _ => return None,
    };
    let total = progress["total"].as_f64().unwrap_or(0.);
    let fraction = if total > 0. {
        progress["done"].as_f64().unwrap_or(0.) / total
    } else {
        0.
    };
    Some(start + (end - start) * fraction.clamp(0., 1.))
}

pub(super) fn project_date(stamp: i64, language: &Language) -> String {
    let days = stamp.div_euclid(86400) + 719468;
    let era = days.div_euclid(146097);
    let doe = days - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = mp + if mp < 10 { 3 } else { -9 };
    year += i64::from(month <= 2);
    if *language == Language::Zh {
        format!("{year}/{month}/{day}")
    } else {
        format!("{month}/{day}/{year}")
    }
}
