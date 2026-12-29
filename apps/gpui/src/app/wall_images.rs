use super::{Creditia, PreviewTask, TileImage, TileImageKey};
use crate::ui_model::{Artwork, Rect, TileSpec, texture_width};
use crate::{native_preview, renderer};
use gpui_kit::*;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

pub(super) const MAX_CONCURRENT_TILE_TASKS: usize = 4;

impl Creditia {
    pub(super) fn preview_busy(&self) -> bool {
        self.catalog_task.is_some() || !self.preview_tasks.is_empty()
    }

    pub(super) fn cancel_all_previews(&mut self) {
        if let Some(task) = self.catalog_task.take() {
            task.cancellation.cancel();
        }
        for (_, task) in std::mem::take(&mut self.preview_tasks) {
            task.cancellation.cancel();
        }
    }

    pub(super) fn cancel_preview_tile(&mut self, identity: &str) {
        if let Some(task) = self.preview_tasks.remove(identity) {
            task.cancellation.cancel();
        }
    }

    pub(super) fn release_tile_image_if_unretained(&self, image: TileImage, cx: &mut App) {
        let retained = self
            .tiles
            .iter()
            .any(|tile| tile.image.as_ref().is_some_and(|kept| kept.ptr_eq(&image)))
            || self
                .focus_placeholder
                .as_ref()
                .and_then(|tile| tile.image.as_ref())
                .is_some_and(|kept| kept.ptr_eq(&image));
        if !retained {
            image.release(cx);
        }
    }

