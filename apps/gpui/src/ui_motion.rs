//! Original roam release velocity and 520 ms cubic glide, independent of paints,
//! plus gallery micro-interaction motion primitives (card entrance, reflow,
//! skeleton pulse, drag export dock, and style progress ring).
//! Positions use the caller's pan convention; no screen/scroll sign conversion.
use crate::ui_model::Rect;
use std::{
    collections::{BTreeMap, VecDeque},
    time::Duration,
};

const GLIDE: Duration = Duration::from_millis(520);
const STALE: Duration = Duration::from_millis(80);
const DISTANCE: f32 = 16. * 0.94 / (1. - 0.94);
const ENTER_DURATION: Duration = Duration::from_millis(320);
const ENTER_STAGGER_MS: u64 = 28;
const ENTER_MAX_STAGGER_INDEX: usize = 12;
const REFLOW_DURATION: Duration = Duration::from_millis(320);
const DOCK_DURATION: Duration = Duration::from_millis(200);
const SKELETON_PERIOD_SECS: f32 = 1.6;

fn ease_out_cubic(t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    1. - (1. - t).powi(3)
}

#[derive(Clone, Copy)]
struct Sample {
    at: Duration,
    position: (f32, f32),
}
struct Glide {
    at: Duration,
    from: (f32, f32),
    to: (f32, f32),
}

#[derive(Default)]
pub struct RoamMotion {
    samples: VecDeque<Sample>,
    glide: Option<Glide>,
}
impl RoamMotion {
    /// New pointer, wheel, reset, hidden window and reduced motion cancel both
    /// current movement and velocity history, so no stale release can restart it.
    pub fn stop(&mut self) {
        self.samples.clear();
        self.glide = None;
    }

    /// Record actual moved viewport positions, not every pointer hover or down.
    pub fn record(&mut self, now: Duration, position: (f32, f32)) {
        self.glide = None;
        if !position.0.is_finite() || !position.1.is_finite() {
            self.samples.clear();
            return;
        }
        if self.samples.back().is_some_and(|last| now < last.at) {
            self.samples.clear();
        }
        self.samples.push_back(Sample { at: now, position });
        while self.samples.len() > 6 {
            self.samples.pop_front();
        }
    }

    /// Start only on a genuine pointer-up after a recent drag. Pointer cancel,
    /// hidden/reduced-motion states pass false and discard the velocity history.
    pub fn release(&mut self, now: Duration, position: (f32, f32), allow_motion: bool) -> bool {
        self.glide = None;
        let ends = self
            .samples
            .front()
            .copied()
            .zip(self.samples.back().copied());
        let enough = self.samples.len() >= 2;
        self.samples.clear();
        let Some((first, last)) = ends else {
            return false;
        };
        if !allow_motion
            || !enough
            || now < last.at
            || now - last.at > STALE
            || !position.0.is_finite()
            || !position.1.is_finite()
        {
            return false;
        }
        let ms = (last.at - first.at)
            .as_secs_f32()
            .mul_add(1000., 0.)
            .max(16.);
        let to = (
            position.0 + (last.position.0 - first.position.0) / ms * DISTANCE,
            position.1 + (last.position.1 - first.position.1) / ms * DISTANCE,
        );
        self.glide_to(now, position, to, true)
    }

    /// Keyboard and Home use the same easing as a released drag. The caller
    /// places the destination immediately when motion is disabled.
    pub fn glide_to(
        &mut self,
        now: Duration,
        from: (f32, f32),
        to: (f32, f32),
        allow_motion: bool,
    ) -> bool {
        self.stop();
        if !allow_motion
            || ![from.0, from.1, to.0, to.1].iter().all(|v| v.is_finite())
            || from == to
        {
            return false;
        }
        self.glide = Some(Glide { at: now, from, to });
        true
    }

    pub fn is_active(&self) -> bool {
        self.glide.is_some()
    }

