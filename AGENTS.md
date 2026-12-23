# AGENTS.md

Guidelines for contributors and coding agents working in this repository.

## Packaging and Acceptance Tests

The `packaging-tests` job in `.github/workflows/ci.yml` runs all GPUI packaging and acceptance test suites on every pull request, push to `main`, and manual `workflow_dispatch`. These tests only depend on Node.js built-in modules, the Python 3 standard library, and local repository files (no `npm ci` or Cargo build is required).

Before opening a pull request that touches packaging, release, or acceptance scripts, run the exact commands executed by CI from the repository root:

```bash
# Node tests (packaging/gpui and packaging/gpui-acceptance)
node --test packaging/gpui/*.test.mjs packaging/gpui-acceptance/*.test.mjs

# Python unittest suites (packaging/gpui and packaging/gpui-acceptance)
python3 -m unittest discover -s packaging/gpui -p 'test_*.py'
python3 -m unittest discover -s packaging/gpui-acceptance -p 'test_*.py'
```

To also run the top-level packaging and site Node tests covered by the `render` job:

```bash
node --test packaging/*.test.mjs site/*.test.mjs
```