    pub(super) fn load_catalog(&mut self, cx: &mut Context<Self>) {
        if self.catalog.is_some() {
            self.resolve_style();
            self.rebuild_tiles(cx);
            self.restore_pending_view();
            return;
        }
        if let Some(old) = self.catalog_task.take() {
            old.cancellation.cancel();
        }
        let cancellation = renderer::Cancellation::default();
        let request_cancellation = cancellation.clone();
        let generation = self.preview_generation;
        let task = cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move {
                    renderer::request(
                        json!({"version":1,"id":"catalog","op":"catalog"}),
                        request_cancellation,
                    )
                })
                .await;
            let _ = this.update(cx, |view, cx| {
                if view.preview_generation != generation {
                    return;
                }
                view.catalog_task = None;
                match result {
                    Ok(catalog) => {
                        view.catalog = Some(catalog);
                        view.resolve_style();
                        view.rebuild_tiles(cx);
                        view.restore_pending_view();
                    }
                    Err(error) => view.error = Some(error),
                }
                cx.notify();
            });
        });
        self.catalog_task = Some(PreviewTask {
            _task: task,
            cancellation,
        });
    }

    pub(super) fn artwork_request(&self, spec: &TileSpec, op: &str) -> Option<Value> {
        let mut request = json!({
            "version": 1,
            "id": format!("{}:{}", self.preview_generation, spec.key),
            "op": op,
            "style": self.style()?["id"],
            "piece": spec.piece,
            "lang": self.preferences.language.code(),
            "group": self.group(),
            "named": self.preferences.named,
            "flatten": false
        });
        if let Some(variant) = &spec.variant {
            request["variant"] = json!(variant);
        }
        if let Some(sign) = self
            .details
            .as_ref()
            .and_then(|d| d["config"]["display"]["sign"].as_str())
        {
            request["sign"] = json!(sign);
        }
        if let Some(blame) = &self.blame {
            request["blame"] = blame.clone();
        }
        if let Some(person) = &self.profile_person {
            request["person"] = json!(person);
        }
        Some(request)
    }

    pub(super) fn restore_fixture_artworks(&mut self) {
        if !self.fixture {
            return;
        }
        let style = self
            .style()
            .and_then(|style| style["id"].as_str())
            .unwrap_or(&self.preferences.style)
            .to_string();
        let mut wall_dims = Vec::new();
        let mut roam_dims = Vec::new();
        let mut empty_roam = Vec::new();
        for tile in &mut self.tiles {
            if tile.image.is_some() || tile.error.is_some() {
                continue;
            }
            if let Some(art) = self.fixture_artworks.get(&(
                style.clone(),
                tile.spec.piece.clone(),
                tile.spec.variant.clone().unwrap_or_default(),
            )) {
                if let Some(art) = art {
                    tile.image = Some(TileImage::Encoded(Arc::new(Image::from_bytes(
                        ImageFormat::Svg,
                        art.svg.as_bytes().to_vec(),
                    ))));
                    tile.pixels = 4096;
                    tile.art = Some(art.clone());
                    wall_dims.push((tile.spec.key.clone(), (art.w, art.h)));
                    roam_dims.push((
                        crate::roam::canonical_key(&tile.spec.piece, tile.spec.variant.as_deref()),
                        (art.w, art.h),
                    ));
                } else {
                    tile.error = Some("__empty__".into());
                    empty_roam.push(crate::roam::canonical_key(
                        &tile.spec.piece,
                        tile.spec.variant.as_deref(),
                    ));
                }
            }
        }
        for (key, size) in wall_dims {
            self.set_wall_dimension(key, size);
        }
        for (key, size) in roam_dims {
            self.set_roam_dimension(key, size);
        }
        for key in empty_roam {
            self.mark_roam_empty(&key);
        }
    }

    pub(super) fn prepare_static_images(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.window_visible {
            return;
        }
        // Track precomputed fixture SVG images and shared roam occurrences.
        let visible = self.artwork_viewport();
        for (index, tile) in self.tiles.iter().enumerate() {
            if (!self.focused || self.selected_tile == Some(index))
                && self.screen_rect(index).intersects(visible)
                && let Some(TileImage::Encoded(image)) = &tile.image
            {
                crate::image_assets::track(image, window, cx);
            }
        }
        if let Some(TileImage::Encoded(image)) = self
            .focus_placeholder
            .as_ref()
            .and_then(|tile| tile.image.as_ref())
        {
            crate::image_assets::track(image, window, cx);
        }
        self.evict_distant(cx);
    }

    pub(super) fn schedule_visible(&mut self, dpi: f32, cx: &mut Context<Self>) {
        if (self.fixture && !self.benchmark)
            || !self.window_visible
            || self.raw.is_none()
            || self.catalog.is_none()
            || (self.focused
                && self
                    .playback
                    .as_ref()
                    .is_some_and(|play| play.displayed().is_some()))
        {
            return;
        }
        let visible = Rect {
            x: -150.,
            y: -220.,
            w: self.viewport_size.0 + 300.,
            h: self.viewport_size.1 + 440.,
        };
        // Cancel in-flight tasks for tiles that scrolled off-screen or are no
        // longer in the wall so concurrency slots immediately serve visible work.
        let stale: Vec<String> = self
            .preview_tasks
            .keys()
            .filter(|identity| {
                let Some(index) = self.tiles.iter().position(|t| &t.identity == *identity) else {
                    return true;
                };
                (self.focused && self.selected_tile != Some(index))
                    || !self.screen_rect(index).intersects(visible)
            })
            .cloned()
            .collect();
        for identity in stale {
            self.cancel_preview_tile(&identity);
            if let Some(tile) = self.tiles.iter_mut().find(|t| t.identity == identity) {
                tile.loading = false;
            }
        }
        let available = MAX_CONCURRENT_TILE_TASKS.saturating_sub(self.preview_tasks.len());
        if available == 0 {
            return;
        }
        let candidates: Vec<(usize, u32, Rect)> = self
            .tiles
            .iter()
            .enumerate()
            .filter(|(i, t)| {
                (!self.focused || self.selected_tile == Some(*i))
                    && !t.loading
                    && !self.preview_tasks.contains_key(&t.identity)
                    && t.error.is_none()
            })
            .filter_map(|(index, tile)| {
                let r = self.screen_rect(index);
                if !r.intersects(visible) {
                    return None;
                }
                let pixels = texture_width(r.w, dpi);
                let needs_crop = tile
                    .art
                    .as_deref()
                    .and_then(|art| self.crop_for_art(art, r, pixels))
                    .is_some_and(|required| {
                        tile.image_region.is_none_or(|have| {
                            have.x > required.x + 1.
                                || have.y > required.y + 1.
                                || have.x + have.w < required.x + required.w - 1.
                                || have.y + have.h < required.y + required.h - 1.
                        })
                    });
                let settled = self.raster_changed_at.elapsed() >= Duration::from_millis(120)
                    && self.focus_transition.is_none();
                (tile.image.is_none() || needs_crop || (settled && tile.pixels != pixels))
                    .then_some((index, pixels, r))
            })
            .take(available)
            .collect();
        for (index, pixels, screen) in candidates {
            let Some(request) = self.artwork_request(&self.tiles[index].spec, "render") else {
                continue;
            };
            let Some(raw) = self.raw.clone() else {
                return;
            };
            let archive = self.render_archive.clone();
            let projects = self.all_archives.clone();
            let existing = self.tiles[index].art.clone();
            let key = self.tiles[index].identity.clone();
            let task_key = key.clone();
            let generation = self.preview_generation;
            let viewport = self.viewport_size;
            self.tiles[index].loading = true;
            let cancellation = renderer::Cancellation::default();
            let worker_cancellation = cancellation.clone();
            let completion_cancellation = cancellation.clone();
            let task = cx.spawn(async move |this, cx| {
                let result = cx
                    .background_spawn(async move {
                        let archive = match archive {
                            Some(archive) => archive,
                            None => renderer::RenderArchive::with_projects(raw, projects)?,
                        };
                        let art = match existing {
                            Some(art) => art,
                            None => {
                                let result = renderer::request_with_archive(
                                    request,
                                    archive.clone(),
                                    worker_cancellation.clone(),
                                    1,
                                )?;
                                if result["art"].is_null() {
                                    return Err("__empty__".into());
                                }
                                Arc::new(Artwork::from_result(&result)?)
                            }
                        };
                        let height = pixels as f32 * art.h / art.w;
                        let region = if pixels as f32 * height >= 16_000_000.
                            || height >= 16384.
                            || pixels >= 16384
                        {
                            let scale = screen.w / art.w;
                            let physical = pixels as f32 / art.w;
                            let x = ((((-screen.x - 180.) / scale).clamp(0., art.w) * physical)
                                .floor()
                                / physical)
                                .clamp(0., art.w);
                            let y = ((((-screen.y - 240.) / scale).clamp(0., art.h) * physical)
                                .floor()
                                / physical)
                                .clamp(0., art.h);
                            let right = ((((viewport.0 - screen.x + 180.) / scale)
                                .clamp(x, art.w)
                                * physical)
                                .ceil()
                                / physical)
                                .clamp(x, art.w);
                            let bottom = ((((viewport.1 - screen.y + 240.) / scale)
                                .clamp(y, art.h)
                                * physical)
                                .ceil()
                                / physical)
                                .clamp(y, art.h);
                            Some(Rect {
                                x,
                                y,
                                w: (right - x).max(1.),
                                h: (bottom - y).max(1.),
                            })
                        } else {
                            None
                        };
                        let raster = native_preview::rasterize_artwork_region_direct(
                            &art,
                            region
                                .map(|r| texture_width(pixels as f32 * r.w / art.w, 1.))
                                .unwrap_or(pixels),
                            region.map(|r| (r.x, r.y, r.w, r.h)),
                            &worker_cancellation,
                        )?;
                        Ok::<_, String>((art, raster, region, archive))
                    })
                    .await;
                let _ = this.update(cx, |view, cx| {
                    view.finish_tile_render(
                        &key,
                        generation,
                        pixels,
                        &completion_cancellation,
                        result,
                        cx,
                    );
                });
            });
            self.preview_tasks.insert(
                task_key,
                PreviewTask {
                    _task: task,
                    cancellation,
                },
            );
        }
    }

    fn finish_tile_render(
        &mut self,
        key: &str,
        generation: u64,
        pixels: u32,
        cancellation: &renderer::Cancellation,
        result: Result<
            (
                Arc<Artwork>,
                native_preview::DirectRasterImage,
                Option<Rect>,
                renderer::RenderArchive,
            ),
            String,
        >,
        cx: &mut Context<Self>,
    ) {
        if generation != self.preview_generation || cancellation.cancelled() {
            if let Ok((_, raster, _, _)) = result {
                crate::image_assets::release_frame(raster.image, cx);
            }
            return;
        }
        self.preview_tasks.remove(key);
        let mut wall_dim = None;
        let mut roam_dim = None;
        let mut empty_roam = None;
        let mut replaced_image = None;
        let allow_motion = self.allow_gallery_motion();
        let now = self.motion_clock.elapsed();
        if let Some((index, tile)) = self
            .tiles
            .iter_mut()
            .enumerate()
            .find(|(_, t)| t.identity == key)
        {
            tile.loading = false;
            match result {
                Ok((art, raster, region, archive)) => {
                    if self.render_archive.is_none() {
                        self.render_archive = Some(archive);
                    }
                    let was_empty = tile.image.is_none();
                    replaced_image = tile.image.replace(TileImage::Direct(raster.image));
                    if was_empty {
                        self.card_enter_motion
                            .trigger(&tile.identity, index, now, allow_motion);
                    }
                    tile.image_region = region;
                    tile.pixels = pixels;
                    tile.texture_bytes = raster.width as usize * raster.height as usize * 4;
                    tile.image_size = (raster.width, raster.height);
                    wall_dim = Some((tile.spec.key.clone(), (art.w, art.h)));
                    roam_dim = Some((
                        crate::roam::canonical_key(&tile.spec.piece, tile.spec.variant.as_deref()),
                        (art.w, art.h),
                    ));
                    tile.art = Some(art);
                }
                Err(error) => {
                    if error == "__empty__" {
                        empty_roam = Some(crate::roam::canonical_key(
                            &tile.spec.piece,
                            tile.spec.variant.as_deref(),
                        ));
                    }
                    tile.error = Some(error);
                }
            }
        } else if let Ok((_, raster, _, _)) = result {
            crate::image_assets::release_frame(raster.image, cx);
        }
        if let Some((key, size)) = wall_dim {
            self.set_wall_dimension(key, size);
        }
        if let Some((key, size)) = roam_dim {
            self.set_roam_dimension(key, size);
        }
        if let Some(key) = empty_roam {
            self.mark_roam_empty(&key);
        }
        if let Some(old) = replaced_image {
            self.release_tile_image_if_unretained(old, cx);
        }
        self.evict_distant(cx);
        cx.notify();
    }

    fn evict_distant(&mut self, cx: &mut Context<Self>) {
        const HIGH_WATER: usize = 128 * 1024 * 1024;
        // Shared roam textures may be counted twice here, making this a safe
        // upper bound. Build the reference map only under memory pressure.
        if self
            .tiles
            .iter()
            .map(|tile| tile.texture_bytes)
            .sum::<usize>()
            < HIGH_WATER
        {
            return;
        }
        let mut textures = BTreeMap::<TileImageKey, (usize, usize)>::new();
        for tile in &self.tiles {
            if let Some(image) = &tile.image {
                let entry = textures
                    .entry(image.key())
                    .or_insert((tile.texture_bytes, 0));
                entry.1 += 1;
            }
        }
        let mut bytes = textures.values().map(|entry| entry.0).sum::<usize>();
        if bytes < HIGH_WATER {
            return;
        }
        let near = Rect {
            x: -self.viewport_size.0,
            y: -self.viewport_size.1,
            w: self.viewport_size.0 * 3.,
            h: self.viewport_size.1 * 3.,
        };
        for index in (0..self.tiles.len()).rev() {
            if bytes < 96 * 1024 * 1024 {
                break;
            }
            if self.selected_tile == Some(index) || self.screen_rect(index).intersects(near) {
                continue;
            }
            let tile = &mut self.tiles[index];
            if let Some(image) = tile.image.take() {
                if let Some((size, references)) = textures.get_mut(&image.key()) {
                    *references -= 1;
                    if *references == 0 {
                        bytes = bytes.saturating_sub(*size);
                        if !self
                            .focus_placeholder
                            .as_ref()
                            .and_then(|tile| tile.image.as_ref())
                            .is_some_and(|kept| kept.ptr_eq(&image))
                        {
                            image.release(cx);
                        }
                    }
                }
                tile.texture_bytes = 0;
                tile.pixels = 0;
                tile.image_region = None;
                tile.art = None;
            }
        }
    }

    pub(super) fn release_images(&mut self, cx: &mut App) {
        self.export_preview.clear(cx);
        if let Some(pending) = self.backdrop_pending.take() {
            for image in std::iter::once(pending.image)
                .chain(pending.background)
                .chain(pending.top)
            {
                crate::image_assets::release(image, cx);
            }
        }
        for image in [
            self.backdrop_image.take(),
            self.backdrop_background.take(),
            self.backdrop_top.take(),
        ]
        .into_iter()
        .flatten()
        {
            crate::image_assets::release(image, cx);
        }
        self.live_mark.release(cx);
        self.center_mark.release(cx);
        for mark in self.project_marks.values() {
            crate::image_assets::release(mark.image.clone(), cx);
        }
        if let Some(cancel) = &self.mark_cancellation {
            cancel.cancel();
        }
        if let Some(cancel) = &self.row_mark_cancellation {
            cancel.cancel();
        }
        crate::image_assets::release(self.logo_image.clone(), cx);
        if let Some(control) = &self.animation_control {
            control.cancel();
        }
        self.cancel_all_previews();
        if let Some(cancel) = &self.analysis_cancellation {
            cancel.cancel();
        }
        if let Some(cancel) = &self.export_cancellation {
            cancel.cancel();
        }
        if let Some(background) = &self.background {
            background.stop();
        }
        let mut released = BTreeSet::new();
        if let Some(tile) = self.focus_placeholder.take()
            && let Some(image) = tile.image
            && released.insert(image.key())
        {
            image.release(cx);
        }
        for tile in &mut self.tiles {
            if let Some(image) = tile.image.take()
                && released.insert(image.key())
            {
                image.release(cx);
            }
        }
        if let Some(play) = self.playback.take() {
            if let Some(frame) = play.previous {
                frame.release(cx);
            }
            for (_, frame) in play.frames {
                frame.release(cx);
            }
        }
    }

    pub(super) fn sync_raster_geometry(&mut self, window: &mut Window) -> (f32, f32) {
        self.display_scale = window.scale_factor();
        let width: f32 = window.viewport_size().width.into();
        let height: f32 = window.viewport_size().height.into();
        let geometry = (width, height, self.viewport.zoom, self.display_scale);
        if geometry != self.raster_geometry {
            self.raster_geometry = geometry;
            self.raster_changed_at = Instant::now();
        }
        if self.raster_changed_at.elapsed() < Duration::from_millis(120)
            && self.window_visible
            && window.is_window_active()
        {
            window.request_animation_frame();
        }
        (width, height)
    }
}