    /// Return the final position once, then stop requesting animation frames.
    pub fn sample(&mut self, now: Duration) -> Option<(f32, f32)> {
        let glide = self.glide.as_ref()?;
        let elapsed = now.saturating_sub(glide.at);
        let t = (elapsed.as_secs_f32() / GLIDE.as_secs_f32()).min(1.);
        let ease = 1. - (1. - t).powi(3);
        let position = (
            glide.from.0 + (glide.to.0 - glide.from.0) * ease,
            glide.from.1 + (glide.to.1 - glide.from.1) * ease,
        );
        if elapsed >= GLIDE {
            self.glide = None;
        }
        Some(position)
    }
}

/// Staggered card entrance animation (`opacity: 0 -> 1`, `y_offset: 14 -> 0`).
#[derive(Default)]
pub struct CardEnterMotion {
    started: BTreeMap<String, Duration>,
}
impl CardEnterMotion {
    pub fn clear(&mut self) {
        self.started.clear();
    }

    pub fn trigger(&mut self, identity: &str, index: usize, now: Duration, allow_motion: bool) {
        if !allow_motion {
            self.started.remove(identity);
            return;
        }
        let delay = Duration::from_millis(
            (index.min(ENTER_MAX_STAGGER_INDEX) as u64).saturating_mul(ENTER_STAGGER_MS),
        );
        self.started
            .insert(identity.to_string(), now.saturating_add(delay));
    }

    /// Returns `(opacity, y_offset_px)` for the tile at `now`.
    pub fn sample(&self, identity: &str, now: Duration, allow_motion: bool) -> (f32, f32) {
        if !allow_motion {
            return (1., 0.);
        }
        let Some(&start) = self.started.get(identity) else {
            return (1., 0.);
        };
        if now <= start {
            return (0., 14.);
        }
        let elapsed = now.saturating_sub(start);
        if elapsed >= ENTER_DURATION {
            return (1., 0.);
        }
        let ease = ease_out_cubic(elapsed.as_secs_f32() / ENTER_DURATION.as_secs_f32());
        (ease, 14. * (1. - ease))
    }

    pub fn prune(&mut self, now: Duration, allow_motion: bool) -> bool {
        if !allow_motion {
            self.started.clear();
            return false;
        }
        self.started
            .retain(|_, start| now < start.saturating_add(ENTER_DURATION));
        !self.started.is_empty()
    }
}

#[derive(Clone, Copy)]
struct RectTween {
    from: Rect,
    to: Rect,
    started: Duration,
}

/// Smooth masonry position/size reflow transitions per tile identity.
#[derive(Default)]
pub struct TileLayoutMotion {
    settled: BTreeMap<String, Rect>,
    tweens: BTreeMap<String, RectTween>,
}
impl TileLayoutMotion {
    pub fn clear(&mut self) {
        self.settled.clear();
        self.tweens.clear();
    }

    pub fn sync(
        &mut self,
        targets: &[(String, Rect)],
        now: Duration,
        allow_motion: bool,
    ) -> bool {
        if !allow_motion {
            self.tweens.clear();
            self.settled = targets.iter().cloned().collect();
            return false;
        }
        let mut next_settled = BTreeMap::new();
        for (id, target) in targets {
            if let Some(&prev) = self.settled.get(id) {
                let current = self.sample(id, prev, now, true);
                let moved = (prev.x - target.x).abs() > 1.
                    || (prev.y - target.y).abs() > 1.
                    || (prev.w - target.w).abs() > 1.
                    || (prev.h - target.h).abs() > 1.;
                if moved {
                    self.tweens.insert(
                        id.clone(),
                        RectTween {
                            from: current,
                            to: *target,
                            started: now,
                        },
                    );
                }
            }
            next_settled.insert(id.clone(), *target);
        }
        self.settled = next_settled;
        self.tweens.retain(|id, tween| {
            self.settled.contains_key(id) && now < tween.started.saturating_add(REFLOW_DURATION)
        });
        !self.tweens.is_empty()
    }

    pub fn sample(&self, identity: &str, target: Rect, now: Duration, allow_motion: bool) -> Rect {
        if !allow_motion {
            return target;
        }
        let Some(tween) = self.tweens.get(identity) else {
            return target;
        };
        let elapsed = now.saturating_sub(tween.started);
        if elapsed >= REFLOW_DURATION {
            return target;
        }
        let ease = ease_out_cubic(elapsed.as_secs_f32() / REFLOW_DURATION.as_secs_f32());
        Rect {
            x: tween.from.x + (tween.to.x - tween.from.x) * ease,
            y: tween.from.y + (tween.to.y - tween.from.y) * ease,
            w: tween.from.w + (tween.to.w - tween.from.w) * ease,
            h: tween.from.h + (tween.to.h - tween.from.h) * ease,
        }
    }

