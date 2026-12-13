# Klock UI

React and Vite operations console for Klock. The static console is embedded in `klock-core`'s release binary; it can also run alongside the core development server.

## Build

```sh
pnpm install --frozen-lockfile
pnpm build
```

`dist/` contains the production assets. `klock-core` embeds them with `make embed-ui` and compiles the standalone binary with `make build-release`.

Vite exposes only `KLOCK_*` environment variables to browser code (`envPrefix: 'KLOCK_'`). Never put server secrets in `KLOCK_*` variables.

## License

Apache License 2.0. See [LICENSE](LICENSE).
