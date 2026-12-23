# AGENTS.md

This repository contains two separate Rust workspaces:

1. **Root workspace** (`Cargo.toml`): `crates/core`, `crates/adapters`, `crates/store`, `crates/cli`, and `crates/desktop-service`.
2. **GPUI desktop workspace** (`apps/gpui/Cargo.toml`): `creditia-gpui` (independent toolchain/workspace). `apps/gpui/vendor/resvg` is a third-party vendored workspace member and is excluded from formatting and Clippy checks.

Run the exact commands below locally before pushing to match the CI gates in `.github/workflows/ci.yml` and `.github/workflows/gpui.yml`.

## Root Workspace (`Cargo.toml`)

```bash
# Format Rust code
cargo fmt --all

# Check formatting (CI gate)
cargo fmt --all -- --check

# Lint with Clippy (CI gate)
cargo clippy --workspace --all-targets -- -D warnings

# Run tests (CI gate)
cargo test --workspace
```

## GPUI Workspace (`apps/gpui/Cargo.toml`)

Do not pass `--all` or `--workspace` when formatting or linting `apps/gpui` so third-party `apps/gpui/vendor/resvg` remains untouched.

```bash
# Format Rust code
cargo fmt --manifest-path apps/gpui/Cargo.toml

# Check formatting (CI gate)
cargo fmt --manifest-path apps/gpui/Cargo.toml -- --check

# Lint with Clippy (CI gate)
cargo clippy --manifest-path apps/gpui/Cargo.toml --features visual-test --all-targets --locked -- -D warnings

# Run unit and binary tests (CI gate)
cargo test --manifest-path apps/gpui/Cargo.toml --features visual-test --lib --bins --locked
```

## Git Blame

To ignore the bulk `rustfmt` baseline commit when running `git blame`, configure:

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```