    pub fn is_active(&self) -> bool {
        !self.tweens.is_empty()
    }
}

/// Breathing opacity for loading skeleton placeholders (`1.6s` alternating wave).
pub fn skeleton_alpha(now: Duration, allow_motion: bool) -> f32 {
    if !allow_motion {
        return 0.05;
    }
    let phase = (now.as_secs_f32() / SKELETON_PERIOD_SECS) * std::f32::consts::PI;
    let wave = 0.5 - 0.5 * phase.cos();
    0.04 + 0.045 * wave
}

/// Bottom quick-export dock entrance (`200ms` cubic-out).
#[derive(Default)]
pub struct DockMotion {
    started: Option<Duration>,
}
impl DockMotion {
    pub fn reset(&mut self) {
        self.started = None;
    }

    pub fn open(&mut self, now: Duration, allow_motion: bool) {
        if !allow_motion {
            self.started = None;
        } else if self.started.is_none() {
            self.started = Some(now);
        }
    }

    /// Returns `(opacity, y_offset_px, active)`.
    pub fn sample(&self, now: Duration, allow_motion: bool) -> (f32, f32, bool) {
        if !allow_motion {
            return (1., 0., false);
        }
        let Some(start) = self.started else {
            return (1., 0., false);
        };
        let elapsed = now.saturating_sub(start);
        if elapsed >= DOCK_DURATION {
            return (1., 0., false);
        }
        let ease = ease_out_cubic(elapsed.as_secs_f32() / DOCK_DURATION.as_secs_f32());
        (ease, 10. * (1. - ease), true)
    }
}

/// Progress fraction `0.0..=1.0` for the bottom-left style-switching ring.
pub fn style_render_progress(ready: usize, total: usize) -> Option<f32> {
    if total == 0 || ready >= total {
        return None;
    }
    Some((ready as f32 / total as f32).clamp(0.08, 0.99))
}

#[cfg(test)]
mod tests {
    use super::RoamMotion;
    use std::time::Duration;
    fn ms(value: u64) -> Duration {
        Duration::from_millis(value)
    }

    #[test]
    fn original_velocity_and_cubic_glide_have_exact_end_and_no_idle_frames() {
        let mut motion = RoamMotion::default();
        motion.record(ms(0), (10., 30.));
        motion.record(ms(32), (42., 14.));
        assert!(motion.release(ms(40), (42., 14.), true));
        assert_eq!(motion.sample(ms(40)), Some((42., 14.)));
        let half = motion.sample(ms(300)).unwrap();
        let end = motion.sample(ms(560)).unwrap();
        assert!((end.0 - 292.66666).abs() < 0.001);
        assert!((end.1 + 111.33333).abs() < 0.001);
        assert!((half.0 - (42. + (end.0 - 42.) * 0.875)).abs() < 0.001);
        assert!(!motion.is_active());
        assert!(motion.sample(ms(600)).is_none());
    }

    #[test]
    fn only_latest_six_samples_determine_release_speed() {
        let mut motion = RoamMotion::default();
        motion.record(ms(0), (-10000., 0.));
        for i in 1..=6 {
            motion.record(ms(i * 16), (i as f32 * 8., 0.));
        }
        assert!(motion.release(ms(96), (48., 0.), true));
        assert!((motion.sample(ms(616)).unwrap().0 - 173.33333).abs() < 0.001);
    }

    #[test]
    fn stale_cancelled_and_reduced_motion_releases_cannot_fling() {
        for (now, allowed) in [(113, true), (32, false)] {
            let mut motion = RoamMotion::default();
            motion.record(ms(0), (0., 0.));
            motion.record(ms(32), (20., 10.));
            assert!(!motion.release(ms(now), (20., 10.), allowed));
            assert!(!motion.is_active());
        }
        let mut motion = RoamMotion::default();
        motion.record(ms(0), (0., 0.));
        motion.record(ms(32), (20., 10.));
        assert!(motion.release(ms(32), (20., 10.), true));
        motion.stop();
        assert!(motion.sample(ms(100)).is_none());
        assert!(!motion.release(ms(100), (20., 10.), true));
    }

