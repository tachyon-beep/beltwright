# Beltwright

A browser voxel station-management POC set in the asteroid belt. The player runs
Kestrel Station: build modules on its pad grid, keep six crew alive and
reasonably happy, and dispatch the ships *Sparrow* and *Bulwark* on mining,
trade, and recovery missions.

This project is being built as a Switch Yard demo. The working design and policy
records live in `.switchyard/ARCHITECTURE.md` and `.switchyard/POLICY.md`.

## Run

```bash
npm install
npm run dev
```

The Vite dev server prints the local URL (normally `http://127.0.0.1:5173`).

## Checks

```bash
npm run typecheck
npm test
npm run build
npm run e2e
```

## Status

POC in active development. The final controls, scope notes, and test
instructions will be documented here when the integration package lands.
