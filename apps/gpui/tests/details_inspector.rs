//! Headless GPUI integration test for the tabbed `Panel::Details` inspector,
//! live filtering, commit unit expansion, `Files -> Trace a line` blame prefill,
//! Project panel `Evidence · Sessions` entry, focus-dock button, focused hit
//! drill-down, and empty/redacted states.
//!
//! Run with:
//! `cargo test --manifest-path apps/gpui/Cargo.toml --features visual-test --test details_inspector --locked`

#![cfg(all(feature = "visual-test", any(target_os = "macos", target_os = "linux")))]

use creditia_gpui::{
    Appearance, Language,
    app::{Creditia, Fixture},
};
use gpui_kit::test::{TestEventExt, TestWindowExt};
use gpui_kit::{
    AppContext, Bounds, HeadlessAppContext, MouseButton, WindowBounds, WindowOptions,
    assets::Assets, point, px, size,
};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::Arc;

fn minimal_catalog() -> Value {
    json!({
        "styles": [{
            "id": "minimal-light",
            "name": "Minimal Light",
            "en": "Minimal Light",
            "dot": "#111111",
            "board": [{ "id": "tier", "span": 1 }],
            "pieces": [{
                "id": "tier",
                "name": "Tier",
                "en": "Tier",
                "defaultVariant": "default",
                "variants": [{ "id": "default", "name": "Default", "en": "Default" }]
            }]
        }],
        "formats": [{ "id": "png" }],
        "sizes": [{ "id": "native" }]
    })
}

fn sample_fixture(raw: Value) -> Fixture {
    Fixture {
        raw,
        catalog: minimal_catalog(),
        artworks: vec![json!({
            "style": "minimal-light",
            "piece": "tier",
            "variant": "default",
            "art": {
                "w": 800.0,
                "h": 500.0,
                "svg": "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='500'><rect width='800' height='500' fill='#f6f6f2'/><rect x='40' y='40' width='360' height='120' rx='12' fill='#2b6cb0'/></svg>",
                "bg": "#f6f6f2",
                "title": "Tier",
                "hits": [{
                    "x": 40.0,
                    "y": 40.0,
                    "w": 360.0,
                    "h": 120.0,
                    "k": "claude-code",
                    "t": "Claude Code",
                    "d": ["420 lines · 75%"],
                    "summary": "420 lines · 75%"
                }]
            }
        })],
        language: Language::En,
        appearance: Appearance::Light,
        reduced_motion: true,
        state: String::new(),
        message: String::new(),
        progress: Value::Null,
        projects: vec![],
        person: String::new(),
        blame: None,
    }
}

fn rich_raw() -> Value {
    json!({
        "schemaVersion": 0,
        "generatedAt": "2026-10-10T12:00:00Z",
        "tzOffset": 0,
        "project": { "name": "Creditia" },
        "contributors": [
            { "id": "a:claude-code/claude-fable-5-1", "kind": "agent", "harness": "claude-code", "model": "claude-fable-5-1", "roles": ["author"] },
            { "id": "a:codex/o3", "kind": "agent", "harness": "codex", "model": "o3", "roles": ["reviewer"] },
            { "id": "h:alice", "kind": "human", "name": "Alice", "roles": ["author"] }
        ],
        "breakdown": [
            { "contributor": "a:claude-code/claude-fable-5-1", "linesAdded": 420, "byEvidence": { "verified": { "linesAdded": 400 } } },
            { "contributor": "h:alice", "linesAdded": 140, "byEvidence": { "verified": { "linesAdded": 0 } } }
        ],
        "sessions": [
            { "contributor": "a:claude-code/claude-fable-5-1", "start": 1791460498, "end": 1791464098, "tokens": 118873066, "prompts": 47, "review": false },
            { "contributor": "a:codex/o3", "start": 1791510918, "end": 1791512321, "tokens": 1515039, "prompts": 4, "review": true }
        ],
        "units": [
            {
                "id": "c:e5e95a19",
                "title": "Add tabbed attribution inspector in details panel",
                "date": "2026-10-10",
                "version": "v0.3.0",
                "commits": ["e5e95a1999f4abe17d7a4869be3dcb5fbeb2f285"],
                "areas": ["frontend", "tests"],
                "lines": 420,
                "shares": [
                    { "contributor": "a:claude-code/claude-fable-5-1", "share": 0.75, "evidence": "verified" },
                    { "contributor": "h:alice", "share": 0.25, "evidence": "manual" }
                ]
            },
            {
                "id": "c:479146ee",
                "title": "Update docs and README",
                "date": "2026-10-09",
                "version": null,
                "commits": ["479146ee6ec60fede7f3c11954402a47c7fddb1d"],
                "areas": ["docs"],
                "lines": 40,
                "shares": [
                    { "contributor": "h:alice", "share": 1.0, "evidence": "manual" }
                ]
            }
        ],
        "files": [
            {
                "path": "apps/gpui/src/app/panels.rs",
                "lines": 320,
                "by": { "a:claude-code/claude-fable-5-1": 260, "h:alice": 60 }
            },
            {
                "path": "apps/gpui/src/details_inspector.rs",
                "lines": 180,
                "by": { "a:claude-code/claude-fable-5-1": 180 }
            }
        ]
    })
}