    #[test]
    fn short_interval_and_reversed_time_do_not_create_extreme_velocity() {
        let mut motion = RoamMotion::default();
        motion.record(ms(100), (0., 0.));
        motion.record(ms(100), (16., 0.));
        assert!(motion.release(ms(100), (16., 0.), true));
        assert!((motion.sample(ms(620)).unwrap().0 - 266.66666).abs() < 0.001);
        motion.record(ms(100), (0., 0.));
        motion.record(ms(90), (20., 0.));
        assert!(!motion.release(ms(90), (20., 0.), true));
    }

    #[test]
    fn keyboard_retarget_uses_current_position_and_reduced_motion_cancels() {
        let mut motion = RoamMotion::default();
        assert!(motion.glide_to(ms(0), (0., 0.), (800., -400.), true));
        let current = motion.sample(ms(260)).unwrap();
        assert_eq!(current, (700., -350.));
        assert!(motion.glide_to(ms(260), current, (100., 80.), true));
        assert_eq!(motion.sample(ms(260)), Some(current));
        assert_eq!(motion.sample(ms(780)), Some((100., 80.)));
        assert!(!motion.glide_to(ms(800), (100., 80.), (0., 0.), false));
        assert!(!motion.is_active());
    }

    #[test]
    fn card_enter_staggers_eases_and_respects_reduced_motion() {
        let mut enter = super::CardEnterMotion::default();
        enter.trigger("tile-0", 0, ms(100), true);
        enter.trigger("tile-2", 2, ms(100), true);
        assert_eq!(enter.sample("tile-0", ms(100), true), (0., 14.));
        assert_eq!(enter.sample("tile-2", ms(120), true), (0., 14.));
        let (op_mid, y_mid) = enter.sample("tile-0", ms(260), true);
        assert!(op_mid > 0.8 && op_mid < 0.95);
        assert!(y_mid > 0.5 && y_mid < 3.0);
        assert_eq!(enter.sample("tile-0", ms(500), true), (1., 0.));
        assert_eq!(enter.sample("tile-2", ms(120), false), (1., 0.));
        assert!(!enter.prune(ms(1000), true));
    }

    #[test]
    fn tile_layout_reflow_eases_and_snaps_when_reduced_motion() {
        let mut layout = super::TileLayoutMotion::default();
        let a = crate::ui_model::Rect { x: 0., y: 0., w: 200., h: 100. };
        let b = crate::ui_model::Rect { x: 240., y: 120., w: 200., h: 100. };
        assert!(!layout.sync(&[("a".into(), a)], ms(0), true));
        assert!(layout.sync(&[("a".into(), b)], ms(100), true));
        let mid = layout.sample("a", b, ms(260), true);
        assert!(mid.x > 180. && mid.x < 240.);
        assert_eq!(layout.sample("a", b, ms(500), true), b);
        assert_eq!(layout.sample("a", b, ms(260), false), b);
        assert!(!layout.sync(&[("a".into(), b)], ms(260), false));
        assert!(!layout.is_active());
    }

    #[test]
    fn skeleton_dock_and_style_ring_respect_reduced_motion() {
        let a0 = super::skeleton_alpha(ms(0), true);
        let a1 = super::skeleton_alpha(ms(800), true);
        assert!(a1 > a0);
        assert_eq!(super::skeleton_alpha(ms(800), false), 0.05);

        let mut dock = super::DockMotion::default();
        dock.open(ms(100), true);
        let (op, y, active) = dock.sample(ms(150), true);
        assert!(active && op > 0. && op < 1. && y > 0.);
        assert_eq!(dock.sample(ms(400), true), (1., 0., false));
        assert_eq!(dock.sample(ms(150), false), (1., 0., false));

        assert_eq!(super::style_render_progress(0, 0), None);
        assert_eq!(super::style_render_progress(5, 5), None);
        assert!(super::style_render_progress(2, 5).is_some_and(|p| (p - 0.4).abs() < 0.01));
    }
}