#[cfg(all(test, feature = "visual-test"))]
mod tests {
    use super::{MAX_CONCURRENT_TILE_TASKS, TileImage};
    use crate::app::{Creditia, Fixture, Tile};
    use crate::ui_model::{Artwork, Rect, TileSpec};
    use crate::{native_preview, renderer};
    use gpui_kit::Entity;
    use serde_json::{Value, json};
    use std::sync::Arc;

    fn test_artwork(color: &str) -> Arc<Artwork> {
        Arc::new(Artwork {
            w: 80.0,
            h: 60.0,
            svg: format!(
                r##"<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="{color}"/></svg>"##
            ),
            hits: vec![],
            title: String::new(),
            bg: String::new(),
            motion: None,
            font_faces: vec![],
        })
    }

    fn setup_wall_view(cx: &mut gpui_kit::TestAppContext, tile_count: usize) -> Entity<Creditia> {
        cx.update(gpui_kit::init);
        let pieces: Vec<Value> = (0..tile_count)
            .map(|i| {
                json!({
                    "id": format!("piece-{i}"),
                    "name": format!("Piece {i}"),
                    "variants": [{"id": "default", "name": "Default"}]
                })
            })
            .collect();
        let catalog = json!({
            "styles": [{
                "id": "minimal-light",
                "name": "Minimal",
                "pieces": pieces,
                "board": (0..tile_count).map(|i| json!({"id": format!("piece-{i}"), "variant": "default"})).collect::<Vec<_>>()
            }]
        });
        let fixture = Fixture {
            raw: json!({"project": {"name": "test"}}),
            catalog: catalog.clone(),
            artworks: vec![],
            language: crate::Language::En,
            appearance: crate::Appearance::Light,
            reduced_motion: true,
            state: String::new(),
            message: String::new(),
            progress: Value::Null,
            projects: vec![],
            person: String::new(),
            blame: None,
        };
        let (view, _) = cx.add_window_view(|window, cx| {
            let mut view = Creditia::fixture(fixture, window, cx);
            view.benchmark = true;
            view.window_visible = true;
            view.viewport_size = (1200.0, 900.0);
            view.tiles = (0..tile_count)
                .map(|i| Tile {
                    identity: format!("piece-{i}#default"),
                    spec: TileSpec {
                        key: format!("piece-{i}#default"),
                        piece: format!("piece-{i}"),
                        variant: Some("default".into()),
                        span: 1,
                    },
                    art: Some(test_artwork("#336699")),
                    image: None,
                    image_region: None,
                    pixels: 0,
                    texture_bytes: 0,
                    image_size: (0, 0),
                    error: None,
                    loading: false,
                })
                .collect();
            view.rects = (0..tile_count)
                .map(|i| Rect {
                    x: (i % 3) as f32 * 220.0,
                    y: (i / 3) as f32 * 180.0,
                    w: 200.0,
                    h: 150.0,
                })
                .collect();
            view
        });
        view
    }