fn open_test_window(
    fixture: Fixture,
) -> (
    HeadlessAppContext,
    gpui_kit::AnyWindowHandle,
    gpui_kit::Entity<Creditia>,
) {
    let mut cx = HeadlessAppContext::with_platform(
        gpui_kit::platform::current_platform(true).text_system(),
        Arc::new(Assets),
        gpui_kit::platform::current_headless_renderer,
    );
    cx.update(gpui_kit::init);
    cx.update(|cx| {
        creditia_gpui::app::init_fonts(cx).expect("UI fonts load");
        cx.set_reduce_motion(true);
    });
    let (handle, view) = cx
        .update(|cx| {
            gpui_kit::open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(Bounds {
                        origin: Default::default(),
                        size: size(px(1280.), px(860.)),
                    })),
                    show: false,
                    focus: false,
                    ..Default::default()
                },
                cx,
                |window, cx| cx.new(|cx| Creditia::fixture(fixture, window, cx)),
            )
        })
        .expect("window opens");
    cx.run_until_parked();
    (cx, handle, view)
}

#[test]
fn details_inspector_tabs_filter_trace_project_entry_and_hit_drilldown() {
    let raw = rich_raw();
    let (mut cx, handle, view) = open_test_window(sample_fixture(raw.clone()));
    let screenshot_dir = std::env::var("CREDITIA_DETAILS_SCREENSHOTS")
        .ok()
        .map(PathBuf::from);
    if let Some(dir) = &screenshot_dir {
        std::fs::create_dir_all(dir).unwrap();
    }

    // Populate details (including snapshots and sessions) just as project_details returns.
    cx.update_window(handle, |_, window, cx| {
        view.update(cx, |v, _| {
            v.fixture_set_details(json!({
                "evidence": 12,
                "sessions": raw["sessions"],
                "snapshots": [{
                    "head": "e5e95a1999f4abe17d7a4869be3dcb5fbeb2f285",
                    "generatedAt": "2026-10-10T12:00:00Z"
                }],
                "config": { "display": { "sign": "" } },
                "integrations": {},
                "paths": []
            }));
        });
        window.render_frame(cx);
    })
    .unwrap();

    // 1. Open Project settings -> click Evidence · Sessions row -> lands on Panel::Details Sessions tab.
    cx.update_window(handle, |_, window, cx| {
        window.press(
            if cfg!(target_os = "macos") {
                "cmd-i"
            } else {
                "ctrl-i"
            },
            cx,
        );
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["panel"], "project");
        assert!(window.find("project-sessions-summary").visible());
        window.click("project-sessions-summary", cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["panel"], "details");
        assert_eq!(view.read(cx).diagnostic_state()["details_tab"], "sessions");
        assert!(window.find("details-tab-summary").visible());
        assert!(window.find("details-tab-sessions").visible());
        assert!(window.find("details-tab-commits").visible());
        assert!(window.find("details-tab-files").visible());
        assert!(window.find(("details-session", 0usize)).visible());
        assert!(window.find(("details-session", 1usize)).visible());
    })
    .unwrap();
    if let Some(dir) = &screenshot_dir {
        cx.capture_screenshot(handle)
            .unwrap()
            .save(dir.join("details-sessions.png"))
            .unwrap();
    }

    // 2. Live filter narrows Sessions without mutating archive, then clear restores all.
    cx.update_window(handle, |_, window, cx| {
        view.update(cx, |v, cx| {
            v.fixture_set_details_filter("codex", window, cx)
        });
        window.render_frame(cx);
        assert!(window.find(("details-session", 0usize)).visible());
        assert!(window.try_find(("details-session", 1usize)).is_none());
        assert!(window.find("details-filter-clear").visible());
        window.click("details-filter-clear", cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["details_filter"], "");
        assert!(window.find(("details-session", 1usize)).visible());
    })
    .unwrap();

    // 3. Summary tab shows contributor totals and Copy complete archive.
    cx.update_window(handle, |_, window, cx| {
        window.click("details-tab-summary", cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["details_tab"], "summary");
        assert!(window.find("copy-details").visible());
    })
    .unwrap();
    if let Some(dir) = &screenshot_dir {
        cx.capture_screenshot(handle)
            .unwrap()
            .save(dir.join("details-summary.png"))
            .unwrap();
    }

    // 4. Commits tab renders units, expands/collapses on click.
    cx.update_window(handle, |_, window, cx| {
        window.click("details-tab-commits", cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["details_tab"], "commits");
        assert!(window.find(("details-unit", 0usize)).visible());
        window.click(("details-unit", 0usize), cx);
        window.render_frame(cx);
        assert!(window.find(("details-unit-expanded", 0usize)).visible());
        assert!(view.read(cx).diagnostic_state()["expanded_unit"].is_string());
    })
    .unwrap();
    if let Some(dir) = &screenshot_dir {
        cx.capture_screenshot(handle)
            .unwrap()
            .save(dir.join("details-commits.png"))
            .unwrap();
    }

    // 5. Files tab renders files and Trace a line pre-fills blame_file & opens Panel::Blame.
    cx.update_window(handle, |_, window, cx| {
        window.click("details-tab-files", cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["details_tab"], "files");
        assert!(window.find(("details-file", 0usize)).visible());
        assert!(window.find(("details-trace-file", 0usize)).visible());
    })
    .unwrap();
    if let Some(dir) = &screenshot_dir {
        cx.capture_screenshot(handle)
            .unwrap()
            .save(dir.join("details-files.png"))
            .unwrap();
    }
    cx.update_window(handle, |_, window, cx| {
        window.click(("details-trace-file", 0usize), cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["panel"], "blame");
        assert_eq!(
            view.read(cx).fixture_blame_file(cx),
            "apps/gpui/src/app/panels.rs"
        );
        window.click("panel-close", cx);
        window.render_frame(cx);
    })
    .unwrap();

    // 6. Focus artwork -> focus-details button opens Details panel; clicking hit region pre-filters Details.
    cx.update_window(handle, |_, window, cx| {
        window.click("pieces", cx);
        window.click(("piece", 0usize), cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["focused"], true);
        assert!(window.find("focus-details").visible());

        // Focus dock inspector button opens Details.
        window.click("focus-details", cx);
        window.render_frame(cx);
        assert_eq!(view.read(cx).diagnostic_state()["panel"], "details");
        window.click("panel-close", cx);
        window.render_frame(cx);

        // Hover over the hit region in focused artwork and click without dragging.
        // Artwork is 800x500 centered in 1280x800 stage; hit is at (40..400, 40..160) in art coords.
        let hit_pos = point(px(450.), px(280.));
        window.pointer_move(hit_pos, None, cx);
        assert_eq!(view.read(cx).diagnostic_state()["hover"], "Claude Code");

        window.pointer_down(hit_pos, MouseButton::Left, cx);
        window.pointer_up(hit_pos, MouseButton::Left, cx);
        assert_eq!(view.read(cx).diagnostic_state()["panel"], "details");
        assert_eq!(
            view.read(cx).diagnostic_state()["details_filter"],
            "claude-code"
        );
        assert_eq!(view.read(cx).diagnostic_state()["details_tab"], "sessions");
        window.click("panel-close", cx);
        window.render_frame(cx);

        // Clicking outside the focused tile still closes focus.
        let outside = point(px(30.), px(200.));
        window.pointer_down(outside, MouseButton::Left, cx);
        window.pointer_up(outside, MouseButton::Left, cx);
        assert_eq!(view.read(cx).diagnostic_state()["focused"], false);
    })
    .unwrap();
}

#[test]
fn details_inspector_empty_and_redacted_states() {
    let raw = json!({
        "schemaVersion": 0,
        "generatedAt": "2026-10-10T12:00:00Z",
        "project": { "name": "Redacted" },
        "contributors": [],
        "breakdown": [],
        "sessions": [],
        "units": [],
        "files": [
            { "lines": 50, "by": { "unattributed": 50 } }
        ]
    });
    let (mut cx, handle, _view) = open_test_window(sample_fixture(raw));
    cx.update_window(handle, |_, window, cx| {
        window.render_frame(cx);
        window.click("pieces", cx);
        window.click(("piece", 0usize), cx);
        window.render_frame(cx);
        window.click("focus-details", cx);
        window.render_frame(cx);

        window.click("details-tab-sessions", cx);
        window.render_frame(cx);
        assert!(window.find("details-sessions-empty").visible());

        window.click("details-tab-commits", cx);
        window.render_frame(cx);
        assert!(window.find("details-commits-empty").visible());

        window.click("details-tab-files", cx);
        window.render_frame(cx);
        assert!(window.find("details-files-redacted").visible());
        assert!(window.try_find(("details-trace-file", 0usize)).is_none());
    })
    .unwrap();
}