    #[gpui_kit::test]
    fn schedule_visible_dispatches_multiple_visible_tiles_up_to_concurrency_cap(
        cx: &mut gpui_kit::TestAppContext,
    ) {
        let view = setup_wall_view(cx, 6);
        view.update(cx, |view, cx| {
            view.schedule_visible(1.0, cx);
            assert_eq!(
                view.preview_tasks.len(),
                MAX_CONCURRENT_TILE_TASKS,
                "schedule_visible must launch up to MAX_CONCURRENT_TILE_TASKS concurrently"
            );
            assert!(view.preview_busy());
            assert_eq!(
                view.tiles.iter().filter(|t| t.loading).count(),
                MAX_CONCURRENT_TILE_TASKS
            );
        });
        cx.run_until_parked();
        view.update(cx, |view, _| {
            assert_eq!(
                view.tiles
                    .iter()
                    .filter(|t| matches!(t.image, Some(TileImage::Direct(_))))
                    .count(),
                6,
                "all 6 visible tiles must finish via direct RenderImage without PNG pending loop"
            );
            assert!(view.preview_tasks.is_empty());
            assert!(!view.preview_busy());
        });
    }

    #[gpui_kit::test]
    fn stale_generation_and_cancelled_results_are_discarded_and_retire_atlas_frames(
        cx: &mut gpui_kit::TestAppContext,
    ) {
        let view = setup_wall_view(cx, 2);
        view.update(cx, |view, _| {
            view.window_visible = false;
            view.cancel_all_previews();
            for tile in &mut view.tiles {
                tile.image = None;
                tile.loading = false;
            }
        });
        cx.run_until_parked();
        let art = test_artwork("#cc4422");
        let archive = renderer::RenderArchive::new(Arc::new(json!({"project": {"name": "test"}})))
            .expect("valid archive");

        let before = cx.read(|cx| crate::image_assets::stats(cx).atlas_releases);

        // 1. Stale preview_generation discards the direct image and retires its atlas entry.
        let stale_raster = native_preview::rasterize_artwork_region_direct(
            &art,
            160,
            None,
            &renderer::Cancellation::default(),
        )
        .unwrap();
        view.update(cx, |view, cx| {
            let old_gen = view.preview_generation;
            view.preview_generation = view.preview_generation.wrapping_add(1);
            view.finish_tile_render(
                "piece-0#default",
                old_gen,
                160,
                &renderer::Cancellation::default(),
                Ok((art.clone(), stale_raster, None, archive.clone())),
                cx,
            );
            assert!(view.tiles[0].image.is_none());
        });
        cx.run_until_parked();
        assert_eq!(
            cx.read(|cx| crate::image_assets::stats(cx).atlas_releases),
            before + 1,
            "stale generation result must retire its RenderImage via release_frame"
        );

        // 2. Cancelled task discards the direct image and retires its atlas entry.
        let cancelled_raster = native_preview::rasterize_artwork_region_direct(
            &art,
            160,
            None,
            &renderer::Cancellation::default(),
        )
        .unwrap();
        let cancel = renderer::Cancellation::default();
        cancel.cancel();
        view.update(cx, |view, cx| {
            let generation = view.preview_generation;
            view.finish_tile_render(
                "piece-0#default",
                generation,
                160,
                &cancel,
                Ok((art.clone(), cancelled_raster, None, archive.clone())),
                cx,
            );
            assert!(view.tiles[0].image.is_none());
        });
        cx.run_until_parked();
        assert_eq!(
            cx.read(|cx| crate::image_assets::stats(cx).atlas_releases),
            before + 2,
            "cancelled task result must retire its RenderImage via release_frame"
        );

        // 3. Valid direct tile is installed, then clear_preview cancels and retires its atlas entry.
        let valid_raster = native_preview::rasterize_artwork_region_direct(
            &art,
            160,
            None,
            &renderer::Cancellation::default(),
        )
        .unwrap();
        view.update(cx, |view, cx| {
            let generation = view.preview_generation;
            view.finish_tile_render(
                "piece-0#default",
                generation,
                160,
                &renderer::Cancellation::default(),
                Ok((art.clone(), valid_raster, None, archive.clone())),
                cx,
            );
            assert!(matches!(view.tiles[0].image, Some(TileImage::Direct(_))));
            view.clear_preview(cx);
        });
        cx.run_until_parked();
        assert_eq!(
            cx.read(|cx| crate::image_assets::stats(cx).atlas_releases),
            before + 3,
            "clear_preview must retire direct tile RenderImage via release_frame"
        );
    }
}
